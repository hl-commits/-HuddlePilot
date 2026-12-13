/**
 * Jarvis: hands-free desktop companion for HuddlePilot.
 *
 * - Builds the spoken "Hello Jarvis" briefing (last working day + today).
 * - Matches spoken phrases ("the API docs are done") to open tasks.
 * - Detects finished work on this laptop (git commits, recently saved files)
 *   and ticks the matching task in HuddlePilot.
 *
 * Jarvis always uses the real clock (not the demo `simulatedNowIso`) unless
 * JARVIS_USE_SIMULATED_TIME=true is set.
 */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import {
  addDaysToDateStr,
  DEFAULT_TIMEZONE,
  formatTime12h,
  getDayLabel,
  getEffectiveNow,
  getWeekdayIndex,
  getZonedParts,
} from "./date";
import { buildTaskCompletionReminders } from "./reminders";
import { createDefaultSettings } from "./store";
import type { DemoStore, Employee, EmployeeSettings, Task } from "./types";

// ---------------------------------------------------------------------------
// Clock & context
// ---------------------------------------------------------------------------

export function jarvisNow(store: DemoStore): Date {
  return process.env.JARVIS_USE_SIMULATED_TIME === "true"
    ? getEffectiveNow(store.simulatedNowIso)
    : new Date();
}

export function getJarvisContext(store: DemoStore): {
  employee: Employee;
  settings: EmployeeSettings;
  tz: string;
  now: Date;
  today: string;
} {
  const employee =
    store.employees.find((e) => e.id === store.activeEmployeeId) ?? store.employees[0];
  const settings = store.settings[employee.id] ?? createDefaultSettings(employee.id);
  const tz = settings.timezone || DEFAULT_TIMEZONE;
  const now = jarvisNow(store);
  return { employee, settings, tz, now, today: getZonedParts(now, tz).dateStr };
}

export function previousWorkingDay(today: string, workingDays: number[]): string {
  const days = workingDays.length ? workingDays : [1, 2, 3, 4, 5];
  for (let i = 1; i <= 7; i++) {
    const candidate = addDaysToDateStr(today, -i);
    if (days.includes(getWeekdayIndex(candidate))) return candidate;
  }
  return addDaysToDateStr(today, -1);
}

function zonedDate(iso: string | null | undefined, tz: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : getZonedParts(d, tz).dateStr;
}

function zonedTime12(iso: string, tz: string): string {
  return formatTime12h(getZonedParts(new Date(iso), tz).timeStr);
}

