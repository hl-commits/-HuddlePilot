import type {
  DemoStore,
  Employee,
  EmployeeSettings,
  FollowUp,
  ReminderRecord,
  SupportedLanguage,
  Task,
  WeeklySummaryReport,
} from "./types";
import {
  addDaysToDateStr,
  buildZonedIso,
  DEFAULT_TIMEZONE,
  formatTime12h,
  getEffectiveNow,
  getMondayOfWeek,
  getZonedParts,
  minutesToHHmm,
  parseTimeToMinutes,
} from "./date";
import { formatLocalizedReminder } from "./multilingual";
import { generateDailyPlan } from "./planner";

export function buildWeeklySummaryReport(params: {
  employee: Employee;
  settings: EmployeeSettings;
  tasks: Task[];
  followUps: FollowUp[];
  now: Date;
}): WeeklySummaryReport {
  const { employee, settings, tasks, followUps, now } = params;
  const tz = settings.timezone || DEFAULT_TIMEZONE;
  const lang: SupportedLanguage = settings.preferredLanguage || "en-IN";
  const nowParts = getZonedParts(now, tz);
  const weekStartDate = getMondayOfWeek(nowParts.dateStr);
  const weekEndDate = addDaysToDateStr(weekStartDate, 4);

  const empTasks = tasks.filter((t) => t.assignedEmployeeId === employee.id);
  const weekTasks = empTasks.filter(
    (t) =>
      (t.deadlineDate >= weekStartDate && t.deadlineDate <= weekEndDate) ||
      t.status !== "completed"
  );

  const completed = weekTasks.filter((t) => t.status === "completed");
  const pending = weekTasks.filter((t) => t.status !== "completed");
  const overdue = pending.filter((t) => t.deadlineDate < nowParts.dateStr);
  const empFollowUps = followUps.filter((f) => f.ownerEmployeeId === employee.id);
  const fuCompleted = empFollowUps.filter((f) => f.status === "completed").length;
  const fuPending = empFollowUps.filter((f) => f.status === "pending");

  const firstName = employee.name.split(" ")[0];
  const summaryText = formatLocalizedReminder("weekly_summary", lang, {
    firstName,
    weekStart: weekStartDate,
    weekEnd: weekEndDate,
    completedCount: completed.length,
    totalCount: weekTasks.length,
    pendingCount: pending.length,
    overdueCount: overdue.length,
    followUpsDone: fuCompleted,
    itemsText: pending.map((t) => t.title).join(", "),
  });

  return {
    employeeId: employee.id,
    employeeName: employee.name,
    weekStartDate,
    weekEndDate,
    tasksCompleted: completed.length,
    tasksTotal: weekTasks.length,
    tasksPending: pending,
    tasksOverdue: overdue,
    followUpsCompleted: fuCompleted,
    followUpsPending: fuPending,
    carriedForwardTasks: pending,
    summaryText,
  };
}

