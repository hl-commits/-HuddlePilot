import { NextResponse } from "next/server";
import {
  buildBriefing,
  completeTaskInStore,
  findBestTask,
  getJarvisContext,
  openTasksFor,
  undoLastCompletion,
} from "@/lib/jarvis";
import { mutateStore, readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

type Confirm =
  | { kind: "complete"; taskId: string; title: string }
  | { kind: "assistant"; pendingAction: { type: string; payload: Record<string, string> } };

interface JarvisReply {
  speech: string;
  action: "completed" | "undone" | "briefing" | "confirm" | "info" | "none" | "goodbye";
  confirm?: Confirm;
  tasksChanged?: boolean;
}

const WAKE_PREFIX = /^(?:(?:hello|hey|hi|ok|okay|good morning)\s+)?(?:huddle\s*)?pilot[\s,]*/;
const COMPLETION_WORDS =
  /\b(done|complete|completed|finished|finish|tick|ticked|check off|checked off|mark|marked|wrapped up|submitted|sent)\b/;

function clean(text: string): string {
  return text.toLowerCase().replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim().replace(WAKE_PREFIX, "").replace(/^please\s+/, "");
}

/** Remove the "I finished / mark ... as done" scaffolding, leaving the task words. */
function completionQuery(text: string): string {
  return text
    .replace(/\b(i|i've|i have|i just|just|we|we've|have|has|already|now|please|can you|could you)\b/g, " ")
    .replace(/\b(mark|marked|tick|ticked|check off|checked off|set)\b/g, " ")
    .replace(/\b(as|is|are|was|were|it's|its)\s+(done|complete|completed|finished)\b/g, " ")
    .replace(/\b(done with|finished with|completed|complete|finished|finish|done|wrapped up|the task|task)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reply(r: JarvisReply) {
  return NextResponse.json(r);
}

async function forwardToAssistant(request: Request, body: Record<string, unknown>) {
  const res = await fetch(new URL("/api/assistant", request.url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language: "en-IN", ...body }),
  });
  return res.json();
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));

  // --- Answer to a yes/no question Jarvis asked earlier --------------------
  if (body.confirm) {
    const confirm = body.confirm as Confirm;
    const yes = body.decision === "yes";
    if (!yes) return reply({ speech: "Okay, I left it as it is.", action: "none" });

    if (confirm.kind === "complete") {
      const done = mutateStore((store) => {
        const task = store.tasks.find((t) => t.id === confirm.taskId);
        if (!task) return null;
        completeTaskInStore(store, task);
        return task;
      });
      return done
        ? reply({ speech: `Done. I ticked "${confirm.title}".`, action: "completed", tasksChanged: true })
        : reply({ speech: "I could not find that task any more.", action: "none" });
    }
    const data = await forwardToAssistant(request, { confirmedAction: confirm.pendingAction });
    return reply({ speech: data.spokenResponse || "Done.", action: "info", tasksChanged: true });
  }

  const spoken = clean(String(body.text || ""));
  // Short spoken commands from Pilot's fixed list -> phrasing the assistant understands
  const ALIASES: Record<string, string> = {
    "my tasks": "what's pending",
    "read my tasks": "what's pending",
    "meetings today": "what meetings do i have today",
    "today's meetings": "what meetings do i have today",
    "meetings tomorrow": "what meetings do i have tomorrow",
    "tomorrow's meetings": "what meetings do i have tomorrow",
    "what's my plan for the week": "what's left this week",
  };
  const text = ALIASES[spoken] ?? spoken;
  if (!text) return reply({ speech: "I'm listening.", action: "none" });

  // --- Fixed commands ------------------------------------------------------
  if (/^(goodbye|bye|stop|stop listening|that's all|thats all|thank you|thanks|nothing|no thanks)$/.test(text)) {
    return reply({ speech: "Okay. Call me when you need me.", action: "goodbye" });
  }

  if (/^(undo|undo that|revert|revert that|that's not done|thats not done|not done|cancel that)$/.test(text)) {
    const task = mutateStore((store) => undoLastCompletion(store));
    return task
      ? reply({ speech: `Undone. "${task.title.replace(/[.!]+$/, "")}" is open again.`, action: "undone", tasksChanged: true })
      : reply({ speech: "There is nothing to undo.", action: "none" });
  }

  if (
    text === "" ||
    /\b(brief|briefing|my day|agenda|good morning|what did i miss|what's up today|whats up today|what is scheduled|what's scheduled|whats scheduled|today's plan|todays plan|start my day)\b/.test(text)
  ) {
    return reply({ speech: buildBriefing(readStore()).speech, action: "briefing" });
  }

  if (/\b(pending|left to do|what's left|whats left|open tasks|to do list|todo list|remaining tasks)\b/.test(text)) {
    const store = readStore();
    const { employee } = getJarvisContext(store);
    const open = openTasksFor(store, employee.id);
    if (!open.length) return reply({ speech: "You have no open tasks. Nice work.", action: "info" });
    const list = open.slice(0, 6).map((t) => t.title.replace(/[.!]+$/, ""));
    return reply({
      speech: `You have ${open.length} open task${open.length > 1 ? "s" : ""}: ${list.join("; ")}${open.length > 6 ? `; and ${open.length - 6} more` : ""}.`,
      action: "info",
    });
  }

  // --- "X is done" / "I finished X" / "mark X as done" --------------------
  if (COMPLETION_WORDS.test(text)) {
    const query = completionQuery(text);
    const store = readStore();
    const { employee } = getJarvisContext(store);
    const open = openTasksFor(store, employee.id);
    const best = query ? findBestTask(query, open) : null;

    if (best && best.score >= 0.75 && best.score - best.runnerUp >= 0.15) {
      mutateStore((s) => {
        const task = s.tasks.find((t) => t.id === best.task.id);
        if (task) completeTaskInStore(s, task);
      });
      const remaining = open.length - 1;
      return reply({
        speech: `Great. I ticked "${best.task.title.replace(/[.!]+$/, "")}" as done. ${remaining ? `${remaining} task${remaining > 1 ? "s" : ""} left.` : "That was your last open task."}`,
        action: "completed",
        tasksChanged: true,
      });
    }
    if (best && best.score >= 0.4) {
      const title = best.task.title.replace(/[.!]+$/, "");
      return reply({
        speech: `Do you mean "${title}"? Say yes or no.`,
        action: "confirm",
        confirm: { kind: "complete", taskId: best.task.id, title },
      });
    }
    if (open.length) {
      return reply({
        speech: `I couldn't match that to an open task. Your open tasks are: ${open.slice(0, 4).map((t) => t.title.replace(/[.!]+$/, "")).join("; ")}.`,
        action: "none",
      });
    }
  }

  // --- Everything else: reuse the HuddlePilot voice assistant ------------
  const data = await forwardToAssistant(request, { command: text });
  if (data.requiresConfirmation && data.pendingAction) {
    return reply({
      speech: `${data.spokenResponse} Say yes or no.`,
      action: "confirm",
      confirm: { kind: "assistant", pendingAction: data.pendingAction },
    });
  }
  return reply({ speech: data.spokenResponse || "Sorry, I didn't get that.", action: "info" });
}