function spokenList(items: string[], max = 4): string {
  if (items.length === 0) return "";
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  if (rest > 0) return `${shown.join("; ")}; and ${rest} more`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join("; ")}; and ${shown[shown.length - 1]}`;
}

function cleanTitle(title: string): string {
  return title.replace(/[.!]+$/, "").trim();
}

// ---------------------------------------------------------------------------
// Briefing
// ---------------------------------------------------------------------------

export interface JarvisBriefing {
  speech: string;
  previousDay: string;
  today: string;
  sections: {
    previousMeetings: string[];
    completed: string[];
    missed: string[];
    todayMeetings: string[];
    dueToday: string[];
    inProgress: string[];
    followUps: string[];
  };
}

export function buildBriefing(store: DemoStore): JarvisBriefing {
  const { employee, settings, tz, now, today } = getJarvisContext(store);
  const prev = previousWorkingDay(today, settings.workingDays);
  const prevLabel = prev === addDaysToDateStr(today, -1) ? "Yesterday" : `Last ${getDayLabel(prev)}`;
  const firstName = employee.name.split(" ")[0];
  const hour = getZonedParts(now, tz).hour;
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const myTasks = store.tasks.filter((t) => t.assignedEmployeeId === employee.id);
  const attends = (ids: string[], creator: string) =>
    ids.includes(employee.id) || creator === employee.id;

  const eventsOn = (date: string) =>
    store.calendarEvents
      .filter((e) => zonedDate(e.startAt, tz) === date && attends(e.attendeeEmployeeIds, e.createdByEmployeeId))
      .sort((a, b) => a.startAt.localeCompare(b.startAt));

  const recordedOnPrev = store.meetings
    .filter(
      (m) =>
        zonedDate(m.recordedAt, tz) === prev &&
        (m.organizerEmployeeId === employee.id || Object.values(m.speakerMappings).includes(employee.id))
    )
    .map((m) => m.title);

  const previousMeetings = [
    ...eventsOn(prev).map((e) => `${e.title} at ${zonedTime12(e.startAt, tz)}`),
    ...recordedOnPrev.filter((t) => !eventsOn(prev).some((e) => e.title === t)),
  ];
  const completed = myTasks
    .filter((t) => t.status === "completed" && zonedDate(t.completedAt, tz) === prev)
    .map((t) => cleanTitle(t.title));
  const missed = myTasks
    .filter((t) => t.status !== "completed" && t.deadlineDate <= prev)
    .sort((a, b) => a.deadlineDate.localeCompare(b.deadlineDate))
    .map((t) => cleanTitle(t.title));
  const todayMeetings = eventsOn(today).map(
    (e) => `${e.title} at ${zonedTime12(e.startAt, tz)}${e.attendeeNames.length ? ` with ${e.attendeeNames.filter((n) => n !== employee.name).slice(0, 3).join(", ")}` : ""}`
  );
  const dueToday = myTasks
    .filter((t) => t.status !== "completed" && t.deadlineDate === today)
    .map((t) => `${cleanTitle(t.title)}, due ${formatTime12h(t.deadlineTime)}`);
  const inProgress = myTasks
    .filter((t) => t.status === "in_progress" && t.deadlineDate > today)
    .map((t) => cleanTitle(t.title));
  const followUps = store.followUps
    .filter((f) => f.ownerEmployeeId === employee.id && f.status === "pending")
    .map((f) => f.description);

  const parts: string[] = [`${greeting}, ${firstName}.`];

  if (previousMeetings.length || completed.length) {
    const bits: string[] = [];
    if (previousMeetings.length) bits.push(`you had ${previousMeetings.length} meeting${previousMeetings.length > 1 ? "s" : ""}: ${spokenList(previousMeetings, 3)}`);
    if (completed.length) bits.push(`you completed ${spokenList(completed, 3)}`);
    parts.push(`${prevLabel}, ${bits.join(". And ")}.`);
  } else {
    parts.push(`${prevLabel}, nothing was marked as completed.`);
  }

  if (missed.length) {
    parts.push(`${missed.length} task${missed.length > 1 ? "s were" : " was"} due and still open: ${spokenList(missed)}.`);
  }

  if (todayMeetings.length) {
    parts.push(`Today you have ${todayMeetings.length} meeting${todayMeetings.length > 1 ? "s" : ""}: ${spokenList(todayMeetings)}.`);
  } else {
    parts.push("You have no meetings today.");
  }

  if (dueToday.length) {
    parts.push(`Due today: ${spokenList(dueToday)}.`);
  }
  if (inProgress.length) {
    parts.push(`In progress: ${spokenList(inProgress, 3)}.`);
  }
  if (followUps.length) {
    parts.push(`Pending follow-ups: ${spokenList(followUps, 3)}.`);
  }
  if (!missed.length && !dueToday.length && !todayMeetings.length) {
    parts.push("Your day is clear.");
  }
  parts.push("When you finish something, just tell me it is done.");

  return {
    speech: parts.join(" "),
    previousDay: prev,
    today,
    sections: { previousMeetings, completed, missed, todayMeetings, dueToday, inProgress, followUps },
  };
}

// ---------------------------------------------------------------------------
// Fuzzy task matching
// ---------------------------------------------------------------------------

const STOPWORDS = new Set(
  "a an the and or of for to with on in at by is are was be it this that my our your i we me as from up out into via share them him her".split(" ")
);

export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOPWORDS.has(w))
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w)); // crude singular
}

/** Phrase-safe version of a title for speech grammars: lowercase words only. */
export function spokenForm(title: string): string {
  return cleanTitle(title)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function coverage(needles: string[], haystack: string[]): number {
  let hit = 0;
  for (const w of needles) {
    if (haystack.includes(w)) hit += 1;
    else if (haystack.some((h) => Math.min(h.length, w.length) >= 4 && (w.startsWith(h) || h.startsWith(w)))) hit += 0.7;
  }
  return needles.length ? hit / needles.length : 0;
}

/**
 * 0..1 similarity between something said and a task title.
 * Full credit when the whole title is said; up to 0.8 when a short phrase
 * ("the API testing") is entirely contained in a longer title.
 */
export function matchScore(text: string, title: string): number {
  const said = normalizeWords(text);
  const want = normalizeWords(title);
  if (!want.length || !said.length) return 0;
  const recall = coverage(want, said);
  const precision = said.length >= 2 ? coverage(said, want) * 0.8 : 0;
  return Math.max(recall, precision);
}

export function findBestTask(
  text: string,
  tasks: Task[]
): { task: Task; score: number; runnerUp: number } | null {
  const scored = tasks
    .map((task) => ({ task, score: matchScore(text, task.title) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score === 0) return null;
  return { ...scored[0], runnerUp: scored[1]?.score ?? 0 };
}

export function openTasksFor(store: DemoStore, employeeId: string): Task[] {
  return store.tasks.filter((t) => t.assignedEmployeeId === employeeId && t.status !== "completed");
}

// ---------------------------------------------------------------------------
// Completion + undo (persisted so it survives server reloads)
// ---------------------------------------------------------------------------

interface JarvisState {
  undo: { taskId: string; prevStatus: Task["status"]; at: string }[];
  seenEvidence: string[];
}

const STATE_PATH = path.join(process.cwd(), "data", "jarvis-state.json");

export function readJarvisState(): JarvisState {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
    return { undo: raw.undo ?? [], seenEvidence: raw.seenEvidence ?? [] };
  } catch {
    return { undo: [], seenEvidence: [] };
  }
}

export function writeJarvisState(state: JarvisState): void {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  state.undo = state.undo.slice(-20);
  state.seenEvidence = state.seenEvidence.slice(-500);
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2), "utf8");
}

/** Mark a task completed in the store (mutates). Records undo info. */
export function completeTaskInStore(store: DemoStore, task: Task): void {
  if (task.status === "completed") return;
  const state = readJarvisState();
  state.undo.push({ taskId: task.id, prevStatus: task.status, at: new Date().toISOString() });
  writeJarvisState(state);
  task.status = "completed";
  task.completedAt = jarvisNow(store).toISOString();
  const reminders = buildTaskCompletionReminders(store, task);
  for (const r of reminders) {
    if (!store.reminders.some((x) => x.dedupeKey === r.dedupeKey)) store.reminders.push(r);
  }
}

export function undoLastCompletion(store: DemoStore): Task | null {
  const state = readJarvisState();
  const last = state.undo.pop();
  writeJarvisState(state);
  if (!last) return null;
  const task = store.tasks.find((t) => t.id === last.taskId);
  if (!task) return null;
  task.status = last.prevStatus;
  task.completedAt = null;
  return task;
}

// ---------------------------------------------------------------------------
// Auto-detection of finished work on this laptop
// ---------------------------------------------------------------------------

export interface WorkEvidence {
  key: string; // stable id for de-duplication
  kind: "git_commit" | "file";
  label: string; // human-readable ("commit 'Finish API docs' in Huddlepilot")
  text: string; // text used for matching
  at: string; // ISO
  explicitTaskId?: string;
}

function splitPaths(value: string | undefined): string[] {
  return (value || "")
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean);
}

export function getWatchConfig(): { repos: string[]; folders: string[] } {
  const home = os.homedir();
  const repos = splitPaths(process.env.JARVIS_GIT_REPOS);
  const folders = splitPaths(process.env.JARVIS_WATCH_FOLDERS);
  return {
    repos: repos.length ? repos : [process.cwd()],
    folders: folders.length
      ? folders
      : [path.join(home, "Documents"), path.join(home, "Desktop"), path.join(home, "OneDrive", "Documents"), path.join(home, "OneDrive", "Desktop")],
  };
}

function gitEvidence(repo: string, sinceIso: string): WorkEvidence[] {
  try {
    const out = execFileSync(
      "git",
      ["-C", repo, "log", "--all", `--since=${sinceIso}`, "-n", "100", "--pretty=format:%H%x1f%s%x1f%b%x1f%cI%x1e"],
      { encoding: "utf8", timeout: 8000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }
    );
    const repoName = path.basename(repo);
    return out
      .split("\x1e")
      .map((rec) => rec.trim())
      .filter(Boolean)
      .map((rec) => {
        const [hash, subject, body, at] = rec.split("\x1f");
        const idMatch = `${subject} ${body}`.match(/\b(task-[\w-]+)\b/i);
        return {
          key: `git:${hash}`,
          kind: "git_commit" as const,
          label: `your commit "${subject}" in ${repoName}`,
          text: `${subject} ${body || ""}`,
          at,
          explicitTaskId: idMatch?.[1],
        };
      });
  } catch {
    return [];
  }
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "AppData", "$RECYCLE.BIN", "venv", ".venv", "__pycache__"]);

function fileEvidence(root: string, sinceMs: number): WorkEvidence[] {
  const results: WorkEvidence[] = [];
  let visited = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > 3 || visited > 4000) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      visited++;
      if (ent.name.startsWith("~$") || ent.name.startsWith(".")) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) walk(full, depth + 1);
        continue;
      }
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs >= sinceMs) {
          const base = path.parse(ent.name).name.replace(/[_\-.]+/g, " ");
          results.push({
            key: `file:${full}:${Math.floor(st.mtimeMs)}`,
            kind: "file",
            label: `the file "${ent.name}" you saved`,
            text: base,
            at: new Date(st.mtimeMs).toISOString(),
          });
        }
      } catch {
        /* unreadable file */
      }
    }
  };
  if (fs.existsSync(root)) walk(root, 0);
  return results;
}

export function collectEvidence(sinceIso: string): WorkEvidence[] {
  const { repos, folders } = getWatchConfig();
  const sinceMs = new Date(sinceIso).getTime();
  return [
    ...repos.flatMap((r) => gitEvidence(r, sinceIso)),
    ...folders.flatMap((f) => fileEvidence(f, sinceMs)),
  ];
}

export interface AutoCheckResult {
  autoCompleted: { taskId: string; title: string; evidence: string }[];
  suggestions: { taskId: string; title: string; evidence: string; evidenceKey: string }[];
}

/**
 * Compare recent laptop activity with open tasks.
 * Strong matches (task id in a commit, or ≥85% of the task's key words in a commit)
 * are completed automatically; weaker ones are returned for voice confirmation.
 * Each piece of evidence is only considered once.
 */
export function runAutoCheck(store: DemoStore, lookbackHours = 72): AutoCheckResult {
  const { employee } = getJarvisContext(store);
  const open = openTasksFor(store, employee.id);
  const result: AutoCheckResult = { autoCompleted: [], suggestions: [] };
  if (!open.length) return result;

  const since = new Date(Date.now() - lookbackHours * 3600 * 1000).toISOString();
  const state = readJarvisState();
  const seen = new Set(state.seenEvidence);
  const evidence = collectEvidence(since).filter((e) => !seen.has(e.key));
  const handledTasks = new Set<string>();

  for (const ev of evidence) {
    seen.add(ev.key);
    const candidates = open.filter(
      (t) => !handledTasks.has(t.id) && new Date(ev.at).getTime() >= new Date(t.createdAt).getTime() - 3600 * 1000
    );
    if (!candidates.length) continue;

    const explicit = ev.explicitTaskId && candidates.find((t) => t.id.toLowerCase() === ev.explicitTaskId!.toLowerCase());
    const best = explicit ? { task: explicit, score: 1, runnerUp: 0 } : findBestTask(ev.text, candidates);
    if (!best) continue;
    const distinct = best.score - best.runnerUp >= 0.15;

    if (ev.kind === "git_commit" && (explicit || (best.score >= 0.85 && distinct))) {
      completeTaskInStore(store, best.task);
      handledTasks.add(best.task.id);
      result.autoCompleted.push({ taskId: best.task.id, title: cleanTitle(best.task.title), evidence: ev.label });
    } else if (best.score >= 0.6 && distinct) {
      handledTasks.add(best.task.id);
      result.suggestions.push({ taskId: best.task.id, title: cleanTitle(best.task.title), evidence: ev.label, evidenceKey: ev.key });
    }
  }

  // Re-read: completeTaskInStore may have written undo entries meanwhile.
  const fresh = readJarvisState();
  fresh.seenEvidence = [...seen];
  writeJarvisState(fresh);
  return result;
}

export function autoCheckSpeech(r: AutoCheckResult): string {
  const parts: string[] = [];
  for (const c of r.autoCompleted) {
    parts.push(`I saw ${c.evidence}, so I marked "${c.title}" as done.`);
  }
  if (r.autoCompleted.length) parts.push("Say undo if that was wrong.");
  return parts.join(" ");
}
