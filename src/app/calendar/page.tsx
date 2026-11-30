"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Calendar as CalendarIcon,
  Plus,
  RefreshCw,
  Sheet,
  CheckCircle2,
  Clock,
  Edit2,
  Trash2,
} from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import { formatTime12h, getMondayOfWeek, addDaysToDateStr, getZonedParts } from "@/lib/date";
import type { CalendarEvent } from "@/lib/types";

export default function CalendarPage() {
  return (
    <Suspense fallback={<div className="py-12 text-sm text-slate-500">Loading calendar...</div>}>
      <CalendarPageInner />
    </Suspense>
  );
}

function CalendarPageInner() {
  const searchParams = useSearchParams();
  const googleParam = searchParams.get("google");
  const { state, loading, refresh } = useHuddlePilot();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("Google Meet");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("15:00");
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [alsoPushToGoogle, setAlsoPushToGoogle] = useState(true);
  const [selectedParticipants, setSelectedParticipants] = useState<string[]>([]);

  const [viewFilter, setViewFilter] = useState<"all" | "today" | "week" | "date">("all");
  const [filterDate, setFilterDate] = useState("");

  const [availDate, setAvailDate] = useState("");
  const [availTime, setAvailTime] = useState("15:00");
  const [availResult, setAvailResult] = useState<string | null>(null);

  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editStartTime, setEditStartTime] = useState("15:00");
  const [editDurationMinutes, setEditDurationMinutes] = useState(45);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEffect(() => {
    if (!googleParam) return;
    if (googleParam === "connected" || googleParam === "connected_session") {
      setStatusNote("Google Calendar & Workspace connected successfully.");
    } else if (googleParam === "oauth_error" || googleParam === "missing_code") {
      setStatusNote("Google OAuth authorization could not complete. Check your redirect URI and credentials.");
    } else {
      setStatusNote(`Google OAuth notice: ${googleParam}`);
    }
  }, [googleParam]);

  useEffect(() => {
    if (state?.activeEmployee.id && selectedParticipants.length === 0) {
      setSelectedParticipants([state.activeEmployee.id]);
    }
  }, [state?.activeEmployee.id, selectedParticipants.length]);

  if (loading || !state) {
    return <div className="py-12 text-sm text-slate-500">Loading calendar...</div>;
  }

  const tz = state.settings.timezone || "Asia/Kolkata";

  const createMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusNote(null);
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        location,
        date: date || state.effectiveDateStr,
        startTime,
        durationMinutes,
        attendeeEmployeeIds:
          selectedParticipants.length > 0 ? selectedParticipants : [state.activeEmployee.id],
        alsoPushToGoogle,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusNote(data.error || "Could not schedule meeting.");
      return;
    }
    setTitle("");
    setDescription("");
    const overlap = data.overlapWarning ? ` ${data.overlapWarning}` : "";
    setStatusNote(
      (data.deduplicated
        ? data.detail
        : data.googleResult
          ? `Meeting saved. Google Calendar: ${data.googleResult.detail}`
          : "Meeting scheduled and planner updated.") + overlap
    );
    await refresh();
  };

  const handleCheckAvailability = async () => {
    setAvailResult(null);
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "check_availability",
        date: availDate || state.effectiveDateStr,
        startTime: availTime,
        durationMinutes: 60,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAvailResult(data.error || "Could not check availability.");
      return;
    }
    if (data.available) {
      setAvailResult(
        `Available: You are free on ${availDate || state.effectiveDateStr} at ${formatTime12h(
          availTime
        )} (${data.timeZone}).`
      );
    } else {
      const names = (data.conflicts ?? []).map((c: CalendarEvent) => c.title).join(", ");
      const slots = Array.isArray(data.suggestedSlots) && data.suggestedSlots.length > 0
        ? ` Suggested free slots: ${data.suggestedSlots.map((s: string) => formatTime12h(s)).join(", ")}.`
        : "";
      setAvailResult(`Busy: Conflicts with ${names || "existing event"}.${slots}`);
    }
  };

  const saveEditEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEvent) return;
    setStatusNote(null);
    const res = await fetch("/api/calendar", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editingEvent.id,
        title: editTitle,
        description: editDescription,
        date: editDate,
        startTime: editStartTime,
        durationMinutes: editDurationMinutes,
      }),
    });
    const data = await res.json();
    setEditingEvent(null);
    setStatusNote(
      data.googleResult
        ? `Updated event. Google Calendar: ${data.googleResult.detail}`
        : "Meeting updated and planner recomputed."
    );
    await refresh();
  };

  const confirmDeleteEvent = async (id: string) => {
    setStatusNote(null);
    const res = await fetch(`/api/calendar?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    setConfirmCancelId(null);
    setStatusNote(
      data.googleResult
        ? `Cancelled event. Google Calendar: ${data.googleResult.detail}`
        : "Meeting cancelled."
    );
    await refresh();
  };

  const syncGoogleCalendar = async () => {
    setStatusNote(null);
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_google" }),
    });
    const data = await res.json();
    setStatusNote(data.detail);
    await refresh();
  };

  const syncTasksToCalendar = async () => {
    setStatusNote(null);
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_tasks_to_calendar" }),
    });
    const data = await res.json();
    setStatusNote(data.detail);
    await refresh();
  };

  const syncSheets = async () => {
    setStatusNote(null);
    const res = await fetch("/api/google/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sync_sheets" }),
    });
    const data = await res.json();
    setStatusNote(data.detail);
    await refresh();
  };

  const toggleParticipant = (id: string) => {
    setSelectedParticipants((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Calendar & Google Workspace</h1>
          <p className="text-sm text-slate-500">
            Connect Google Calendar, check availability, manage events, and sync confirmed tasks & Sheets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              state.integrations.googleCalendarConnected
                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                : "bg-slate-100 text-slate-700 border border-slate-200"
            }`}
          >
            Google Calendar:{" "}
            {state.integrations.googleCalendarConnected
              ? state.integrations.googleAuthMode === "service_account"
                ? "Connected (Service Account)"
                : "Connected"
              : state.integrations.googleWorkspaceConfigured
                ? "Set GOOGLE_CALENDAR_ID"
                : "Not Configured (Local Mode)"}
          </span>
        </div>
      </div>

      {/* Google Workspace Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-slate-600">
          {state.integrations.googleCalendarConnected ? (
            <span>
              Application-owned Google Workspace Service Account is active
              {state.integrations.googleServiceAccountEmail
                ? ` (${state.integrations.googleServiceAccountEmail})`
                : ""}
              . No personal Google login required.
            </span>
          ) : state.integrations.googleWorkspaceConfigured ? (
            <span>
              Service Account is active ({state.integrations.googleServiceAccountEmail}), but{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">GOOGLE_CALENDAR_ID</code> is not set in{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">.env.local</code>.
            </span>
          ) : (
            <span>
              <strong>Local Mode:</strong> Configure{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">GOOGLE_SERVICE_ACCOUNT_EMAIL</code>,{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY</code>, and{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">GOOGLE_CALENDAR_ID</code> in{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5">.env.local</code> to enable shared Google Calendar sync.
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={syncGoogleCalendar}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Google Calendar
          </button>
          <button
            onClick={syncTasksToCalendar}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-sky-700" /> Sync Tasks to Calendar
          </button>
          <button
            onClick={syncSheets}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Sheet className="h-3.5 w-3.5" /> Update Google Sheet Tracker
          </button>
        </div>
      </div>

      {/* Quick Availability Checker */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Clock className="h-4 w-4 text-sky-700" />
          <span className="text-xs font-semibold text-slate-800">Check Availability:</span>
          <input
            type="date"
            value={availDate || state.effectiveDateStr}
            onChange={(e) => setAvailDate(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs"
          />
          <input
            type="time"
            value={availTime}
            onChange={(e) => setAvailTime(e.target.value)}
            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs"
          />
          <button
            type="button"
            onClick={handleCheckAvailability}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            Check Slot
          </button>
        </div>
        {availResult && <span className="text-xs font-medium text-sky-900">{availResult}</span>}
      </div>

      {statusNote && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-xs text-sky-900">
          {statusNote}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Schedule Meeting Form */}
        <form
          onSubmit={createMeeting}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 self-start"
        >
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Plus className="h-4 w-4 text-sky-700" /> Schedule Meeting
          </h2>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
            <input
              type="text"
              required
              placeholder="e.g. Project Review Meeting"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Description (Optional)
            </label>
            <input
              type="text"
              placeholder="Agenda or notes..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Date</label>
              <input
                type="date"
                value={date || state.effectiveDateStr}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Start Time</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Duration (minutes)
            </label>
            <input
              type="number"
              min={15}
              max={240}
              step={15}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value || 45))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Location / Meeting Link
            </label>
            <input
              type="text"
              placeholder="Google Meet or Room B"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Participants</label>
            <div className="flex flex-wrap gap-1.5">
              {state.employees.map((emp) => {
                const active = selectedParticipants.includes(emp.id);
                return (
                  <button
                    type="button"
                    key={emp.id}
                    onClick={() => toggleParticipant(emp.id)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                      active
                        ? "border-sky-700 bg-sky-50 text-sky-800"
                        : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {emp.name.split(" ")[0]}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={alsoPushToGoogle}
              onChange={(e) => setAlsoPushToGoogle(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-sky-700"
            />
            Sync to Google Calendar (if connected)
          </label>
          <button
            type="submit"
            className="w-full rounded-lg bg-sky-700 py-2 text-xs font-medium text-white hover:bg-sky-800"
          >
            Add to Calendar & Recompute Planner
          </button>
        </form>

        {/* Upcoming Events List */}
        <div className="lg:col-span-2 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarIcon className="h-4 w-4 text-sky-700" />
                <h2 className="text-sm font-semibold text-slate-900">Scheduled Meetings</h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "All Upcoming" },
                    { id: "today", label: "Today" },
                    { id: "week", label: "This Week" },
                    { id: "date", label: "By Date" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setViewFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                      viewFilter === tab.id
                        ? "bg-slate-900 text-white"
                        : "bg-white border border-slate-200 text-slate-600"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
                {viewFilter === "date" && (
                  <input
                    type="date"
                    value={filterDate || state.effectiveDateStr}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="rounded-md border border-slate-300 px-2 py-0.5 text-[11px]"
                  />
                )}
              </div>
            </div>
            <div className="divide-y divide-slate-100">
              {(() => {
                const weekMon = getMondayOfWeek(state.effectiveDateStr);
                const weekSun = addDaysToDateStr(weekMon, 6);
                const filtered = state.calendarEvents.filter((ev) => {
                  const evDate = getZonedParts(new Date(ev.startAt), tz).dateStr;
                  if (viewFilter === "today") return evDate === state.effectiveDateStr;
                  if (viewFilter === "week") return evDate >= weekMon && evDate <= weekSun;
                  if (viewFilter === "date") return evDate === (filterDate || state.effectiveDateStr);
                  return true;
                });
                if (filtered.length === 0) {
                  return (
                    <p className="p-5 text-xs text-slate-500">
                      No events match the selected view filter.
                    </p>
                  );
                }
                return filtered.map((ev) => {
                  const s = getZonedParts(new Date(ev.startAt), tz);
                  const e = getZonedParts(new Date(ev.endAt), tz);
                  return (
                    <div
                      key={ev.id}
                      className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900">{ev.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {s.dateStr} · {formatTime12h(s.timeStr)} – {formatTime12h(e.timeStr)} ·{" "}
                          {ev.attendeeNames.join(", ")}
                        </p>
                        {ev.description && (
                          <p className="text-xs text-slate-400 mt-0.5 truncate">{ev.description}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                          {ev.source === "google_calendar" ? "Google Calendar" : "Local"}
                        </span>
                        <button
                          onClick={() => {
                            const dur = Math.max(
                              15,
                              Math.round(
                                (new Date(ev.endAt).getTime() - new Date(ev.startAt).getTime()) /
                                  60000
                              )
                            );
                            setEditingEvent(ev);
                            setEditTitle(ev.title);
                            setEditDescription(ev.description || "");
                            setEditDate(s.dateStr);
                            setEditStartTime(s.timeStr);
                            setEditDurationMinutes(dur);
                          }}
                          className="rounded border border-slate-200 p-1.5 text-slate-500 hover:text-slate-800"
                          title="Reschedule / Edit event"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        {confirmCancelId === ev.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => confirmDeleteEvent(ev.id)}
                              className="rounded bg-red-600 px-2 py-1 text-[11px] font-medium text-white"
                            >
                              Confirm Cancel
                            </button>
                            <button
                              onClick={() => setConfirmCancelId(null)}
                              className="rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-600"
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmCancelId(ev.id)}
                            className="rounded border border-slate-200 p-1.5 text-slate-500 hover:text-red-600"
                            title="Cancel event"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

        </div>
      </div>

      {/* Edit / Reschedule Modal */}
      {editingEvent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={saveEditEvent}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 space-y-3 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-slate-900">Reschedule / Update Meeting</h3>
            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Description..."
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="date"
                required
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              />
              <input
                type="time"
                required
                value={editStartTime}
                onChange={(e) => setEditStartTime(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              />
              <input
                type="number"
                min={15}
                max={240}
                step={15}
                value={editDurationMinutes}
                onChange={(e) => setEditDurationMinutes(Number(e.target.value || 45))}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
                title="Duration in minutes"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-700 px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Save Update
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
