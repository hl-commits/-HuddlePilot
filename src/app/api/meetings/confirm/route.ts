import { NextResponse } from "next/server";
import { buildZonedIso, DEFAULT_TIMEZONE, getEffectiveNow, getZonedParts, minutesToHHmm, parseTimeToMinutes } from "@/lib/date";
import { mutateStore } from "@/lib/store";
import type {
  CalendarEvent,
  ExtractedFollowUpDraft,
  ExtractedMeetingSuggestion,
  ExtractedTaskDraft,
  FollowUp,
  Task,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json();
  const meetingId = String(body.meetingId || "");
  const taskDrafts: ExtractedTaskDraft[] = Array.isArray(body.taskDrafts) ? body.taskDrafts : [];
  const followUpDrafts: ExtractedFollowUpDraft[] = Array.isArray(body.followUps)
    ? body.followUps
    : [];
  const meetingsToSchedule: ExtractedMeetingSuggestion[] = Array.isArray(body.meetingsToSchedule)
    ? body.meetingsToSchedule
    : [];

  if (!meetingId) {
    return NextResponse.json({ error: "meetingId is required." }, { status: 400 });
  }

  const confirmedDrafts = taskDrafts.filter((d) => d.confirmed);
  if (confirmedDrafts.length === 0) {
    return NextResponse.json(
      { error: "Select at least one task draft to confirm before creating tasks." },
      { status: 400 }
    );
  }
  for (const d of confirmedDrafts) {
    if (!d.title?.trim() || !d.assignedEmployeeId || !d.deadlineDate) {
      return NextResponse.json(
        {
          error: `Confirmed task "${d.title || "Untitled"}" must have a title, an assigned employee, and a deadline date.`,
        },
        { status: 400 }
      );
    }
  }

  const result = mutateStore((store) => {
    const meeting = store.meetings.find((m) => m.id === meetingId);
    if (!meeting) return null;

    const validEmployeeIds = new Set(store.employees.map((e) => e.id));
    for (const d of confirmedDrafts) {
      if (!validEmployeeIds.has(d.assignedEmployeeId!)) {
        return {
          validationError: `Assigned employee for "${d.title}" was not found in the employee list.`,
        };
      }
    }

    const now = getEffectiveNow(store.simulatedNowIso);
    const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
    const tz = (activeEmp && store.settings[activeEmp.id]?.timezone) || DEFAULT_TIMEZONE;
    const todayStr = getZonedParts(now, tz).dateStr;

    const existingTaskKeys = new Set(
      store.tasks
        .filter((t) => t.sourceMeetingId === meeting.id)
        .map((t) => `${t.assignedEmployeeId}::${t.title.trim().toLowerCase()}`)
    );

    const draftToCreatedTaskId = new Map<string, string>();
    const createdTasks: Task[] = [];
    let skippedDuplicates = 0;

    // First pass: create non-duplicate Task objects and map draftId -> task.id
    for (const draft of confirmedDrafts) {
      const normalizedTitle = draft.title.trim();
      const dedupeKey = `${draft.assignedEmployeeId}::${normalizedTitle.toLowerCase()}`;
      const existingTask = store.tasks.find(
        (t) =>
          t.sourceMeetingId === meeting.id &&
          t.assignedEmployeeId === draft.assignedEmployeeId &&
          t.title.trim().toLowerCase() === normalizedTitle.toLowerCase()
      );
      if (existingTask || existingTaskKeys.has(dedupeKey)) {
        if (existingTask) {
          draftToCreatedTaskId.set(draft.draftId, existingTask.id);
        }
        skippedDuplicates++;
        continue;
      }

      existingTaskKeys.add(dedupeKey);
      const taskId = `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      draftToCreatedTaskId.set(draft.draftId, taskId);
      createdTasks.push({
        id: taskId,
        title: normalizedTitle,
        description: (draft.description || normalizedTitle).trim(),
        assignedEmployeeId: draft.assignedEmployeeId!,
        createdByEmployeeId: store.activeEmployeeId,
        sourceMeetingId: meeting.id,
        sourceMeetingTitle: meeting.title,
        deadlineDate: draft.deadlineDate || todayStr,
        deadlineTime: draft.deadlineTime || "17:00",
        priority: draft.priority || "medium",
        estimatedMinutes: Math.max(15, Number(draft.estimatedMinutes || 60)),
        status: "pending",
        dependsOnTaskIds: [],
        createdAt: now.toISOString(),
      });
    }

    // Second pass: resolve draft dependencies -> real task IDs
    for (const created of createdTasks) {
      const matchingDraft = confirmedDrafts.find(
        (d) => draftToCreatedTaskId.get(d.draftId) === created.id
      );
      if (matchingDraft && Array.isArray(matchingDraft.dependsOnDraftIds)) {
        created.dependsOnTaskIds = matchingDraft.dependsOnDraftIds
          .map((did) => draftToCreatedTaskId.get(did))
          .filter((id): id is string => Boolean(id) && id !== created.id);
      }
    }

    store.tasks.push(...createdTasks);

    // Create follow-ups (deduplicated per meeting)
    const existingFollowUpKeys = new Set(
      store.followUps
        .filter((f) => f.sourceMeetingId === meeting.id)
        .map((f) => `${f.ownerEmployeeId}::${f.description.trim().toLowerCase()}`)
    );
    const createdFollowUps: FollowUp[] = [];
    for (const fu of followUpDrafts) {
      if (!fu.ownerEmployeeId) continue;
      const fuKey = `${fu.ownerEmployeeId}::${fu.description.trim().toLowerCase()}`;
      if (existingFollowUpKeys.has(fuKey)) continue;
      existingFollowUpKeys.add(fuKey);

      const prereqId = fu.prerequisiteTaskDraftId
        ? draftToCreatedTaskId.get(fu.prerequisiteTaskDraftId) ?? null
        : null;
      const item: FollowUp = {
        id: `fu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        description: fu.description,
        ownerEmployeeId: fu.ownerEmployeeId,
        withEmployeeId: fu.withEmployeeId,
        withEmployeeName: fu.withEmployeeName || "Colleague",
        prerequisiteTaskId: prereqId,
        sourceMeetingId: meeting.id,
        status: "pending",
        createdAt: now.toISOString(),
      };
      createdFollowUps.push(item);
    }
    store.followUps.push(...createdFollowUps);

    // Optionally schedule suggested meetings if confirmed
    const createdEvents: CalendarEvent[] = [];
    if (body.createSuggestedMeetings) {
      for (const sug of meetingsToSchedule) {
        if (!sug.suggestedDate) continue;
        const startTime = sug.suggestedTime || "15:00";
        const endTime = minutesToHHmm(parseTimeToMinutes(startTime) + 45);
        const attendeeIds = store.employees
          .filter((e) =>
            sug.participants.some((p) => e.name.toLowerCase().includes(p.toLowerCase().split(" ")[0]))
          )
          .map((e) => e.id);
        const evt: CalendarEvent = {
          id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: sug.title,
          startAt: buildZonedIso(sug.suggestedDate, startTime, tz),
          endAt: buildZonedIso(sug.suggestedDate, endTime, tz),
          attendeeEmployeeIds:
            attendeeIds.length > 0 ? attendeeIds : [store.activeEmployeeId],
          attendeeNames: sug.participants,
          location: "HuddlePilot Sync",
          source: "local",
          createdByEmployeeId: store.activeEmployeeId,
        };
        createdEvents.push(evt);
      }
      store.calendarEvents.push(...createdEvents);
    }

    meeting.status = "confirmed";
    if (meeting.analysis) {
      meeting.analysis.taskDrafts = taskDrafts.map((d) =>
        d.confirmed
          ? { ...d, needsConfirmation: false, uncertaintyReason: undefined }
          : d
      );
    }

    return { createdTasks, skippedDuplicates, createdFollowUps, createdEvents };
  });

  if (!result) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }
  if ("validationError" in result && result.validationError) {
    return NextResponse.json({ error: result.validationError }, { status: 400 });
  }

  return NextResponse.json({ ok: true, ...result });
}
