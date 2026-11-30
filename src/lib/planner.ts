import type {
  CalendarEvent,
  DayPlan,
  EmployeeSettings,
  FollowUp,
  PlannedBlock,
  Task,
  TaskPriority,
  WeeklyPlanResult,
} from "./types";
import {
  addDaysToDateStr,
  DEFAULT_TIMEZONE,
  getDayLabel,
  getMondayOfWeek,
  getWeekdayIndex,
  getZonedParts,
  minutesToHHmm,
  parseTimeToMinutes,
} from "./date";

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
};

interface Interval {
  start: number; // minutes from 00:00
  end: number;
}

function subtractIntervals(base: Interval, blocked: Interval[]): Interval[] {
  let intervals: Interval[] = [base];
  for (const b of blocked) {
    const next: Interval[] = [];
    for (const iv of intervals) {
      if (b.end <= iv.start || b.start >= iv.end) {
        next.push(iv);
      } else {
        if (b.start > iv.start) {
          next.push({ start: iv.start, end: b.start });
        }
        if (b.end < iv.end) {
          next.push({ start: b.end, end: iv.end });
        }
      }
    }
    intervals = next;
  }
  return intervals.filter((iv) => iv.end - iv.start >= 15);
}

export function generateWeeklyPlan(params: {
  employeeId: string;
  settings: EmployeeSettings;
  tasks: Task[];
  followUps: FollowUp[];
  calendarEvents: CalendarEvent[];
  now: Date;
  weekStartOverride?: string;
}): WeeklyPlanResult {
  const { employeeId, settings, tasks, followUps, calendarEvents, now, weekStartOverride } = params;
  const tz = settings.timezone || DEFAULT_TIMEZONE;
  const nowParts = getZonedParts(now, tz);
  const todayDate = nowParts.dateStr;
  const weekStartDate = weekStartOverride ?? getMondayOfWeek(todayDate);
  const weekEndDate = addDaysToDateStr(weekStartDate, 4);

  const workStartMin = parseTimeToMinutes(settings.workdayStart || "09:00");
  const workEndMin = parseTimeToMinutes(settings.workdayEnd || "17:00");

  // Map all tasks by ID for dependency checks across team/self
  const allTasksById = new Map<string, Task>();
  for (const t of tasks) allTasksById.set(t.id, t);

  // Employee's tasks
  const employeeTasks = tasks.filter((t) => t.assignedEmployeeId === employeeId);
  const activeTasks = employeeTasks.filter((t) => t.status !== "completed");

  // Pending follow-ups owned by employee linked to a prerequisite task
  const pendingFollowUpByPrereq = new Map<string, FollowUp>();
  for (const fu of followUps) {
    if (fu.ownerEmployeeId === employeeId && fu.status === "pending" && fu.prerequisiteTaskId) {
      pendingFollowUpByPrereq.set(fu.prerequisiteTaskId, fu);
    }
  }

  // Build Monday..Friday day buckets
  const dayDates = [0, 1, 2, 3, 4].map((offset) => addDaysToDateStr(weekStartDate, offset));
  const dayBlockedMap = new Map<string, Interval[]>();
  const dayBlocksMap = new Map<string, PlannedBlock[]>();

  for (const d of dayDates) {
    dayBlockedMap.set(d, []);
    dayBlocksMap.set(d, []);
  }

  // Place calendar meetings onto days
  for (const ev of calendarEvents) {
    const isAttendee =
      ev.attendeeEmployeeIds.includes(employeeId) || ev.createdByEmployeeId === employeeId;
    if (!isAttendee) continue;
    const startParts = getZonedParts(new Date(ev.startAt), tz);
    const endParts = getZonedParts(new Date(ev.endAt), tz);
    if (!dayBlocksMap.has(startParts.dateStr)) continue;

    const sMin = parseTimeToMinutes(startParts.timeStr);
    const eMin = Math.max(sMin + 15, parseTimeToMinutes(endParts.timeStr));
    dayBlockedMap.get(startParts.dateStr)!.push({ start: sMin, end: eMin });
    dayBlocksMap.get(startParts.dateStr)!.push({
      id: `blk-ev-${ev.id}`,
      kind: "meeting",
      date: startParts.dateStr,
      startTime: minutesToHHmm(sMin),
      endTime: minutesToHHmm(eMin),
      title: ev.title,
      subtitle: ev.attendeeNames.join(", "),
      eventId: ev.id,
    });
  }

  // Add completed tasks on their completion or deadline date inside the week for context
  for (const t of employeeTasks.filter((x) => x.status === "completed")) {
    const compDate = t.completedAt
      ? getZonedParts(new Date(t.completedAt), tz).dateStr
      : t.deadlineDate;
    if (dayBlocksMap.has(compDate)) {
      const endMin = t.completedAt
        ? parseTimeToMinutes(getZonedParts(new Date(t.completedAt), tz).timeStr)
        : workStartMin + t.estimatedMinutes;
      const clampedEnd = Math.min(workEndMin, Math.max(workStartMin + 30, endMin));
      const clampedStart = Math.max(workStartMin, clampedEnd - Math.min(t.estimatedMinutes, 90));
      dayBlocksMap.get(compDate)!.push({
        id: `blk-done-${t.id}`,
        kind: "task",
        date: compDate,
        startTime: minutesToHHmm(clampedStart),
        endTime: minutesToHHmm(clampedEnd),
        title: t.title,
        subtitle: "Completed",
        taskId: t.id,
        priority: t.priority,
        status: "completed",
      });
    }
  }

  // Compute free intervals per day
  const dayFreeMap = new Map<string, Interval[]>();
  const dayAvailableMinutes = new Map<string, number>();

  for (const d of dayDates) {
    const weekdayIdx = getWeekdayIndex(d);
    const isWorking = settings.workingDays.includes(weekdayIdx);
    if (!isWorking) {
      dayFreeMap.set(d, []);
      dayAvailableMinutes.set(d, 0);
      continue;
    }
    const blocked = dayBlockedMap.get(d)!;
    // If scheduling on today and current time is already past workdayStart, start from max(workStart, rounded now)
    let effectiveStart = workStartMin;
    if (d === todayDate) {
      const nowMin = parseTimeToMinutes(nowParts.timeStr);
      // Only push start forward slightly if demo/live clock is within workday; keep morning visible if planning overview
      // Actually, let's keep full day free slots unless already past and not in morning, or start from workStartMin
      // so the daily planner always shows a realistic 9-5 layout, while marking past blocks cleanly.
      effectiveStart = Math.min(workStartMin, nowMin) === workStartMin ? workStartMin : workStartMin;
    }
    const free = subtractIntervals({ start: effectiveStart, end: workEndMin }, blocked);
    dayFreeMap.set(d, free);
    dayAvailableMinutes.set(
      d,
      free.reduce((sum, iv) => sum + (iv.end - iv.start), 0)
    );
  }

  // Track scheduled end timestamp (dayIndex * 1440 + endMin) for dependency enforcement
  const scheduledEndCursor = new Map<string, number>();
  for (const t of tasks) {
    if (t.status === "completed") {
      scheduledEndCursor.set(t.id, -1); // already finished
    }
  }

  // Place manually overridden active tasks first
  const manuallyPlacedIds = new Set<string>();
  for (const t of activeTasks) {
    if (t.manualOverride && t.scheduledDate && t.scheduledStartTime && dayFreeMap.has(t.scheduledDate)) {
      const sMin = parseTimeToMinutes(t.scheduledStartTime);
      const eMin = Math.min(workEndMin, sMin + Math.max(15, t.estimatedMinutes));
      const dayIdx = dayDates.indexOf(t.scheduledDate);
      const free = dayFreeMap.get(t.scheduledDate)!;
      dayFreeMap.set(t.scheduledDate, subtractIntervals({ start: workStartMin, end: workEndMin }, [
        ...dayBlockedMap.get(t.scheduledDate)!,
        { start: sMin, end: eMin },
      ]));
      dayBlockedMap.get(t.scheduledDate)!.push({ start: sMin, end: eMin });

      const incompleteDeps = t.dependsOnTaskIds
        .map((id) => allTasksById.get(id))
        .filter((d): d is Task => Boolean(d && d.status !== "completed"));

      dayBlocksMap.get(t.scheduledDate)!.push({
        id: `blk-task-${t.id}`,
        kind: "task",
        date: t.scheduledDate,
        startTime: minutesToHHmm(sMin),
        endTime: minutesToHHmm(eMin),
        title: t.title,
        subtitle: `Manual slot · Due ${t.deadlineDate}`,
        taskId: t.id,
        priority: t.priority,
        status: t.status,
        isOverdue: t.deadlineDate < todayDate,
        blockedByDependency: incompleteDeps.length > 0,
        dependencyTitles: incompleteDeps.map((d) => d.title),
        manualOverride: true,
      });
      scheduledEndCursor.set(t.id, dayIdx * 1440 + eMin);
      manuallyPlacedIds.add(t.id);
      void free;
    }
  }

  // Sort remaining active tasks topologically + by urgency/deadline
  const remaining = activeTasks.filter((t) => !manuallyPlacedIds.has(t.id));
  const sortedTasks: Task[] = [];
  const visited = new Set<string>();

  const baseSorted = [...remaining].sort((a, b) => {
    const aOver = a.deadlineDate < todayDate ? 1 : 0;
    const bOver = b.deadlineDate < todayDate ? 1 : 0;
    if (aOver !== bOver) return bOver - aOver;
    if (a.deadlineDate !== b.deadlineDate) return a.deadlineDate.localeCompare(b.deadlineDate);
    const pDiff = PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority];
    if (pDiff !== 0) return pDiff;
    return a.estimatedMinutes - b.estimatedMinutes;
  });

  function visit(task: Task, stack: Set<string>) {
    if (visited.has(task.id) || stack.has(task.id)) return;
    stack.add(task.id);
    for (const depId of task.dependsOnTaskIds) {
      const dep = baseSorted.find((x) => x.id === depId);
      if (dep) visit(dep, stack);
    }
    stack.delete(task.id);
    visited.add(task.id);
    sortedTasks.push(task);
  }

  for (const t of baseSorted) {
    visit(t, new Set());
  }

  const unscheduledTasks: { task: Task; reason: string }[] = [];
  let overdueCount = 0;

  // Earliest day index we schedule uncompleted work: today if within week, or Monday (0)
  const todayIdxInWeek = dayDates.indexOf(todayDate);
  const minScheduleDayIdx = todayIdxInWeek >= 0 ? todayIdxInWeek : 0;

  for (const task of sortedTasks) {
    const isOverdue = task.deadlineDate < todayDate;
    if (isOverdue) overdueCount++;

    // Determine earliest allowed cursor from incomplete dependencies
    let earliestCursor = minScheduleDayIdx * 1440 + workStartMin;
    const incompleteDeps: Task[] = [];
    let blockedByCrossEmployeeDep = false;

    for (const depId of task.dependsOnTaskIds) {
      const dep = allTasksById.get(depId);
      if (!dep || dep.status === "completed") continue;
      incompleteDeps.push(dep);

      const depCursor = scheduledEndCursor.get(depId);
      if (depCursor !== undefined && depCursor >= 0) {
        // Add 30 min buffer if there's an uncompleted follow-up linked to that prerequisite
        const extraBuffer = pendingFollowUpByPrereq.has(depId) ? 30 : 0;
        earliestCursor = Math.max(earliestCursor, depCursor + extraBuffer);
      } else if (dep.assignedEmployeeId !== employeeId) {
        // Cross-employee dependency not yet completed: schedule no earlier than dep's deadline day
        const depDayIdx = dayDates.indexOf(dep.deadlineDate);
        if (depDayIdx >= 0) {
          const depDeadlineMin = parseTimeToMinutes(dep.deadlineTime || "15:00");
          earliestCursor = Math.max(earliestCursor, depDayIdx * 1440 + depDeadlineMin);
        } else if (dep.deadlineDate > weekEndDate) {
          blockedByCrossEmployeeDep = true;
        }
      }
    }

    if (blockedByCrossEmployeeDep) {
      unscheduledTasks.push({
        task,
        reason: `Waiting on prerequisite "${incompleteDeps[0]?.title}" scheduled outside this week.`,
      });
      continue;
    }

    const duration = Math.max(15, task.estimatedMinutes);
    let placed = false;

    // Deadline day index (if overdue or due before weekStart, try earliest day; if due after weekEnd, can use any day Mon-Fri)
    const deadlineIdx = dayDates.indexOf(task.deadlineDate);
    const maxDayIdx =
      task.deadlineDate < weekStartDate
        ? dayDates.length - 1
        : deadlineIdx >= 0
          ? deadlineIdx
          : dayDates.length - 1;

    // Try fitting before deadline first
    for (let dIdx = Math.max(0, Math.floor(earliestCursor / 1440)); dIdx <= maxDayIdx; dIdx++) {
      const d = dayDates[dIdx];
      const freeList = dayFreeMap.get(d)!;
      const minAllowedStart = dIdx === Math.floor(earliestCursor / 1440) ? earliestCursor % 1440 : workStartMin;

      for (let i = 0; i < freeList.length; i++) {
        const iv = freeList[i];
        const candidateStart = Math.max(iv.start, minAllowedStart);
        if (iv.end - candidateStart >= duration) {
          const candidateEnd = candidateStart + duration;
          // Consume interval
          const updated: Interval[] = [];
          if (candidateStart > iv.start) updated.push({ start: iv.start, end: candidateStart });
          if (iv.end > candidateEnd) updated.push({ start: candidateEnd, end: iv.end });
          freeList.splice(i, 1, ...updated);

          dayBlocksMap.get(d)!.push({
            id: `blk-task-${task.id}`,
            kind: "task",
            date: d,
            startTime: minutesToHHmm(candidateStart),
            endTime: minutesToHHmm(candidateEnd),
            title: task.title,
            subtitle:
              incompleteDeps.length > 0
                ? `After: ${incompleteDeps.map((x) => x.title).join(", ")}`
                : `Due ${task.deadlineDate}`,
            taskId: task.id,
            priority: task.priority,
            status: task.status,
            isOverdue,
            blockedByDependency: incompleteDeps.length > 0,
            dependencyTitles: incompleteDeps.map((x) => x.title),
          });
          scheduledEndCursor.set(task.id, dIdx * 1440 + candidateEnd);
          placed = true;
          break;
        }
      }
      if (placed) break;
    }

    if (!placed) {
      unscheduledTasks.push({
        task,
        reason:
          deadlineIdx >= 0
            ? `Insufficient free time before ${task.deadlineDate} (${Math.round(duration / 60 * 10) / 10}h needed).`
            : `Insufficient free working hours this week (${Math.round(duration / 60 * 10) / 10}h needed).`,
      });
    }
  }

  // Add daily end-of-day reminder marker (1 hour before workdayEnd)
  const eodReminderMin = Math.max(workStartMin, workEndMin - 60);
  for (const d of dayDates) {
    const weekdayIdx = getWeekdayIndex(d);
    if (!settings.workingDays.includes(weekdayIdx)) continue;
    dayBlocksMap.get(d)!.push({
      id: `blk-rem-eod-${d}`,
      kind: "reminder",
      date: d,
      startTime: minutesToHHmm(eodReminderMin),
      endTime: minutesToHHmm(eodReminderMin + 15),
      title: "Daily progress voice check",
      subtitle: "Automatic 1-hour-before-EOD review",
    });
  }

  // Build final DayPlan array
  const days: DayPlan[] = dayDates.map((d) => {
    const weekdayIdx = getWeekdayIndex(d);
    const isWorkingDay = settings.workingDays.includes(weekdayIdx);
    const blocks = (dayBlocksMap.get(d) ?? []).sort((a, b) =>
      a.startTime.localeCompare(b.startTime)
    );

    const meetingMins = blocks
      .filter((b) => b.kind === "meeting")
      .reduce((sum, b) => sum + (parseTimeToMinutes(b.endTime) - parseTimeToMinutes(b.startTime)), 0);

    const taskMins = blocks
      .filter((b) => b.kind === "task" && b.status !== "completed")
      .reduce((sum, b) => sum + (parseTimeToMinutes(b.endTime) - parseTimeToMinutes(b.startTime)), 0);

    const totalAvail = dayAvailableMinutes.get(d) ?? 0;
    const overloadMinutes = Math.max(0, taskMins - totalAvail);
    // Also flag overloaded if > 85% of available time is packed or unscheduled tasks were due on this day
    const dueUnscheduledToday = unscheduledTasks.filter((u) => u.task.deadlineDate === d).length;
    const isOverloaded = overloadMinutes > 0 || dueUnscheduledToday > 0;

    return {
      date: d,
      dayLabel: getDayLabel(d),
      isWorkingDay,
      totalAvailableMinutes: totalAvail,
      totalScheduledTaskMinutes: taskMins,
      totalMeetingMinutes: meetingMins,
      isOverloaded,
      overloadMinutes,
      blocks,
    };
  });

  const insufficientTimeWarning =
    unscheduledTasks.length > 0
      ? `Available working hours are insufficient for ${unscheduledTasks.length} task(s): ${unscheduledTasks
          .map((u) => `"${u.task.title}" (${u.reason})`)
          .join(" ")}`
      : null;

  return {
    employeeId,
    weekStartDate,
    weekEndDate,
    days,
    unscheduledTasks,
    insufficientTimeWarning,
    overdueCount,
  };
}

export function generateDailyPlan(params: {
  employeeId: string;
  settings: EmployeeSettings;
  tasks: Task[];
  followUps: FollowUp[];
  calendarEvents: CalendarEvent[];
  now: Date;
  targetDate?: string;
}): { day: DayPlan; week: WeeklyPlanResult } {
  const tz = params.settings.timezone || DEFAULT_TIMEZONE;
  const targetDate = params.targetDate ?? getZonedParts(params.now, tz).dateStr;
  const weekStartOverride = getMondayOfWeek(targetDate);
  const week = generateWeeklyPlan({ ...params, weekStartOverride });
  const found = week.days.find((d) => d.date === targetDate) ?? week.days[0];
  return { day: found, week };
}
