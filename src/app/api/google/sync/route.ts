import { NextResponse } from "next/server";
import { getEffectiveNow } from "@/lib/date";
import { createGoogleDocWeeklyReport, syncTasksToGoogleSheet } from "@/lib/google";
import { buildWeeklySummaryReport } from "@/lib/reminders";
import { createDefaultSettings, mutateStore, readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json();
  const action = String(body.action || "");
  const store = readStore();

  if (action === "sync_sheets") {
    const empMap: Record<string, string> = {};
    for (const e of store.employees) empMap[e.id] = e.name;

    const res = await syncTasksToGoogleSheet({
      tasks: store.tasks,
      employeeNamesById: empMap,
    });

    mutateStore((s) => {
      s.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "sheets",
        action: "Sync task tracker to Google Sheets",
        status: res.status,
        detail: res.detail,
        timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
      });
    });

    return NextResponse.json(res);
  }

  if (action === "export_weekly_doc") {
    const emp =
      store.employees.find((e) => e.id === store.activeEmployeeId) ?? store.employees[0];
    const settings = store.settings[emp.id] ?? createDefaultSettings(emp.id);
    const now = getEffectiveNow(store.simulatedNowIso);
    const report = buildWeeklySummaryReport({
      employee: emp,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      now,
    });

    const res = await createGoogleDocWeeklyReport(report);

    mutateStore((s) => {
      s.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "docs",
        action: "Generate Weekly Progress Report in Google Docs",
        status: res.status,
        detail: res.detail,
        timestamp: now.toISOString(),
      });
    });

    return NextResponse.json({ ...res, report });
  }

  return NextResponse.json({ error: "Unsupported Google sync action." }, { status: 400 });
}
