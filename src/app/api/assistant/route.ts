import { NextResponse } from "next/server";
import {
  addDaysToDateStr,
  buildZonedIso,
  DEFAULT_TIMEZONE,
  formatTime12h,
  getEffectiveNow,
  getZonedParts,
  minutesToHHmm,
  parseTimeToMinutes,
  resolveNamedWeekdayDate,
} from "@/lib/date";
import {
  checkGoogleCalendarAvailability,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  fetchGoogleCalendarEvents,
  getGoogleCalendarUserTimeZone,
  hasGoogleTokens,
  updateGoogleCalendarEvent,
} from "@/lib/google";
import { parseAssistantIntentLocally, type AssistantIntent } from "@/lib/intelligence";
import { detectCommandLanguage, formatLocalizedReply } from "@/lib/multilingual";
import { generateDailyPlan } from "@/lib/planner";
import { buildTaskCompletionReminders, buildWeeklySummaryReport } from "@/lib/reminders";
import { createDefaultSettings, mutateStore, readStore } from "@/lib/store";
import type { CalendarEvent, Employee, ReminderRecord, SupportedLanguage, Task } from "@/lib/types";

export const dynamic = "force-dynamic";

function parseTimeTextTo24h(timeText?: string): string {
  if (!timeText) return "10:00";
  const m = timeText.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return "10:00";
  let h = Number(m[1]);
  const min = Number(m[2] || "0");
  const mer = m[3]?.toLowerCase();
  if (mer === "pm" && h < 12) h += 12;
  if (mer === "am" && h === 12) h = 0;
  return `${String(Math.max(0, Math.min(23, h))).padStart(2, "0")}:${String(
    Math.max(0, Math.min(59, min))
  ).padStart(2, "0")}`;
}

function resolveDateHintToStr(dateHint: string | undefined, baseDateStr: string): string {
  if (!dateHint) return baseDateStr;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateHint)) return dateHint;
  const resolved = resolveNamedWeekdayDate(dateHint, baseDateStr);
  return resolved || addDaysToDateStr(baseDateStr, 1);
}

function findEmployeeByName(employees: Employee[], query?: string): Employee | null {
  if (!query) return null;
  const q = query.trim().toLowerCase();
  return (
    employees.find(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.speakerAliases.some((a) => a.toLowerCase() === q)
    ) ?? null
  );
}

