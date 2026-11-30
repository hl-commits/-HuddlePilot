import { NextResponse } from "next/server";
import {
  buildZonedIso,
  DEFAULT_TIMEZONE,
  getEffectiveNow,
  getZonedParts,
  minutesToHHmm,
  parseTimeToMinutes,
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
import { mutateStore, readStore } from "@/lib/store";
import type { CalendarEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = readStore();
  return NextResponse.json({
    calendarEvents: store.calendarEvents,
    googleConnected: hasGoogleTokens(),
  });
}

export async function POST(request: Request) {
  const body = await request.json();

  if (body.action === "sync_google") {
    const now = new Date();
    const minIso = new Date(now.getTime() - 2 * 86400000).toISOString();
    const maxIso = new Date(now.getTime() + 14 * 86400000).toISOString();
    const res = await fetchGoogleCalendarEvents(minIso, maxIso);

    mutateStore((store) => {
      store.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "calendar",
        action: "Pull upcoming Google Calendar events",
        status: res.status,
        detail: res.detail,
        timestamp: new Date().toISOString(),
      });
      if (res.status === "success" && res.data) {
        const remoteById = new Map(
          res.data.filter((e) => e.googleEventId).map((e) => [e.googleEventId!, e])
        );
        // Update existing Google events in place, keep local-only events
        store.calendarEvents = store.calendarEvents
          .filter((ev) => ev.source !== "google_calendar" || (ev.googleEventId && remoteById.has(ev.googleEventId)))
          .map((ev) => {
            if (ev.googleEventId && remoteById.has(ev.googleEventId)) {
              const remote = remoteById.get(ev.googleEventId)!;
              return { ...ev, ...remote, id: ev.id };
            }
            return ev;
          });

        const existingGIds = new Set(
          store.calendarEvents.map((e) => e.googleEventId).filter(Boolean)
        );
        for (const ev of res.data) {
          if (ev.googleEventId && !existingGIds.has(ev.googleEventId)) {
            store.calendarEvents.push(ev);
          }
        }
      }
    });

    return NextResponse.json(res);
  }

  if (body.action === "check_availability") {
    const dateStr = String(body.date || "");
    const startTime = String(body.startTime || "15:00");
    const durationMinutes = Math.max(15, Math.min(480, Number(body.durationMinutes || 60)));

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return NextResponse.json({ error: "Valid YYYY-MM-DD date is required." }, { status: 400 });
    }

    const store = readStore();
    const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
    const localTz = (activeEmp && store.settings[activeEmp.id]?.timezone) || DEFAULT_TIMEZONE;
    const calTz = (await getGoogleCalendarUserTimeZone()) || localTz;
    const endTime = body.endTime
      ? String(body.endTime)
      : minutesToHHmm(parseTimeToMinutes(startTime) + durationMinutes);

    const startAt = buildZonedIso(dateStr, startTime, calTz);
    const endAt = buildZonedIso(dateStr, endTime, calTz);
    const sMs = new Date(startAt).getTime();
    const eMs = new Date(endAt).getTime();

    const localConflicts = store.calendarEvents.filter((ev) => {
      const evS = new Date(ev.startAt).getTime();
      const evE = new Date(ev.endAt).getTime();
      return evS < eMs && evE > sMs;
    });

    const googleRes = hasGoogleTokens()
      ? await checkGoogleCalendarAvailability({ timeMinIso: startAt, timeMaxIso: endAt, timeZone: calTz })
      : null;

    const allConflicts = [
      ...localConflicts,
      ...((googleRes?.status === "success" ? googleRes.data?.conflictingEvents : []) ?? []).filter(
        (g) => !localConflicts.some((l) => l.googleEventId && l.googleEventId === g.googleEventId)
      ),
    ];

    const available =
      allConflicts.length === 0 && (googleRes?.status === "success" ? Boolean(googleRes.data?.available) : true);

    // Suggest free 60-min slots inside employee workday on dateStr
    const settings = activeEmp ? store.settings[activeEmp.id] : undefined;
    const workStart = parseTimeToMinutes(settings?.workdayStart || "09:00");
    const workEnd = parseTimeToMinutes(settings?.workdayEnd || "17:00");
    const dayEvents = store.calendarEvents
      .filter((ev) => getZonedParts(new Date(ev.startAt), calTz).dateStr === dateStr)
      .map((ev) => ({
        s: parseTimeToMinutes(getZonedParts(new Date(ev.startAt), calTz).timeStr),
        e: parseTimeToMinutes(getZonedParts(new Date(ev.endAt), calTz).timeStr),
      }));
    const suggestedSlots: string[] = [];
    for (let t = workStart; t + durationMinutes <= workEnd; t += 60) {
      const hasConflict = dayEvents.some((d) => d.s < t + durationMinutes && d.e > t);
      if (!hasConflict) {
        suggestedSlots.push(minutesToHHmm(t));
      }
      if (suggestedSlots.length >= 4) break;
    }

    return NextResponse.json({
      available,
      timeZone: calTz,
      startAt,
      endAt,
      conflicts: allConflicts,
      suggestedSlots,
      googleResult: googleRes,
    });
  }

  if (body.action === "sync_tasks_to_calendar") {
    if (!hasGoogleTokens()) {
      return NextResponse.json(
        {
          connected: false,
          status: "not_connected",
          detail: "Google Calendar is not connected. Connect Google Calendar first to sync tasks.",
        },
        { status: 400 }
      );
    }

    const store = readStore();
    const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
    const localTz = (activeEmp && store.settings[activeEmp.id]?.timezone) || DEFAULT_TIMEZONE;
    const calTz = (await getGoogleCalendarUserTimeZone()) || localTz;

    const pendingTasks = store.tasks.filter(
      (t) => t.assignedEmployeeId === store.activeEmployeeId && t.status !== "completed"
    );

    let syncedCount = 0;
    const createdEvents: CalendarEvent[] = [];

    for (const task of pendingTasks) {
      const endMin = parseTimeToMinutes(task.deadlineTime || "17:00");
      const startMin = Math.max(0, endMin - Math.min(120, Math.max(30, task.estimatedMinutes)));
      const startTime = minutesToHHmm(startMin);
      const endTime = minutesToHHmm(endMin);
      const startAt = buildZonedIso(task.deadlineDate, startTime, calTz);
      const endAt = buildZonedIso(task.deadlineDate, endTime, calTz);
      const key = `hp-task-${task.id}`;

      const gRes = await createGoogleCalendarEvent({
        title: `Task: ${task.title}`,
        description: task.description || `HuddlePilot task (${task.priority} priority)`,
        startAt,
        endAt,
        timeZone: calTz,
        idempotencyKey: key,
      });

      if (gRes.status === "success") {
        syncedCount += 1;
        if (!store.calendarEvents.some((e) => e.idempotencyKey === key || e.relatedTaskId === task.id)) {
          createdEvents.push({
            id: `evt-task-${task.id}`,
            title: `Task: ${task.title}`,
            description: task.description,
            startAt,
            endAt,
            timeZone: calTz,
            attendeeEmployeeIds: [task.assignedEmployeeId],
            attendeeNames: [activeEmp?.name ?? "Assignee"],
            location: "Google Calendar Task Block",
            source: "google_calendar",
            googleEventId: gRes.data?.googleEventId ?? null,
            htmlLink: gRes.data?.htmlLink ?? null,
            relatedTaskId: task.id,
            idempotencyKey: key,
            createdByEmployeeId: store.activeEmployeeId,
          });
        }
      }
    }

    mutateStore((s) => {
      s.calendarEvents.push(...createdEvents);
      s.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "calendar",
        action: "Sync confirmed tasks to Google Calendar",
        status: "success",
        detail: `Synced ${syncedCount} pending task deadline(s) to Google Calendar.`,
        timestamp: new Date().toISOString(),
      });
    });

    return NextResponse.json({
      connected: true,
      status: "success",
      detail: `Synced ${syncedCount} confirmed task(s) to Google Calendar.`,
      syncedCount,
    });
  }

  const title = String(body.title || "").trim();
  const dateStr = String(body.date || "");
  const startTime = String(body.startTime || "15:00");
  const durationMinutes = Math.max(15, Math.min(240, Number(body.durationMinutes || 45)));
  const description = typeof body.description === "string" ? body.description.trim() : undefined;

  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return NextResponse.json(
      { error: "Meeting title and valid YYYY-MM-DD date are required." },
      { status: 400 }
    );
  }

  const endTime =
    typeof body.endTime === "string" && /^\d{2}:\d{2}$/.test(body.endTime)
      ? body.endTime
      : minutesToHHmm(parseTimeToMinutes(startTime) + durationMinutes);

  const store = readStore();
  const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
  const localTz = (activeEmp && store.settings[activeEmp.id]?.timezone) || DEFAULT_TIMEZONE;
  const calTz = (hasGoogleTokens() ? await getGoogleCalendarUserTimeZone() : null) || localTz;
  const startAt = buildZonedIso(dateStr, startTime, calTz);
  const endAt = buildZonedIso(dateStr, endTime, calTz);
  const idempotencyKey =
    typeof body.idempotencyKey === "string" && body.idempotencyKey
      ? body.idempotencyKey
      : `hp-evt-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${dateStr}-${startTime}`;

  // Duplicate event prevention on repeated submissions/retries
  const duplicateLocal = store.calendarEvents.find(
    (ev) =>
      ev.idempotencyKey === idempotencyKey ||
      (ev.title.trim().toLowerCase() === title.toLowerCase() &&
        Math.abs(new Date(ev.startAt).getTime() - new Date(startAt).getTime()) < 60000)
  );
  if (duplicateLocal) {
    return NextResponse.json({
      event: duplicateLocal,
      deduplicated: true,
      detail: `Event "${title}" already exists at that time (duplicate prevented).`,
    });
  }

  const attendeeIds: string[] = Array.isArray(body.attendeeEmployeeIds)
    ? body.attendeeEmployeeIds.map(String)
    : [store.activeEmployeeId];

  const attendeeNames = store.employees
    .filter((e) => attendeeIds.includes(e.id))
    .map((e) => e.name);
  const attendeeEmails = store.employees
    .filter((e) => attendeeIds.includes(e.id))
    .map((e) => e.email);

  let googleResult = null;
  if (body.alsoPushToGoogle || hasGoogleTokens()) {
    googleResult = await createGoogleCalendarEvent({
      title,
      startAt,
      endAt,
      timeZone: calTz,
      attendeeEmails,
      description: description || "Scheduled via HuddlePilot",
      idempotencyKey,
    });
  }

  const sMs = new Date(startAt).getTime();
  const eMs = new Date(endAt).getTime();
  const overlappingEvents = store.calendarEvents.filter((ev) => {
    const evS = new Date(ev.startAt).getTime();
    const evE = new Date(ev.endAt).getTime();
    return evS < eMs && evE > sMs;
  });

  const created = mutateStore((s) => {
    const evt: CalendarEvent = {
      id: `evt-${Date.now()}`,
      title,
      description,
      startAt,
      endAt,
      timeZone: calTz,
      attendeeEmployeeIds: attendeeIds,
      attendeeNames,
      location: String(body.location || "Google Meet"),
      source: googleResult?.status === "success" ? "google_calendar" : "local",
      googleEventId: googleResult?.data?.googleEventId ?? null,
      htmlLink: googleResult?.data?.htmlLink ?? null,
      relatedTaskId: typeof body.relatedTaskId === "string" ? body.relatedTaskId : null,
      idempotencyKey,
      createdByEmployeeId: s.activeEmployeeId,
    };
    s.calendarEvents.push(evt);

    if (googleResult) {
      s.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "calendar",
        action: `Create event "${title}"`,
        status: googleResult.status,
        detail: googleResult.detail,
        timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
      });
    }
    return evt;
  });

  const overlapWarning =
    overlappingEvents.length > 0
      ? `Note: This overlaps with ${overlappingEvents.map((e) => `"${e.title}"`).join(", ")}.`
      : null;

  return NextResponse.json({ event: created, googleResult, overlapWarning }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const id = String(body.id || "");
  if (!id) {
    return NextResponse.json({ error: "Event id is required." }, { status: 400 });
  }

  const store = readStore();
  const existing = store.calendarEvents.find((ev) => ev.id === id);
  if (!existing) {
    return NextResponse.json({ error: "Calendar event not found." }, { status: 404 });
  }

  const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
  const localTz =
    existing.timeZone ||
    (activeEmp && store.settings[activeEmp.id]?.timezone) ||
    DEFAULT_TIMEZONE;
  const calTz = (hasGoogleTokens() ? await getGoogleCalendarUserTimeZone() : null) || localTz;

  const existingStartParts = getZonedParts(new Date(existing.startAt), calTz);
  const existingEndParts = getZonedParts(new Date(existing.endAt), calTz);
  const existingDuration = Math.max(
    15,
    parseTimeToMinutes(existingEndParts.timeStr) - parseTimeToMinutes(existingStartParts.timeStr)
  );

  const nextTitle = typeof body.title === "string" && body.title.trim() ? body.title.trim() : existing.title;
  const nextDate =
    typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : existingStartParts.dateStr;
  const nextStartTime =
    typeof body.startTime === "string" && /^\d{2}:\d{2}$/.test(body.startTime)
      ? body.startTime
      : existingStartParts.timeStr;
  const nextDuration =
    typeof body.durationMinutes === "number"
      ? Math.max(15, Math.min(240, body.durationMinutes))
      : existingDuration;
  const nextEndTime =
    typeof body.endTime === "string" && /^\d{2}:\d{2}$/.test(body.endTime)
      ? body.endTime
      : minutesToHHmm(parseTimeToMinutes(nextStartTime) + nextDuration);

  const nextStartAt = buildZonedIso(nextDate, nextStartTime, calTz);
  const nextEndAt = buildZonedIso(nextDate, nextEndTime, calTz);
  const nextDescription =
    typeof body.description === "string" ? body.description.trim() : existing.description;

  let googleResult = null;
  if (existing.googleEventId && hasGoogleTokens()) {
    googleResult = await updateGoogleCalendarEvent({
      googleEventId: existing.googleEventId,
      title: nextTitle,
      startAt: nextStartAt,
      endAt: nextEndAt,
      timeZone: calTz,
      description: nextDescription,
    });
  }

  const updated = mutateStore((s) => {
    const target = s.calendarEvents.find((ev) => ev.id === id);
    if (!target) return null;
    target.title = nextTitle;
    target.startAt = nextStartAt;
    target.endAt = nextEndAt;
    target.timeZone = calTz;
    target.description = nextDescription;
    if (googleResult?.data?.htmlLink) target.htmlLink = googleResult.data.htmlLink;

    if (googleResult) {
      s.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "calendar",
        action: `Update event "${nextTitle}"`,
        status: googleResult.status,
        detail: googleResult.detail,
        timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
      });
    }
    return target;
  });

  return NextResponse.json({ event: updated, googleResult });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Event id is required." }, { status: 400 });
  }

  const store = readStore();
  const existing = store.calendarEvents.find((ev) => ev.id === id);
  if (!existing) {
    return NextResponse.json({ error: "Calendar event not found." }, { status: 404 });
  }

  let googleResult = null;
  if (existing.googleEventId && hasGoogleTokens()) {
    googleResult = await deleteGoogleCalendarEvent(existing.googleEventId);
  }

  mutateStore((s) => {
    const idx = s.calendarEvents.findIndex((ev) => ev.id === id);
    if (idx !== -1) {
      s.calendarEvents.splice(idx, 1);
    }
    if (googleResult) {
      s.googleSyncLog.unshift({
        id: `gsync-${Date.now()}`,
        service: "calendar",
        action: `Cancel event "${existing.title}"`,
        status: googleResult.status,
        detail: googleResult.detail,
        timestamp: getEffectiveNow(s.simulatedNowIso).toISOString(),
      });
    }
  });

  return NextResponse.json({ ok: true, googleResult });
}
