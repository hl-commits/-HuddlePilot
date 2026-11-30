import { NextResponse } from "next/server";
import {
  addDaysToDateStr,
  buildZonedIso,
  DEFAULT_TIMEZONE,
  getEffectiveNow,
  getMondayOfWeek,
  getZonedParts,
} from "@/lib/date";
import {
  getGoogleAuthMode,
  getGoogleConnectedEmail,
  getGoogleServiceAccountEmail,
  hasGoogleTokens,
} from "@/lib/google";
import { DEMO_MEETING_SAMPLES } from "@/lib/intelligence";
import { generateDailyPlan, generateWeeklyPlan } from "@/lib/planner";
import { buildWeeklySummaryReport, evaluateDueReminders } from "@/lib/reminders";
import { createDefaultSettings, mutateStore, resetDemoStore } from "@/lib/store";
import { getIntegrationStatus } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const weekOffset = Number(searchParams.get("weekOffset") || "0");
  const selectedDateParam = searchParams.get("date");

  const payload = mutateStore((store) => {
    const activeEmployee =
      store.employees.find((e) => e.id === store.activeEmployeeId) ?? store.employees[0];
    if (!store.settings[activeEmployee.id]) {
      store.settings[activeEmployee.id] = createDefaultSettings(activeEmployee.id);
    }
    const settings = store.settings[activeEmployee.id];
    const tz = settings.timezone || DEFAULT_TIMEZONE;
    const now = getEffectiveNow(store.simulatedNowIso);
    const nowParts = getZonedParts(now, tz);

    const baseMonday = getMondayOfWeek(nowParts.dateStr);
    const targetMonday = addDaysToDateStr(baseMonday, weekOffset * 7);
    const targetDate = selectedDateParam || nowParts.dateStr;

    // Evaluate proactive reminders on load
    const { dueNow } = evaluateDueReminders(store, activeEmployee.id);

    const isManager =
      activeEmployee.role === "team_lead" || activeEmployee.role === "manager";

    const visibleTasks = isManager
      ? store.tasks
      : store.tasks.filter((t) => t.assignedEmployeeId === activeEmployee.id);

    const visibleFollowUps = isManager
      ? store.followUps
      : store.followUps.filter((f) => f.ownerEmployeeId === activeEmployee.id);

    const daily = generateDailyPlan({
      employeeId: activeEmployee.id,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      calendarEvents: store.calendarEvents,
      now,
      targetDate,
    });

    const weekly = generateWeeklyPlan({
      employeeId: activeEmployee.id,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      calendarEvents: store.calendarEvents,
      now,
      weekStartOverride: targetMonday,
    });

    const weeklySummary = buildWeeklySummaryReport({
      employee: activeEmployee,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      now,
    });

    const myReminders = store.reminders
      .filter((r) => r.employeeId === activeEmployee.id)
      .slice(0, 40);

    return {
      activeEmployee,
      employees: store.employees,
      settings,
      allSettings: store.settings,
      effectiveNowIso: now.toISOString(),
      simulatedNowIso: store.simulatedNowIso,
      effectiveDateStr: nowParts.dateStr,
      effectiveTimeStr: nowParts.timeStr,
      effectiveWeekdayIndex: nowParts.weekdayIndex,
      isManager,
      tasks: visibleTasks,
      allTasksSummary: store.tasks.map((t) => ({
        id: t.id,
        title: t.title,
        assignedEmployeeId: t.assignedEmployeeId,
        status: t.status,
      })),
      followUps: visibleFollowUps,
      meetings: store.meetings,
      calendarEvents: store.calendarEvents,
      dailyPlan: daily.day,
      weeklyPlan: weekly,
      weeklySummary,
      dueReminders: dueNow,
      reminderHistory: myReminders,
      googleSyncLog: store.googleSyncLog.slice(0, 15),
      integrations: getIntegrationStatus({
        googleConnected: hasGoogleTokens(),
        googleAuthMode: getGoogleAuthMode(),
        googleServiceAccountEmail: getGoogleServiceAccountEmail(),
        googleAccountEmail: getGoogleConnectedEmail(),
      }),
      demoSamples: DEMO_MEETING_SAMPLES.map((s) => ({
        id: s.id,
        title: s.title,
        languageMode: s.languageMode,
        description: s.description,
      })),
    };
  });

  return NextResponse.json(payload);
}

export async function POST(request: Request) {
  const body = await request.json();

  if (body.action === "reset_demo") {
    const fresh = resetDemoStore();
    return NextResponse.json({ ok: true, activeEmployeeId: fresh.activeEmployeeId });
  }

  if (body.action === "switch_employee" && typeof body.employeeId === "string") {
    const ok = mutateStore((store) => {
      const exists = store.employees.some((e) => e.id === body.employeeId);
      if (!exists) return false;
      store.activeEmployeeId = body.employeeId;
      return true;
    });
    if (!ok) return NextResponse.json({ error: "Employee not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "set_demo_clock") {
    const updatedIso = mutateStore((store) => {
      const emp = store.employees.find((e) => e.id === store.activeEmployeeId);
      const tz = (emp && store.settings[emp.id]?.timezone) || DEFAULT_TIMEZONE;
      const realNowParts = getZonedParts(new Date(), tz);
      const monday = getMondayOfWeek(realNowParts.dateStr);
      const tuesday = addDaysToDateStr(monday, 1);
      const friday = addDaysToDateStr(monday, 4);

      switch (body.preset) {
        case "live":
          store.simulatedNowIso = null;
          break;
        case "tuesday_0915":
          store.simulatedNowIso = buildZonedIso(tuesday, "09:15", tz);
          break;
        case "tuesday_1445":
          store.simulatedNowIso = buildZonedIso(tuesday, "14:45", tz);
          break;
        case "tuesday_1600":
          store.simulatedNowIso = buildZonedIso(tuesday, "16:00", tz);
          break;
        case "friday_0915":
          store.simulatedNowIso = buildZonedIso(friday, "09:15", tz);
          break;
        case "friday_1635":
          store.simulatedNowIso = buildZonedIso(friday, "16:35", tz);
          break;
        default:
          if (typeof body.simulatedNowIso === "string") {
            store.simulatedNowIso = body.simulatedNowIso;
          }
          break;
      }
      return store.simulatedNowIso;
    });
    return NextResponse.json({ ok: true, simulatedNowIso: updatedIso });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
