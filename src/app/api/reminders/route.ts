import { NextResponse } from "next/server";
import {
  addDaysToDateStr,
  buildZonedIso,
  DEFAULT_TIMEZONE,
  formatTime12h,
  getEffectiveNow,
  getZonedParts,
} from "@/lib/date";
import { formatLocalizedReminder } from "@/lib/multilingual";
import { buildWeeklySummaryReport, evaluateDueReminders } from "@/lib/reminders";
import { mutateStore } from "@/lib/store";
import type { ReminderRecord, SupportedLanguage } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = mutateStore((store) => {
    const evalRes = evaluateDueReminders(store, store.activeEmployeeId);
    const history = store.reminders
      .filter((r) => r.employeeId === store.activeEmployeeId)
      .slice(0, 40);
    return { ...evalRes, history };
  });
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const body = await request.json();

  if (body.action === "mark_delivered" && body.id) {
    const updated = mutateStore((store) => {
      const rem = store.reminders.find((r) => r.id === body.id);
      if (!rem) return null;
      rem.status = "delivered";
      rem.deliveredAt = getEffectiveNow(store.simulatedNowIso).toISOString();
      return rem;
    });
    return NextResponse.json({ reminder: updated });
  }

  if (body.action === "dismiss" && body.id) {
    const updated = mutateStore((store) => {
      const rem = store.reminders.find((r) => r.id === body.id);
      if (!rem) return null;
      rem.status = "dismissed";
      return rem;
    });
    return NextResponse.json({ reminder: updated });
  }

  if (body.action === "snooze" && body.id) {
    const minutes = Math.max(1, Math.min(120, Number(body.minutes || 10)));
    const updated = mutateStore((store) => {
      const rem = store.reminders.find((r) => r.id === body.id);
      if (!rem) return null;
      const now = getEffectiveNow(store.simulatedNowIso);
      rem.status = "snoozed";
      rem.snoozedUntil = new Date(now.getTime() + minutes * 60000).toISOString();
      return rem;
    });
    return NextResponse.json({ reminder: updated });
  }

  if (body.action === "trigger_test") {
    const triggerType = String(body.triggerType || "eod_4pm");
    const overrideLang = body.language as SupportedLanguage | undefined;

    const created = mutateStore((store) => {
      const emp = store.employees.find((e) => e.id === store.activeEmployeeId);
      const settings = store.settings[store.activeEmployeeId];
      if (!emp || !settings) return null;
      const now = getEffectiveNow(store.simulatedNowIso);
      const tz = settings.timezone || DEFAULT_TIMEZONE;
      const lang: SupportedLanguage =
        overrideLang && ["en-IN", "kn-IN", "hi-IN", "ta-IN", "te-IN"].includes(overrideLang)
          ? overrideLang
          : settings.preferredLanguage || "en-IN";
      const parts = getZonedParts(now, tz);
      const firstName = emp.name.split(" ")[0];

      let title = "HuddlePilot Reminder";
      let message = "";
      let type: ReminderRecord["type"] = "end_of_day";

      if (triggerType === "eod_4pm") {
        type = "end_of_day";
        const pending = store.tasks.filter(
          (t) =>
            t.assignedEmployeeId === emp.id &&
            t.status !== "completed" &&
            t.deadlineDate <= parts.dateStr
        );
        const allPending = store.tasks.filter(
          (t) => t.assignedEmployeeId === emp.id && t.status !== "completed"
        );
        const checkList = pending.length > 0 ? pending : allPending.slice(0, 2);
        title = `4:00 PM Daily Workday Check (${lang})`;
        message =
          checkList.length > 0
            ? formatLocalizedReminder("end_of_day_pending", lang, {
                firstName,
                count: checkList.length,
                itemsText: checkList.map((t) => t.title).join(", "),
                endTimeLabel: formatTime12h(settings.workdayEnd),
              })
            : formatLocalizedReminder("end_of_day_done", lang, { firstName });
      } else if (triggerType === "upcoming_meeting") {
        type = "upcoming_meeting";
        const nextEv = store.calendarEvents.find(
          (ev) =>
            ev.source === "google_calendar" ||
            ev.attendeeEmployeeIds.includes(emp.id) ||
            ev.createdByEmployeeId === emp.id
        );
        const evTime = nextEv
          ? formatTime12h(getZonedParts(new Date(nextEv.startAt), tz).timeStr)
          : "3:00 PM";
        title = nextEv
          ? `Meeting Reminder: ${nextEv.title} (${lang})`
          : `Upcoming Meeting Reminder (${lang})`;
        message = formatLocalizedReminder("upcoming_meeting", lang, {
          title: nextEv?.title || "HR API Requirements Sync",
          others: nextEv?.attendeeNames.join(" and ") || "Team",
          timeLabel: evTime,
        });
      } else if (triggerType === "deadline") {
        type = "deadline_upcoming";
        const pendingTask = store.tasks.find(
          (t) => t.assignedEmployeeId === emp.id && t.status !== "completed"
        );
        const tomorrow = addDaysToDateStr(parts.dateStr, 1);
        title = `Task Deadline Reminder (${lang})`;
        message = formatLocalizedReminder("deadline_tomorrow", lang, {
          firstName,
          title: pendingTask?.title || "API integration",
          dateLabel: pendingTask?.deadlineDate || tomorrow,
        });
      } else if (triggerType === "friday_morning") {
        type = "friday_morning";
        const summary = buildWeeklySummaryReport({
          employee: emp,
          settings: { ...settings, preferredLanguage: lang },
          tasks: store.tasks,
          followUps: store.followUps,
          now,
        });
        title = `Friday Weekly Progress Review (${lang})`;
        message = formatLocalizedReminder("friday_morning", lang, {
          firstName,
          completedCount: summary.tasksCompleted,
          totalCount: summary.tasksTotal,
          pendingCount: summary.tasksPending.length,
          endTimeLabel: formatTime12h(settings.workdayEnd),
        });
      } else if (triggerType === "friday_closing") {
        type = "friday_closing";
        const summary = buildWeeklySummaryReport({
          employee: emp,
          settings: { ...settings, preferredLanguage: lang },
          tasks: store.tasks,
          followUps: store.followUps,
          now,
        });
        title = `Friday Pre-Logout Reminder (${lang})`;
        message =
          summary.tasksPending.length > 0
            ? formatLocalizedReminder("friday_closing_pending", lang, {
                firstName,
                completedCount: summary.tasksCompleted,
                totalCount: summary.tasksTotal,
                pendingCount: summary.tasksPending.length,
              })
            : formatLocalizedReminder("friday_closing_done", lang, {
                firstName,
                totalCount: summary.tasksTotal,
              });
      } else if (triggerType === "motivation") {
        type = "motivational";
        title = `HuddlePilot Motivation (${lang})`;
        message = formatLocalizedReminder("motivational_friday", lang);
      }

      const rem: ReminderRecord = {
        id: `rem-test-${Date.now()}`,
        employeeId: emp.id,
        type,
        language: lang,
        title,
        message,
        dueAt: now.toISOString(),
        status: "pending",
        dedupeKey: `test-${triggerType}-${lang}-${Date.now()}`,
        createdAt: now.toISOString(),
      };
      store.reminders.unshift(rem);
      return rem;
    });
    return NextResponse.json({ reminder: created });
  }

  // Custom voice reminder creation
  const title = String(body.title || "Custom Reminder").trim();
  const message = String(body.message || title).trim();
  const dateStr = String(body.date || "");
  const timeStr = String(body.time || "14:00");

  const rem = mutateStore((store) => {
    const emp = store.employees.find((e) => e.id === store.activeEmployeeId);
    const settings = emp ? store.settings[emp.id] : undefined;
    const tz = settings?.timezone || DEFAULT_TIMEZONE;
    const lang: SupportedLanguage = settings?.preferredLanguage || "en-IN";
    const now = getEffectiveNow(store.simulatedNowIso);
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
      ? dateStr
      : getZonedParts(now, tz).dateStr;

    const item: ReminderRecord = {
      id: `rem-custom-${Date.now()}`,
      employeeId: store.activeEmployeeId,
      type: "custom_voice",
      language: lang,
      title,
      message,
      dueAt: buildZonedIso(targetDate, timeStr, tz),
      status: "pending",
      dedupeKey: `custom-${Date.now()}`,
      createdAt: now.toISOString(),
    };
    store.reminders.unshift(item);
    return item;
  });

  return NextResponse.json({ reminder: rem }, { status: 201 });
}
