import { NextResponse } from "next/server";
import { buildBriefing, getJarvisContext, openTasksFor, spokenForm } from "@/lib/jarvis";
import { readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Spoken briefing + the open tasks Jarvis should listen for. */
export async function GET() {
  const store = readStore();
  const { employee } = getJarvisContext(store);
  const briefing = buildBriefing(store);
  const openTasks = openTasksFor(store, employee.id).map((t) => ({
    id: t.id,
    title: t.title,
    spoken: spokenForm(t.title),
  }));
  return NextResponse.json({ employeeName: employee.name, ...briefing, openTasks });
}
