"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileText,
  SlidersHorizontal,
  Volume2,
  Bell,
} from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import { formatTime12h } from "@/lib/date";
import type { PlannedBlock } from "@/lib/types";

export default function PlannerPage() {
  const { state, loading, refresh, speak, announceReminders, setDemoClock } =
    useHuddlePilot();
  const [viewMode, setViewMode] = useState<"daily" | "weekly">("daily");
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [adjustingBlock, setAdjustingBlock] = useState<PlannedBlock | null>(null);
  const [adjustDate, setAdjustDate] = useState("");
  const [adjustStartTime, setAdjustStartTime] = useState("09:00");
  const [docExportResult, setDocExportResult] = useState<string | null>(null);

  useEffect(() => {
    if (state?.dailyPlan?.date) {
      setSelectedDate(state.dailyPlan.date);
    }
  }, [state?.dailyPlan?.date, state?.activeEmployee?.id]);

  if (loading || !state) {
    return <div className="py-12 text-sm text-slate-500">Building personalized planner...</div>;
  }

  const activeDate = selectedDate || state.dailyPlan.date;
  const activeDayPlan =
    state.weeklyPlan.days.find((d) => d.date === activeDate) ?? state.dailyPlan;

  const completeTask = async (taskId: string) => {
    const res = await fetch("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: taskId, status: "completed" }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.triggeredReminders) && data.triggeredReminders.length > 0) {
        await announceReminders(data.triggeredReminders);
      }
      await refresh({ date: activeDate });
    }
  };

  const saveAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingBlock?.taskId) return;
    await fetch("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: adjustingBlock.taskId,
        manualOverride: true,
        scheduledDate: adjustDate,
        scheduledStartTime: adjustStartTime,
      }),
    });
    setAdjustingBlock(null);
    await refresh({ date: activeDate });
  };

  const clearAdjustment = async (taskId: string) => {
    await fetch("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: taskId,
        manualOverride: false,
        scheduledDate: null,
        scheduledStartTime: null,
      }),
    });
    await refresh({ date: activeDate });
  };

  const exportWeeklyDoc = async () => {
    setDocExportResult(null);
    const res = await fetch("/api/google/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "export_weekly_doc" }),
    });
    const data = await res.json();
    setDocExportResult(data.detail || "Completed.");
    await refresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {state.activeEmployee.name}&apos;s Intelligent Planner
          </h1>
          <p className="text-sm text-slate-500">
            Automatically scheduled around working hours ({formatTime12h(state.settings.workdayStart)} –{" "}
            {formatTime12h(state.settings.workdayEnd)}), calendar meetings, deadlines, and dependencies.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 self-start">
          <button
            onClick={() => setViewMode("daily")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              viewMode === "daily" ? "bg-slate-900 text-white" : "text-slate-600"
            }`}
          >
            Daily Planner
          </button>
          <button
            onClick={() => setViewMode("weekly")}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium ${
              viewMode === "weekly" ? "bg-slate-900 text-white" : "text-slate-600"
            }`}
          >
            Weekly Planner (Mon–Fri)
          </button>
        </div>
      </div>

      {/* Insufficient Time / Overload Warning */}
      {state.weeklyPlan.insufficientTimeWarning && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-semibold">Available Working Time Warning</p>
            <p className="mt-0.5 leading-relaxed">{state.weeklyPlan.insufficientTimeWarning}</p>
          </div>
        </div>
      )}

      {/* Daily View */}
      {viewMode === "daily" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {state.weeklyPlan.days.map((d) => (
              <button
                key={d.date}
                onClick={() => setSelectedDate(d.date)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  activeDayPlan.date === d.date
                    ? "border-sky-700 bg-sky-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span>{d.dayLabel.slice(0, 3)}</span>{" "}
                <span className="opacity-75">{d.date.slice(5)}</span>
                {d.isOverloaded && (
                  <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-red-400" />
                )}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-900 px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-sky-400" />
                <span className="text-sm font-semibold">
                  {state.activeEmployee.name.split(" ")[0].toUpperCase()} –{" "}
                  {activeDayPlan.dayLabel.toUpperCase()} ({activeDayPlan.date})
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs text-slate-300">
                <span>
                  Scheduled: {Math.round((activeDayPlan.totalScheduledTaskMinutes / 60) * 10) / 10}h
                </span>
                <span>
                  Meetings: {Math.round((activeDayPlan.totalMeetingMinutes / 60) * 10) / 10}h
                </span>
                {activeDayPlan.isOverloaded && (
                  <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-red-200 font-medium">
                    Overloaded Day
                  </span>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {activeDayPlan.blocks.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">
                  No tasks or meetings scheduled on {activeDayPlan.dayLabel}.
                </p>
              ) : (
                activeDayPlan.blocks.map((blk) => (
                  <div
                    key={blk.id}
                    className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 ${
                      blk.kind === "meeting"
                        ? "bg-slate-50"
                        : blk.kind === "reminder"
                          ? "bg-sky-50/40"
                          : blk.status === "completed"
                            ? "bg-emerald-50/30"
                            : "bg-white"
                    }`}
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-36 shrink-0 font-mono text-xs font-medium text-slate-600 pt-0.5">
                        {formatTime12h(blk.startTime)} – {formatTime12h(blk.endTime)}
                      </div>
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {blk.kind === "reminder" && <Bell className="h-3.5 w-3.5 text-sky-700" />}
                          <p
                            className={`text-sm font-medium ${
                              blk.status === "completed"
                                ? "line-through text-slate-400"
                                : "text-slate-900"
                            }`}
                          >
                            {blk.title}
                          </p>
                          {blk.kind === "meeting" && (
                            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                              Meeting
                            </span>
                          )}
                          {blk.isOverdue && blk.status !== "completed" && (
                            <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                              Overdue
                            </span>
                          )}
                          {blk.blockedByDependency && (
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              Sequenced after dependency
                            </span>
                          )}
                          {blk.manualOverride && (
                            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                              Manual Slot
                            </span>
                          )}
                        </div>
                        {blk.subtitle && (
                          <p className="text-xs text-slate-500">{blk.subtitle}</p>
                        )}
                      </div>
                    </div>

                    {blk.kind === "task" && blk.taskId && (
                      <div className="flex items-center gap-2 self-end sm:self-center">
                        {blk.status !== "completed" && (
                          <>
                            <button
                              onClick={() => {
                                setAdjustingBlock(blk);
                                setAdjustDate(blk.date);
                                setAdjustStartTime(blk.startTime);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                            >
                              <SlidersHorizontal className="h-3 w-3" /> Adjust
                            </button>
                            {blk.manualOverride && (
                              <button
                                onClick={() => clearAdjustment(blk.taskId!)}
                                className="text-xs text-slate-500 hover:text-slate-800"
                              >
                                Auto
                              </button>
                            )}
                            <button
                              onClick={() => completeTask(blk.taskId!)}
                              className="inline-flex items-center gap-1 rounded bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-800"
                            >
                              <CheckCircle2 className="h-3 w-3" /> Done
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Weekly Monday-Friday View */}
      {viewMode === "weekly" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          {state.weeklyPlan.days.map((day) => (
            <div
              key={day.date}
              className={`rounded-xl border bg-white flex flex-col ${
                day.isOverloaded ? "border-red-300" : "border-slate-200"
              }`}
            >
              <div
                className={`border-b px-3.5 py-3 ${
                  day.date === state.effectiveDateStr
                    ? "bg-slate-900 text-white"
                    : "bg-slate-50 text-slate-900"
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">{day.dayLabel}</p>
                  {day.isOverloaded && (
                    <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                      Overloaded
                    </span>
                  )}
                </div>
                <p
                  className={`text-[11px] ${
                    day.date === state.effectiveDateStr ? "text-slate-300" : "text-slate-500"
                  }`}
                >
                  {day.date} · {Math.round((day.totalScheduledTaskMinutes / 60) * 10) / 10}h work
                </p>
              </div>

              <div className="p-3 space-y-2 flex-1">
                {day.blocks.map((b) => (
                  <div
                    key={b.id}
                    className={`rounded-lg border p-2.5 text-xs ${
                      b.kind === "meeting"
                        ? "border-slate-200 bg-slate-50"
                        : b.kind === "reminder"
                          ? "border-sky-100 bg-sky-50/50"
                          : b.status === "completed"
                            ? "border-emerald-200 bg-emerald-50/40"
                            : b.isOverdue
                              ? "border-red-200 bg-red-50/40"
                              : "border-slate-200 bg-white"
                    }`}
                  >
                    <p className="font-mono text-[10px] text-slate-500">
                      {formatTime12h(b.startTime)}
                    </p>
                    <p
                      className={`font-medium mt-0.5 ${
                        b.status === "completed" ? "line-through text-slate-400" : "text-slate-900"
                      }`}
                    >
                      {b.title}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Manual Schedule Adjustment Modal */}
      {adjustingBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={saveAdjustment}
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Adjust Scheduled Slot
            </h3>
            <p className="text-xs text-slate-600">{adjustingBlock.title}</p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Day</label>
                <select
                  value={adjustDate}
                  onChange={(e) => setAdjustDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {state.weeklyPlan.days.map((d) => (
                    <option key={d.date} value={d.date}>
                      {d.dayLabel} ({d.date})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Start Time</label>
                <input
                  type="time"
                  value={adjustStartTime}
                  onChange={(e) => setAdjustStartTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustingBlock(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-sky-700 px-3.5 py-1.5 text-xs font-medium text-white"
              >
                Save Slot
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Friday Weekly Progress Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Weekly Progress Summary (Friday Closing Review)
            </h2>
            <p className="text-xs text-slate-500">
              Incomplete tasks remain pending and are carried forward—never auto-completed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setDemoClock("friday_0915")}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Simulate Friday 9:15 AM
            </button>
            <button
              onClick={() => speak(state.weeklySummary.summaryText)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Volume2 className="h-3.5 w-3.5" /> Speak Weekly Summary
            </button>
            <button
              onClick={exportWeeklyDoc}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-700 px-3 py-1.5 text-xs font-medium text-sky-800 hover:bg-sky-50"
            >
              <FileText className="h-3.5 w-3.5" /> Export to Google Docs
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">Completed</p>
            <p className="text-lg font-semibold text-emerald-700">
              {state.weeklySummary.tasksCompleted} / {state.weeklySummary.tasksTotal}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">Pending</p>
            <p className="text-lg font-semibold text-sky-700">
              {state.weeklySummary.tasksPending.length}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">Overdue</p>
            <p className="text-lg font-semibold text-red-700">
              {state.weeklySummary.tasksOverdue.length}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">Follow-ups Done</p>
            <p className="text-lg font-semibold text-slate-900">
              {state.weeklySummary.followUpsCompleted}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] text-slate-500">Carried Forward</p>
            <p className="text-lg font-semibold text-amber-700">
              {state.weeklySummary.carriedForwardTasks.length}
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-600 rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5">
          {state.weeklySummary.summaryText}
        </p>

        {docExportResult && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
            {docExportResult}
          </div>
        )}
      </section>
    </div>
  );
}