async function resolveIntentWithOptionalLLM(params: {
  command: string;
  preferredLang: string;
  employees: Employee[];
  baseDateStr: string;
  timeZone: string;
}): Promise<AssistantIntent> {
  const { command, preferredLang, employees, baseDateStr, timeZone } = params;
  const openAiKey = process.env.OPENAI_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!openAiKey && !geminiKey) {
    return parseAssistantIntentLocally(command, preferredLang);
  }

  const empNames = employees.map((e) => `${e.name} (${e.jobTitle})`).join(", ");
  const systemInstruction = `You are HuddlePilot's multilingual workplace voice AI.
Understand English, Kannada, Hindi, Tamil, Telugu, and natural code-switching (regional language + English technical terms like project, meeting, schedule, deadline, Google Calendar, task, assign, deployment, API, sprint, bug, testing).
Today's date: ${baseDateStr} (${timeZone}). Team members: ${empNames}.
Preferred language setting: ${preferredLang}.

Return STRICT JSON:
{
  "intent": "list_today_tasks" | "list_pending_tasks" | "list_today_meetings" | "check_availability" | "complete_task" | "assign_task" | "create_reminder" | "schedule_meeting" | "update_meeting" | "cancel_meeting" | "sync_tasks_to_calendar" | "list_week_remaining" | "prepare_weekly_report" | "unknown",
  "detectedLanguage": "en-IN" | "kn-IN" | "hi-IN" | "ta-IN" | "te-IN",
  "taskQuery": string | null,
  "taskTitle": string | null,
  "assigneeName": string | null,
  "contactName": string | null,
  "timeText": string | null,
  "endTimeText": string | null,
  "newTimeText": string | null,
  "dateHint": "today" | "tomorrow" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday" | "YYYY-MM-DD" | null,
  "meetingTitle": string | null,
  "eventQuery": string | null,
  "description": string | null,
  "participantNames": string[],
  "clarificationQuestion": string | null
}
Rules:
- Keep English technical terms (project meeting, deployment, API, task, Google Calendar) in English when generating titles or descriptions.
- Do NOT invent details that were not spoken. If a critical detail (like which task or employee) is ambiguous, set clarificationQuestion in detectedLanguage.`;

  try {
    let rawJson = "";
    if (geminiKey) {
      const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              { role: "user", parts: [{ text: `${systemInstruction}\n\nCommand: ${command}` }] },
            ],
            generationConfig: { responseMimeType: "application/json", temperature: 0 },
          }),
        }
      );
      if (!res.ok) return parseAssistantIntentLocally(command, preferredLang);
      const data = await res.json();
      rawJson = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    } else if (openAiKey) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openAiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || "gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemInstruction },
            { role: "user", content: command },
          ],
          temperature: 0,
        }),
      });
      if (!res.ok) return parseAssistantIntentLocally(command, preferredLang);
      const data = await res.json();
      rawJson = data.choices?.[0]?.message?.content ?? "{}";
    }

    const parsed = JSON.parse(rawJson);
    const intentName = parsed.intent || "unknown";
    const needsConf = [
      "complete_task",
      "schedule_meeting",
      "update_meeting",
      "cancel_meeting",
      "assign_task",
    ].includes(intentName);

    return {
      intent: intentName,
      detectedLanguage: parsed.detectedLanguage || detectCommandLanguage(command, preferredLang),
      taskQuery: parsed.taskQuery || undefined,
      taskTitle: parsed.taskTitle || undefined,
      assigneeName: parsed.assigneeName || undefined,
      contactName: parsed.contactName || undefined,
      timeText: parsed.timeText || undefined,
      endTimeText: parsed.endTimeText || undefined,
      newTimeText: parsed.newTimeText || undefined,
      dateHint: parsed.dateHint || undefined,
      meetingTitle: parsed.meetingTitle || undefined,
      eventQuery: parsed.eventQuery || undefined,
      description: parsed.description || undefined,
      participantNames: Array.isArray(parsed.participantNames) ? parsed.participantNames : undefined,
      clarificationQuestion: parsed.clarificationQuestion || undefined,
      requiresConfirmation: needsConf,
    };
  } catch {
    return parseAssistantIntentLocally(command, preferredLang);
  }
}