function upsertReminder(
  store: DemoStore,
  candidate: Omit<ReminderRecord, "id" | "createdAt">
): ReminderRecord | null {
  const existing = store.reminders.find(
    (r) => r.employeeId === candidate.employeeId && r.dedupeKey === candidate.dedupeKey
  );
  if (existing) {
    return null;
  }
  const created: ReminderRecord = {
    ...candidate,
    id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  store.reminders.unshift(created);
  return created;
}

/**
 * Evaluates all intelligent proactive reminder rules for the active employee at `effectiveNow`
 * and returns any newly due reminders ready to announce in `settings.preferredLanguage`.
 */
export function evaluateDueReminders(
  store: DemoStore,
  employeeId: string
): {
  newlyCreated: ReminderRecord[];
  dueNow: ReminderRecord[];
} {
  const employee = store.employees.find((e) => e.id === employeeId);
  const settings = store.settings[employeeId];
  if (!employee || !settings) return { newlyCreated: [], dueNow: [] };

  const tz = settings.timezone || DEFAULT_TIMEZONE;
  const lang: SupportedLanguage = settings.preferredLanguage || "en-IN";
  const now = getEffectiveNow(store.simulatedNowIso);
  const nowParts = getZonedParts(now, tz);
  const nowMin = parseTimeToMinutes(nowParts.timeStr);
  const tomorrowStr = addDaysToDateStr(nowParts.dateStr, 1);
  const firstName = employee.name.split(" ")[0];
  const newlyCreated: ReminderRecord[] = [];

  const isWorkingDay = settings.workingDays.includes(nowParts.weekdayIndex);
  const workStartMin = parseTimeToMinutes(settings.workdayStart || "09:00");
  const workEndMin = parseTimeToMinutes(settings.workdayEnd || "17:00");
  const eodTriggerMin = Math.max(workStartMin, workEndMin - 60);

  // Check if employee is currently inside a meeting
  const inMeetingNow = store.calendarEvents.some((ev) => {
    const isAttendee =
      ev.source === "google_calendar" ||
      ev.attendeeEmployeeIds.includes(employeeId) ||
      ev.createdByEmployeeId === employeeId;
    if (!isAttendee) return false;
    const s = new Date(ev.startAt).getTime();
    const e = new Date(ev.endAt).getTime();
    return now.getTime() >= s && now.getTime() <= e;
  });

  // B. Upcoming Meeting Reminders (Local & Google Calendar events)
  const advanceMin = settings.meetingReminderAdvanceMinutes || 15;
  for (const ev of store.calendarEvents) {
    const isAttendee =
      ev.source === "google_calendar" ||
      ev.attendeeEmployeeIds.includes(employeeId) ||
      ev.createdByEmployeeId === employeeId;
    if (!isAttendee) continue;
    const evStart = new Date(ev.startAt);
    const evParts = getZonedParts(evStart, tz);
    if (evParts.dateStr !== nowParts.dateStr) continue;

    const evStartMin = parseTimeToMinutes(evParts.timeStr);
    const triggerMin = evStartMin - advanceMin;
    if (nowMin >= triggerMin && nowMin < evStartMin) {
      const others = ev.attendeeNames.filter((n) => !n.startsWith(firstName)).join(" and ");
      const msg = formatLocalizedReminder("upcoming_meeting", lang, {
        title: ev.title,
        others,
        timeLabel: formatTime12h(evParts.timeStr),
      });
      const created = upsertReminder(store, {
        employeeId,
        type: "upcoming_meeting",
        language: lang,
        title: `Meeting in ${Math.max(1, evStartMin - nowMin)} min: ${ev.title}`,
        message: msg,
        dueAt: buildZonedIso(nowParts.dateStr, minutesToHHmm(triggerMin), tz),
        status: "pending",
        dedupeKey: `upcoming-${ev.id}-${nowParts.dateStr}-${advanceMin}-${lang}`,
        relatedEventId: ev.id,
      });
      if (created) newlyCreated.push(created);
    }
  }

  // B2. Upcoming Task Deadlines & Overdue Tasks
  for (const task of store.tasks) {
    if (task.assignedEmployeeId !== employeeId || task.status === "completed") continue;
    if (task.deadlineDate < nowParts.dateStr) {
      const msg = formatLocalizedReminder("overdue_task", lang, {
        firstName,
        title: task.title,
        dateLabel: task.deadlineDate,
      });
      const created = upsertReminder(store, {
        employeeId,
        type: "overdue_task",
        language: lang,
        title: `Overdue Task: ${task.title}`,
        message: msg,
        dueAt: buildZonedIso(nowParts.dateStr, settings.workdayStart || "09:00", tz),
        status: "pending",
        dedupeKey: `overdue-${task.id}-${nowParts.dateStr}-${lang}`,
        relatedTaskId: task.id,
      });
      if (created) newlyCreated.push(created);
    } else if (task.deadlineDate === nowParts.dateStr) {
      const dueMin = parseTimeToMinutes(task.deadlineTime || "17:00");
      if (nowMin >= Math.max(workStartMin, dueMin - 120) && nowMin < dueMin) {
        const msg = formatLocalizedReminder("deadline_today", lang, {
          firstName,
          title: task.title,
          timeLabel: formatTime12h(task.deadlineTime || "17:00"),
        });
        const created = upsertReminder(store, {
          employeeId,
          type: "deadline_upcoming",
          language: lang,
          title: `Due Today: ${task.title}`,
          message: msg,
          dueAt: buildZonedIso(nowParts.dateStr, minutesToHHmm(Math.max(workStartMin, dueMin - 120)), tz),
          status: "pending",
          dedupeKey: `due-today-${task.id}-${nowParts.dateStr}-${lang}`,
          relatedTaskId: task.id,
        });
        if (created) newlyCreated.push(created);
      }
    } else if (task.deadlineDate === tomorrowStr && isWorkingDay && nowMin >= eodTriggerMin) {
      const msg = formatLocalizedReminder("deadline_tomorrow", lang, {
        firstName,
        title: task.title,
        dateLabel: task.deadlineDate,
      });
      const created = upsertReminder(store, {
        employeeId,
        type: "deadline_upcoming",
        language: lang,
        title: `Due Tomorrow: ${task.title}`,
        message: msg,
        dueAt: buildZonedIso(nowParts.dateStr, minutesToHHmm(eodTriggerMin), tz),
        status: "pending",
        dedupeKey: `due-tomorrow-${task.id}-${nowParts.dateStr}-${lang}`,
        relatedTaskId: task.id,
      });
      if (created) newlyCreated.push(created);
    }
  }

  // A. Daily End-of-Day Reminder (1 hour before workday ends)
  if (isWorkingDay && nowMin >= eodTriggerMin && nowMin <= workEndMin + 15) {
    const { day } = generateDailyPlan({
      employeeId,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      calendarEvents: store.calendarEvents,
      now,
      targetDate: nowParts.dateStr,
    });
    const pendingToday = day.blocks.filter((b) => b.kind === "task" && b.status !== "completed");
    const dueTodayPending = store.tasks.filter(
      (t) =>
        t.assignedEmployeeId === employeeId &&
        t.status !== "completed" &&
        t.deadlineDate <= nowParts.dateStr
    );

    const uniqueTitles = Array.from(
      new Set([
        ...pendingToday.map((b) => b.title),
        ...dueTodayPending.map((t) => t.title),
      ])
    );

    const msg =
      uniqueTitles.length > 0
        ? formatLocalizedReminder("end_of_day_pending", lang, {
            firstName,
            count: uniqueTitles.length,
            itemsText: uniqueTitles.join(", "),
            endTimeLabel: formatTime12h(settings.workdayEnd),
          })
        : formatLocalizedReminder("end_of_day_done", lang, { firstName });

    const created = upsertReminder(store, {
      employeeId,
      type: "end_of_day",
      language: lang,
      title: uniqueTitles.length > 0 ? "1 Hour Remaining: Daily Task Check" : "Daily Tasks Complete",
      message: msg,
      dueAt: buildZonedIso(nowParts.dateStr, minutesToHHmm(eodTriggerMin), tz),
      status: "pending",
      dedupeKey: `eod-${nowParts.dateStr}-${lang}`,
    });
    if (created) newlyCreated.push(created);
  }

  // E. Friday & Weekly Closing Reminders (weekdayIndex === 5)
  if (nowParts.weekdayIndex === 5) {
    const summary = buildWeeklySummaryReport({
      employee,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      now,
    });

    if (nowMin >= workStartMin && nowMin < workStartMin + 150) {
      const msg = formatLocalizedReminder("friday_morning", lang, {
        firstName,
        completedCount: summary.tasksCompleted,
        totalCount: summary.tasksTotal,
        pendingCount: summary.tasksPending.length,
        endTimeLabel: formatTime12h(settings.workdayEnd),
      });

      const created = upsertReminder(store, {
        employeeId,
        type: "friday_morning",
        language: lang,
        title: "Friday Morning Weekly Progress Check",
        message: msg,
        dueAt: buildZonedIso(nowParts.dateStr, settings.workdayStart, tz),
        status: "pending",
        dedupeKey: `friday-morning-${nowParts.dateStr}-${lang}`,
      });
      if (created) newlyCreated.push(created);
    }

    const closingMin = Math.max(workStartMin, workEndMin - 30);
    if (nowMin >= closingMin && nowMin <= workEndMin + 30) {
      const msg =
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

      const created = upsertReminder(store, {
        employeeId,
        type: "friday_closing",
        language: lang,
        title: "Friday Pre-Logout Weekly Report Reminder",
        message: msg,
        dueAt: buildZonedIso(nowParts.dateStr, minutesToHHmm(closingMin), tz),
        status: "pending",
        dedupeKey: `friday-closing-${nowParts.dateStr}-${lang}`,
      });
      if (created) newlyCreated.push(created);
    }
  }

  // F. Motivational Message (never interrupts meetings)
  if (
    settings.motivationalMessagesEnabled &&
    isWorkingDay &&
    !inMeetingNow &&
    nowMin >= workStartMin + 120 &&
    nowMin <= workEndMin - 30
  ) {
    const text =
      nowParts.weekdayIndex === 5
        ? formatLocalizedReminder("motivational_friday", lang)
        : formatLocalizedReminder("motivational_general", lang, { dayIndex: nowParts.day });

    const created = upsertReminder(store, {
      employeeId,
      type: "motivational",
      language: lang,
      title: "HuddlePilot Encouragement",
      message: text,
      dueAt: buildZonedIso(nowParts.dateStr, minutesToHHmm(workStartMin + 120), tz),
      status: "pending",
      dedupeKey: `motivation-${nowParts.dateStr}-${lang}`,
    });
    if (created) newlyCreated.push(created);
  }

  const dueNow = store.reminders.filter((r) => {
    if (r.employeeId !== employeeId) return false;
    if (r.status === "delivered" || r.status === "dismissed") return false;
    if (r.status === "snoozed" && r.snoozedUntil) {
      return new Date(r.snoozedUntil).getTime() <= now.getTime();
    }
    return new Date(r.dueAt).getTime() <= now.getTime();
  });

  return { newlyCreated, dueNow };
}

/**
 * C & D: Generates localized follow-up, next-action, and dependency-unblocking reminders on task completion.
 */
export function buildTaskCompletionReminders(
  store: DemoStore,
  completedTask: Task
): ReminderRecord[] {
  const employee = store.employees.find((e) => e.id === completedTask.assignedEmployeeId);
  const settings = store.settings[completedTask.assignedEmployeeId];
  if (!employee || !settings) return [];

  const now = getEffectiveNow(store.simulatedNowIso);
  const tz = settings.timezone || DEFAULT_TIMEZONE;
  const lang: SupportedLanguage = settings.preferredLanguage || "en-IN";
  const nowParts = getZonedParts(now, tz);
  const firstName = employee.name.split(" ")[0];
  const created: ReminderRecord[] = [];

  // C. Pending follow-ups linked to this prerequisite task
  const pendingFollowUp = store.followUps.find(
    (f) => f.prerequisiteTaskId === completedTask.id && f.status === "pending"
  );

  if (pendingFollowUp) {
    const fuRem = upsertReminder(store, {
      employeeId: employee.id,
      type: "follow_up",
      language: lang,
      title: `Follow-up Required with ${pendingFollowUp.withEmployeeName}`,
      message: formatLocalizedReminder("follow_up", lang, {
        firstName,
        prereqTitle: completedTask.title,
        colleagueName: pendingFollowUp.withEmployeeName,
        followUpDesc: pendingFollowUp.description.replace(/^before continuing,?\s*/i, ""),
      }),
      dueAt: now.toISOString(),
      status: "pending",
      dedupeKey: `followup-${pendingFollowUp.id}-after-${completedTask.id}-${lang}`,
      relatedTaskId: completedTask.id,
      relatedFollowUpId: pendingFollowUp.id,
    });
    if (fuRem) created.push(fuRem);
  }

  // D. Next scheduled action in the employee's daily planner
  const { day } = generateDailyPlan({
    employeeId: employee.id,
    settings,
    tasks: store.tasks,
    followUps: store.followUps,
    calendarEvents: store.calendarEvents,
    now,
    targetDate: nowParts.dateStr,
  });

  const nowMin = parseTimeToMinutes(nowParts.timeStr);
  const nextBlock = day.blocks.find(
    (b) =>
      b.kind !== "reminder" &&
      b.status !== "completed" &&
      b.taskId !== completedTask.id &&
      parseTimeToMinutes(b.endTime) > nowMin
  );

  const nextMsg = nextBlock
    ? formatLocalizedReminder("next_action", lang, {
        prereqTitle: completedTask.title,
        title: nextBlock.title,
        timeLabel: formatTime12h(nextBlock.startTime),
      })
    : formatLocalizedReminder("next_action_clear", lang, {
        prereqTitle: completedTask.title,
      });

  const nextRem = upsertReminder(store, {
    employeeId: employee.id,
    type: "next_action",
    language: lang,
    title: nextBlock ? `Next Action: ${nextBlock.title}` : "Today's Schedule Clear",
    message: nextMsg,
    dueAt: now.toISOString(),
    status: "pending",
    dedupeKey: `next-action-${completedTask.id}-${Date.now()}`,
    relatedTaskId: nextBlock?.taskId ?? completedTask.id,
  });
  if (nextRem) created.push(nextRem);

  // Dependency-unblocking reminders for downstream tasks (in each owner's preferred language!)
  const completedIds = new Set(
    store.tasks.filter((t) => t.status === "completed").map((t) => t.id)
  );
  const downstreamTasks = store.tasks.filter(
    (t) =>
      t.status !== "completed" &&
      t.dependsOnTaskIds.includes(completedTask.id) &&
      t.dependsOnTaskIds.every((depId) => completedIds.has(depId))
  );

  for (const dt of downstreamTasks) {
    const owner = store.employees.find((e) => e.id === dt.assignedEmployeeId);
    if (!owner) continue;
    const ownerLang: SupportedLanguage =
      store.settings[owner.id]?.preferredLanguage || "en-IN";
    const ownerFirst = owner.name.split(" ")[0];
    const isSameOwner = owner.id === employee.id;
    const msg = isSameOwner
      ? formatLocalizedReminder("dependency_unblocked_self", ownerLang, {
          firstName: ownerFirst,
          title: dt.title,
        })
      : formatLocalizedReminder("dependency_unblocked_colleague", ownerLang, {
          firstName: ownerFirst,
          colleagueName: firstName,
          prereqTitle: completedTask.title,
          title: dt.title,
        });

    const unblockRem = upsertReminder(store, {
      employeeId: owner.id,
      type: "next_action",
      language: ownerLang,
      title: `Dependency Unblocked: ${dt.title}`,
      message: msg,
      dueAt: now.toISOString(),
      status: "pending",
      dedupeKey: `unblocked-${dt.id}-by-${completedTask.id}-${ownerLang}`,
      relatedTaskId: dt.id,
    });
    if (unblockRem) created.push(unblockRem);
  }

  return created;
}