export async function POST(request: Request) {
  const body = await request.json();
  const command = String(body.command || "").trim();
  const requestedLanguage = String(body.language || "auto");
  const confirmedAction = body.confirmedAction as
    | { type: string; payload: Record<string, string> }
    | undefined;

  // Handle confirmed Calendar & Task actions
  if (confirmedAction) {
    const lang = (confirmedAction.payload.lang || "en-IN") as SupportedLanguage;

    if (confirmedAction.type === "complete_task") {
      const taskId = confirmedAction.payload.taskId;
      const result = mutateStore((store) => {
        const task = store.tasks.find((t) => t.id === taskId);
        if (!task) return null;
        task.status = "completed";
        task.completedAt = getEffectiveNow(store.simulatedNowIso).toISOString();
        const reminders = buildTaskCompletionReminders(store, task);
        return { task, reminders };
      });
      if (!result) {
        return NextResponse.json({
          spokenResponse: "I could not find that task anymore.",
          responseLanguage: lang,
          requiresConfirmation: false,
        });
      }
      const extraMsg = result.reminders[0]?.message || "";
      return NextResponse.json({
        spokenResponse: `Done. Marked "${result.task.title}" as completed. ${extraMsg}`,
        responseLanguage: lang,
        actionTaken: "task_completed",
        triggeredReminders: result.reminders,
        requiresConfirmation: false,
      });
    }

    if (confirmedAction.type === "assign_task") {
      const { title, assigneeId, assigneeName, dateStr } = confirmedAction.payload;
      const createdTask = mutateStore((store) => {
        const now = getEffectiveNow(store.simulatedNowIso);
        const task: Task = {
          id: `task-voice-${Date.now()}`,
          title,
          description: `Assigned via HuddlePilot voice assistant.`,
          assignedEmployeeId: assigneeId,
          createdByEmployeeId: store.activeEmployeeId,
          sourceMeetingId: null,
          deadlineDate: dateStr,
          deadlineTime: "17:00",
          priority: "high",
          estimatedMinutes: 60,
          status: "pending",
          dependsOnTaskIds: [],
          createdAt: now.toISOString(),
        };
        store.tasks.push(task);
        return task;
      });
      return NextResponse.json({
        spokenResponse: formatLocalizedReply("task_assigned", lang, {
          title: createdTask.title,
          assignee: assigneeName,
          dateLabel: dateStr,
        }),
        responseLanguage: lang,
        actionTaken: "task_assigned",
        data: createdTask,
        requiresConfirmation: false,
      });
    }

    if (confirmedAction.type === "schedule_meeting") {
      const { title, dateStr, startTime, endTime, description, attendeeIdsJson, idempotencyKey } =
        confirmedAction.payload;

      const store = readStore();
      const emp = store.employees.find((e) => e.id === store.activeEmployeeId);
      const localTz = (emp && store.settings[emp.id]?.timezone) || DEFAULT_TIMEZONE;
      const calTz = (hasGoogleTokens() ? await getGoogleCalendarUserTimeZone() : null) || localTz;

      const resolvedEndTime =
        endTime || minutesToHHmm(parseTimeToMinutes(startTime) + 45);
      const startAt = buildZonedIso(dateStr, startTime, calTz);
      const endAt = buildZonedIso(dateStr, resolvedEndTime, calTz);

      // Duplicate protection locally
      const existingDup = store.calendarEvents.find(
        (ev) =>
          (idempotencyKey && ev.idempotencyKey === idempotencyKey) ||
          (ev.title.trim().toLowerCase() === title.trim().toLowerCase() &&
            Math.abs(new Date(ev.startAt).getTime() - new Date(startAt).getTime()) < 60000)
      );
      if (existingDup) {
        return NextResponse.json({
          spokenResponse: formatLocalizedReply("scheduled_success", lang, {
            title: existingDup.title,
            dateLabel: dateStr,
            timeLabel: formatTime12h(startTime),
            googleSynced: existingDup.source === "google_calendar",
          }),
          responseLanguage: lang,
          actionTaken: "meeting_scheduled",
          deduplicated: true,
          requiresConfirmation: false,
        });
      }

      let attendeeIds = [store.activeEmployeeId];
      try {
        const parsedIds = attendeeIdsJson ? JSON.parse(attendeeIdsJson) : [];
        if (Array.isArray(parsedIds) && parsedIds.length > 0) attendeeIds = parsedIds;
      } catch {
        // Use active employee
      }

      const attendeeEmails = store.employees
        .filter((e) => attendeeIds.includes(e.id))
        .map((e) => e.email);
      const attendeeNames = store.employees
        .filter((e) => attendeeIds.includes(e.id))
        .map((e) => e.name);

      let googleResult = null;
      if (hasGoogleTokens()) {
        googleResult = await createGoogleCalendarEvent({
          title,
          startAt,
          endAt,
          timeZone: calTz,
          attendeeEmails,
          description: description || "Scheduled via HuddlePilot Voice Assistant",
          idempotencyKey,
        });
      }

      const evt = mutateStore((s) => {
        const created: CalendarEvent = {
          id: `evt-${Date.now()}`,
          title,
          description: description || undefined,
          startAt,
          endAt,
          timeZone: calTz,
          attendeeEmployeeIds: attendeeIds,
          attendeeNames: attendeeNames.length > 0 ? attendeeNames : [emp?.name ?? "You"],
          location: "Google Meet",
          source: googleResult?.status === "success" ? "google_calendar" : "local",
          googleEventId: googleResult?.data?.googleEventId ?? null,
          htmlLink: googleResult?.data?.htmlLink ?? null,
          idempotencyKey: idempotencyKey || null,
          createdByEmployeeId: s.activeEmployeeId,
        };
        s.calendarEvents.push(created);
        if (googleResult) {
          s.googleSyncLog.unshift({
            id: `gsync-${Date.now()}`,
            service: "calendar",
            action: `Voice schedule "${title}"`,
            status: googleResult.status,
            detail: googleResult.detail,
            timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
          });
        }
        return created;
      });

      return NextResponse.json({
        spokenResponse: formatLocalizedReply("scheduled_success", lang, {
          title: evt.title,
          dateLabel: dateStr,
          timeLabel: formatTime12h(startTime),
          googleSynced: googleResult?.status === "success",
        }),
        responseLanguage: lang,
        actionTaken: "meeting_scheduled",
        googleResult,
        requiresConfirmation: false,
      });
    }

    if (confirmedAction.type === "update_meeting") {
      const { eventId, dateStr, newStartTime } = confirmedAction.payload;
      const store = readStore();
      const target = store.calendarEvents.find((ev) => ev.id === eventId);
      if (!target) {
        return NextResponse.json({
          spokenResponse: "Could not find that meeting anymore.",
          responseLanguage: lang,
          requiresConfirmation: false,
        });
      }

      const emp = store.employees.find((e) => e.id === store.activeEmployeeId);
      const calTz =
        target.timeZone ||
        (hasGoogleTokens() ? await getGoogleCalendarUserTimeZone() : null) ||
        (emp && store.settings[emp.id]?.timezone) ||
        DEFAULT_TIMEZONE;

      const oldStart = getZonedParts(new Date(target.startAt), calTz);
      const oldEnd = getZonedParts(new Date(target.endAt), calTz);
      const durMin = Math.max(
        15,
        parseTimeToMinutes(oldEnd.timeStr) - parseTimeToMinutes(oldStart.timeStr)
      );
      const targetDate = dateStr || oldStart.dateStr;
      const newEndTime = minutesToHHmm(parseTimeToMinutes(newStartTime) + durMin);
      const newStartAt = buildZonedIso(targetDate, newStartTime, calTz);
      const newEndAt = buildZonedIso(targetDate, newEndTime, calTz);

      let googleResult = null;
      if (target.googleEventId && hasGoogleTokens()) {
        googleResult = await updateGoogleCalendarEvent({
          googleEventId: target.googleEventId,
          startAt: newStartAt,
          endAt: newEndAt,
          timeZone: calTz,
        });
      }

      mutateStore((s) => {
        const ev = s.calendarEvents.find((x) => x.id === eventId);
        if (!ev) return;
        ev.startAt = newStartAt;
        ev.endAt = newEndAt;
        ev.timeZone = calTz;
        if (googleResult) {
          s.googleSyncLog.unshift({
            id: `gsync-${Date.now()}`,
            service: "calendar",
            action: `Voice move "${ev.title}"`,
            status: googleResult.status,
            detail: googleResult.detail,
            timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
          });
        }
      });

      return NextResponse.json({
        spokenResponse: formatLocalizedReply("updated_success", lang, {
          title: target.title,
          dateLabel: targetDate,
          timeLabel: formatTime12h(newStartTime),
        }),
        responseLanguage: lang,
        actionTaken: "meeting_updated",
        googleResult,
        requiresConfirmation: false,
      });
    }

    if (confirmedAction.type === "cancel_meeting") {
      const { eventId } = confirmedAction.payload;
      const store = readStore();
      const target = store.calendarEvents.find((ev) => ev.id === eventId);
      if (!target) {
        return NextResponse.json({
          spokenResponse: "Could not find that meeting anymore.",
          responseLanguage: lang,
          requiresConfirmation: false,
        });
      }

      let googleResult = null;
      if (target.googleEventId && hasGoogleTokens()) {
        googleResult = await deleteGoogleCalendarEvent(target.googleEventId);
      }

      mutateStore((s) => {
        const idx = s.calendarEvents.findIndex((x) => x.id === eventId);
        if (idx !== -1) s.calendarEvents.splice(idx, 1);
        if (googleResult) {
          s.googleSyncLog.unshift({
            id: `gsync-${Date.now()}`,
            service: "calendar",
            action: `Voice cancel "${target.title}"`,
            status: googleResult.status,
            detail: googleResult.detail,
            timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
          });
        }
      });

      return NextResponse.json({
        spokenResponse: formatLocalizedReply("cancelled_success", lang, {
          title: target.title,
        }),
        responseLanguage: lang,
        actionTaken: "meeting_cancelled",
        googleResult,
        requiresConfirmation: false,
      });
    }
  }

  if (!command) {
    return NextResponse.json({ error: "Voice or text command is required." }, { status: 400 });
  }

  const store = readStore();
  const emp = store.employees.find((e) => e.id === store.activeEmployeeId) ?? store.employees[0];
  const settings = store.settings[emp.id] ?? createDefaultSettings(emp.id);
  const tz = settings.timezone || DEFAULT_TIMEZONE;
  const now = getEffectiveNow(store.simulatedNowIso);
  const parts = getZonedParts(now, tz);
  const preferredLang =
    requestedLanguage === "auto" ? settings.preferredLanguage : requestedLanguage;

  const intent = await resolveIntentWithOptionalLLM({
    command,
    preferredLang,
    employees: store.employees,
    baseDateStr: parts.dateStr,
    timeZone: tz,
  });

  const lang: SupportedLanguage =
    requestedLanguage !== "auto" &&
    ["en-IN", "kn-IN", "hi-IN", "ta-IN", "te-IN"].includes(requestedLanguage)
      ? detectCommandLanguage(command, requestedLanguage)
      : intent.detectedLanguage || detectCommandLanguage(command, settings.preferredLanguage);

  if (intent.clarificationQuestion && intent.intent === "unknown") {
    return NextResponse.json({
      spokenResponse: intent.clarificationQuestion,
      responseLanguage: lang,
      intent,
    });
  }

  if (intent.intent === "list_today_tasks") {
    const { day } = generateDailyPlan({
      employeeId: emp.id,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      calendarEvents: store.calendarEvents,
      now,
      targetDate: parts.dateStr,
    });
    const todayTasks = day.blocks.filter((b) => b.kind === "task" && b.status !== "completed");
    const itemsText = todayTasks
      .map((b) => `${b.title} (${formatTime12h(b.startTime)})`)
      .join("; ");
    const response =
      todayTasks.length > 0
        ? formatLocalizedReply("tasks_today", lang, {
            count: todayTasks.length,
            itemsText,
          })
        : formatLocalizedReply("tasks_none", lang);
    return NextResponse.json({
      spokenResponse: response,
      responseLanguage: lang,
      intent,
      data: todayTasks,
    });
  }

  if (intent.intent === "list_pending_tasks" || intent.intent === "list_week_remaining") {
    const pending = store.tasks.filter(
      (t) => t.assignedEmployeeId === emp.id && t.status !== "completed"
    );
    const itemsText = pending.map((t) => `${t.title} (${t.deadlineDate})`).join("; ");
    const response =
      pending.length > 0
        ? formatLocalizedReply("tasks_today", lang, { count: pending.length, itemsText })
        : formatLocalizedReply("tasks_none", lang);
    return NextResponse.json({
      spokenResponse: response,
      responseLanguage: lang,
      intent,
      data: pending,
    });
  }

  if (intent.intent === "list_today_meetings") {
    const targetDate = resolveDateHintToStr(intent.dateHint || "today", parts.dateStr);
    let events = store.calendarEvents;

    if (hasGoogleTokens()) {
      const startDay = buildZonedIso(targetDate, "00:00", tz);
      const endDay = buildZonedIso(targetDate, "23:59", tz);
      const gRes = await fetchGoogleCalendarEvents(startDay, endDay);
      if (gRes.status === "success" && gRes.data) {
        events = gRes.data;
      }
    }

    const matching = events.filter((ev) => {
      const evDate = getZonedParts(new Date(ev.startAt), tz).dateStr;
      const isMine =
        ev.source === "google_calendar" ||
        ev.attendeeEmployeeIds.includes(emp.id) ||
        ev.createdByEmployeeId === emp.id;
      return isMine && evDate === targetDate;
    });

    const itemsText = matching
      .map(
        (m) =>
          `${m.title} (${formatTime12h(getZonedParts(new Date(m.startAt), tz).timeStr)})`
      )
      .join("; ");

    const response =
      matching.length > 0
        ? formatLocalizedReply("meetings_today", lang, {
            count: matching.length,
            itemsText,
          })
        : formatLocalizedReply("meetings_none", lang, { dateLabel: intent.dateHint || targetDate });

    return NextResponse.json({
      spokenResponse: response,
      responseLanguage: lang,
      intent,
      data: matching,
    });
  }

  if (intent.intent === "check_availability") {
    const dateStr = resolveDateHintToStr(intent.dateHint || "today", parts.dateStr);
    const startTime = parseTimeTextTo24h(intent.timeText || "15:00");
    const endTime = intent.endTimeText
      ? parseTimeTextTo24h(intent.endTimeText)
      : minutesToHHmm(parseTimeToMinutes(startTime) + 60);
    const calTz = (hasGoogleTokens() ? await getGoogleCalendarUserTimeZone() : null) || tz;
    const startAt = buildZonedIso(dateStr, startTime, calTz);
    const endAt = buildZonedIso(dateStr, endTime, calTz);

    const sMs = new Date(startAt).getTime();
    const eMs = new Date(endAt).getTime();
    const localConflicts = store.calendarEvents.filter((ev) => {
      const evS = new Date(ev.startAt).getTime();
      const evE = new Date(ev.endAt).getTime();
      return evS < eMs && evE > sMs;
    });

    const gAvail = hasGoogleTokens()
      ? await checkGoogleCalendarAvailability({ timeMinIso: startAt, timeMaxIso: endAt, timeZone: calTz })
      : null;

    const conflicts = [
      ...localConflicts,
      ...((gAvail?.status === "success" ? gAvail.data?.conflictingEvents : []) ?? []).filter(
        (g) => !localConflicts.some((l) => l.googleEventId && l.googleEventId === g.googleEventId)
      ),
    ];

    const available =
      conflicts.length === 0 && (gAvail?.status === "success" ? Boolean(gAvail.data?.available) : true);

    const response = available
      ? formatLocalizedReply("availability_free", lang, {
          dateLabel: intent.dateHint || dateStr,
          timeLabel: formatTime12h(startTime),
        })
      : formatLocalizedReply("availability_busy", lang, {
          dateLabel: intent.dateHint || dateStr,
          timeLabel: formatTime12h(startTime),
          itemsText: conflicts.map((c) => c.title).join(", "),
        });

    return NextResponse.json({
      spokenResponse: response,
      responseLanguage: lang,
      intent,
      data: { available, conflicts, googleConnected: hasGoogleTokens() },
    });
  }

  if (intent.intent === "assign_task") {
    const targetEmp = findEmployeeByName(store.employees, intent.assigneeName);
    if (!targetEmp) {
      return NextResponse.json({
        spokenResponse: formatLocalizedReply("clarification", lang, {
          extra: `Please specify which employee should own "${intent.taskTitle || "this task"}".`,
        }),
        responseLanguage: lang,
        intent,
        requiresConfirmation: false,
      });
    }
    const dateStr = resolveDateHintToStr(intent.dateHint || "tomorrow", parts.dateStr);
    const taskTitle = intent.taskTitle || "Workplace task";

    return NextResponse.json({
      spokenResponse: formatLocalizedReply("confirm_assign_task", lang, {
        title: taskTitle,
        assignee: targetEmp.name,
        dateLabel: intent.dateHint || dateStr,
      }),
      responseLanguage: lang,
      intent,
      requiresConfirmation: true,
      pendingAction: {
        type: "assign_task",
        label: `Assign "${taskTitle}" to ${targetEmp.name} (${dateStr})`,
        payload: {
          title: taskTitle,
          assigneeId: targetEmp.id,
          assigneeName: targetEmp.name,
          dateStr,
          lang,
        },
      },
    });
  }

  if (intent.intent === "complete_task") {
    const query = (intent.taskQuery || "").toLowerCase();
    const myPending = store.tasks.filter(
      (t) => t.assignedEmployeeId === emp.id && t.status !== "completed"
    );
    const match =
      myPending.find((t) => t.title.toLowerCase().includes(query)) ??
      myPending.find((t) =>
        query
          .split(/\s+/)
          .filter((w) => w.length > 2)
          .some((w) => t.title.toLowerCase().includes(w))
      );

    if (!match) {
      return NextResponse.json({
        spokenResponse: `I could not find an open task matching "${intent.taskQuery}". Please specify the task name.`,
        responseLanguage: lang,
        intent,
        requiresConfirmation: false,
      });
    }

    return NextResponse.json({
      spokenResponse: `Please confirm: should I mark "${match.title}" as completed?`,
      responseLanguage: lang,
      intent,
      requiresConfirmation: true,
      pendingAction: {
        type: "complete_task",
        label: `Mark "${match.title}" as completed`,
        payload: { taskId: match.id, lang },
      },
    });
  }

  if (intent.intent === "create_reminder") {
    const time24 = parseTimeTextTo24h(intent.timeText || "14:00");
    const title = intent.contactName ? `Contact ${intent.contactName}` : "Voice Reminder";
    const msg = intent.contactName
      ? `Reminder: Contact ${intent.contactName} at ${formatTime12h(time24)}.`
      : `Reminder: ${command}`;

    const rem = mutateStore((s) => {
      const created: ReminderRecord = {
        id: `rem-voice-${Date.now()}`,
        employeeId: emp.id,
        type: "custom_voice",
        title,
        message: msg,
        dueAt: buildZonedIso(parts.dateStr, time24, tz),
        status: "pending",
        dedupeKey: `voice-${Date.now()}`,
        createdAt: now.toISOString(),
      };
      s.reminders.unshift(created);
      return created;
    });

    return NextResponse.json({
      spokenResponse: `Got it. I set a reminder for ${formatTime12h(time24)}: ${title}.`,
      responseLanguage: lang,
      actionTaken: "reminder_created",
      data: rem,
    });
  }

  if (intent.intent === "schedule_meeting") {
    const dateStr = resolveDateHintToStr(intent.dateHint || "tomorrow", parts.dateStr);
    const startTime = parseTimeTextTo24h(intent.timeText || "10:00 AM");
    const endTime = intent.endTimeText
      ? parseTimeTextTo24h(intent.endTimeText)
      : minutesToHHmm(parseTimeToMinutes(startTime) + 45);
    const meetingTitle = intent.meetingTitle || "Project Meeting";

    const participantIds = new Set<string>([emp.id]);
    for (const pName of intent.participantNames ?? []) {
      const found = findEmployeeByName(store.employees, pName);
      if (found) participantIds.add(found.id);
    }
    const idempotencyKey = `hp-voice-${meetingTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${dateStr}-${startTime}`;

    return NextResponse.json({
      spokenResponse: formatLocalizedReply("confirm_schedule", lang, {
        title: meetingTitle,
        dateLabel: intent.dateHint || dateStr,
        timeLabel: formatTime12h(startTime),
      }),
      responseLanguage: lang,
      intent,
      requiresConfirmation: true,
      pendingAction: {
        type: "schedule_meeting",
        label: `Schedule "${meetingTitle}" on ${dateStr} (${formatTime12h(startTime)} – ${formatTime12h(endTime)})${
          hasGoogleTokens() ? " in Google Calendar" : ""
        }`,
        payload: {
          title: meetingTitle,
          dateStr,
          startTime,
          endTime,
          description: intent.description || "",
          attendeeIdsJson: JSON.stringify(Array.from(participantIds)),
          idempotencyKey,
          lang,
        },
      },
    });
  }

  if (intent.intent === "update_meeting") {
    const query = (intent.eventQuery || "").toLowerCase();
    const candidate =
      store.calendarEvents.find((ev) =>
        query && query !== "meeting"
          ? ev.title.toLowerCase().includes(query)
          : true
      ) ?? store.calendarEvents[0];

    if (!candidate) {
      return NextResponse.json({
        spokenResponse: formatLocalizedReply("meetings_none", lang, { dateLabel: "today" }),
        responseLanguage: lang,
        intent,
        requiresConfirmation: false,
      });
    }

    const newStartTime = parseTimeTextTo24h(intent.newTimeText || intent.timeText || "16:00");
    const targetDate = intent.dateHint
      ? resolveDateHintToStr(intent.dateHint, parts.dateStr)
      : getZonedParts(new Date(candidate.startAt), tz).dateStr;

    return NextResponse.json({
      spokenResponse: formatLocalizedReply("confirm_update", lang, {
        title: candidate.title,
        dateLabel: intent.dateHint || targetDate,
        timeLabel: formatTime12h(newStartTime),
      }),
      responseLanguage: lang,
      intent,
      requiresConfirmation: true,
      pendingAction: {
        type: "update_meeting",
        label: `Move "${candidate.title}" to ${targetDate} at ${formatTime12h(newStartTime)}`,
        payload: {
          eventId: candidate.id,
          dateStr: targetDate,
          newStartTime,
          lang,
        },
      },
    });
  }

  if (intent.intent === "cancel_meeting") {
    const query = (intent.eventQuery || "").toLowerCase();
    const targetDate = intent.dateHint ? resolveDateHintToStr(intent.dateHint, parts.dateStr) : null;
    const candidate =
      store.calendarEvents.find((ev) => {
        const evDate = getZonedParts(new Date(ev.startAt), tz).dateStr;
        const dateOk = !targetDate || evDate === targetDate;
        const titleOk =
          !query || query === "meeting" || ev.title.toLowerCase().includes(query);
        return dateOk && titleOk;
      }) ??
      store.calendarEvents.find((ev) =>
        query ? ev.title.toLowerCase().includes(query) : false
      );

    if (!candidate) {
      return NextResponse.json({
        spokenResponse: formatLocalizedReply("meetings_none", lang, {
          dateLabel: intent.dateHint || "today",
        }),
        responseLanguage: lang,
        intent,
        requiresConfirmation: false,
      });
    }

    return NextResponse.json({
      spokenResponse: formatLocalizedReply("confirm_cancel", lang, {
        title: candidate.title,
      }),
      responseLanguage: lang,
      intent,
      requiresConfirmation: true,
      pendingAction: {
        type: "cancel_meeting",
        label: `Cancel "${candidate.title}"`,
        payload: { eventId: candidate.id, lang },
      },
    });
  }

  if (intent.intent === "sync_tasks_to_calendar") {
    if (!hasGoogleTokens()) {
      return NextResponse.json({
        spokenResponse: formatLocalizedReply("google_not_connected", lang),
        responseLanguage: lang,
        intent,
      });
    }
    return NextResponse.json({
      spokenResponse:
        "Use the Sync Confirmed Tasks button on the Calendar page, or confirm each task block in Google Calendar.",
      responseLanguage: lang,
      intent,
    });
  }

  if (intent.intent === "prepare_weekly_report") {
    const report = buildWeeklySummaryReport({
      employee: emp,
      settings,
      tasks: store.tasks,
      followUps: store.followUps,
      now,
    });
    return NextResponse.json({
      spokenResponse: report.summaryText,
      responseLanguage: lang,
      intent,
      data: report,
    });
  }

  return NextResponse.json({
    spokenResponse: formatLocalizedReply("unknown", lang),
    responseLanguage: lang,
    intent,
  });
}
