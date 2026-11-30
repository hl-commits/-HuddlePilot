"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Circle,
  Clock,
  CalendarPlus,
  GitBranch,
  Plus,
  Trash2,
  MessageSquare,
} from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import type { TaskPriority } from "@/lib/types";

export default function TasksPage() {
  const { state, loading, refresh, announceReminders } = useHuddlePilot();
  const [filterEmployeeId, setFilterEmployeeId] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "completed">("all");
  const [showAdd, setShowAdd] = useState(false);

  const [newTitle, setNewTitle] = useState("");
  const [newAssignee, setNewAssignee] = useState("");
  const [newDeadline, setNewDeadline] = useState("");
  const [newPriority, setNewPriority] = useState<TaskPriority>("medium");
  const [newMinutes, setNewMinutes] = useState(60);
  const [outcomeNotes, setOutcomeNotes] = useState<Record<string, string>>({});
  const [calendarNote, setCalendarNote] = useState<string | null>(null);

  if (loading || !state) {
    return <div className="py-12 text-sm text-slate-500">Loading tasks...</div>;
  }

  const empMap = new Map(state.employees.map((e) => [e.id, e]));
  const taskTitleMap = new Map(state.allTasksSummary.map((t) => [t.id, t]));

  const visibleTasks = state.tasks.filter((t) => {
    if (state.isManager && filterEmployeeId !== "all" && t.assignedEmployeeId !== filterEmployeeId) {
      return false;
    }
    if (statusFilter === "pending" && t.status === "completed") return false;
    if (statusFilter === "completed" && t.status !== "completed") return false;
    return true;
  });

  const handleToggleStatus = async (taskId: string, currentlyDone: boolean) => {
    const res = await fetch("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: taskId,
        status: currentlyDone ? "pending" : "completed",
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.triggeredReminders) && data.triggeredReminders.length > 0) {
        await announceReminders(data.triggeredReminders);
      }
      await refresh();
    }
  };

  const handleDelete = async (taskId: string) => {
    await fetch(`/api/tasks?id=${encodeURIComponent(taskId)}`, { method: "DELETE" });
    await refresh();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: newTitle,
        assignedEmployeeId: newAssignee || state.activeEmployee.id,
        deadlineDate: newDeadline || state.effectiveDateStr,
        priority: newPriority,
        estimatedMinutes: newMinutes,
      }),
    });
    setNewTitle("");
    setShowAdd(false);
    await refresh();
  };

  const handleCompleteFollowUp = async (followUpId: string) => {
    await fetch("/api/follow-ups", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: followUpId,
        status: "completed",
        outcomeNote: outcomeNotes[followUpId] || "Completed and confirmed.",
      }),
    });
    await refresh();
  };

  const handleRevertFollowUp = async (followUpId: string) => {
    await fetch("/api/follow-ups", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: followUpId,
        status: "pending",
        outcomeNote: "",
      }),
    });
    await refresh();
  };

  const handleAddDeadlineToCalendar = async (task: {
    id: string;
    title: string;
    description: string;
    deadlineDate: string;
    deadlineTime: string;
    assignedEmployeeId: string;
  }) => {
    setCalendarNote(null);
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `Deadline: ${task.title}`,
        description: task.description || "Task deadline from HuddlePilot",
        date: task.deadlineDate,
        startTime: task.deadlineTime || "16:30",
        durationMinutes: 30,
        attendeeEmployeeIds: [task.assignedEmployeeId],
        relatedTaskId: task.id,
        idempotencyKey: `hp-task-${task.id}`,
        alsoPushToGoogle: true,
      }),
    });
    const data = await res.json();
    setCalendarNote(
      data.deduplicated
        ? data.detail
        : data.googleResult?.status === "success"
          ? `Added deadline "${task.title}" to Google Calendar.`
          : `Added deadline "${task.title}" to local Calendar.`
    );
    await refresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            {state.isManager ? "Team Task Assignments (Lead View)" : "My Tasks"}
          </h1>
          <p className="text-sm text-slate-500">
            {state.isManager
              ? "Viewing overall assignments across employees. Switch to an individual account to inspect their focused view."
              : `Tasks assigned to ${state.activeEmployee.name}. Completing a task triggers follow-up checks and next-action voice reminders.`}
          </p>
        </div>

        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-1.5 self-start rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-800"
        >
          <Plus className="h-4 w-4" /> New Task
        </button>
      </div>

      {calendarNote && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">
          {calendarNote}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">Add Confirmed Task</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <input
              type="text"
              placeholder="Task title..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              required
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            {state.isManager && (
              <select
                value={newAssignee || state.activeEmployee.id}
                onChange={(e) => setNewAssignee(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {state.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="date"
              value={newDeadline || state.effectiveDateStr}
              onChange={(e) => setNewDeadline(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="urgent">Urgent</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <span>Est. minutes:</span>
              <input
                type="number"
                min={15}
                max={480}
                step={15}
                value={newMinutes}
                onChange={(e) => setNewMinutes(Number(e.target.value || 60))}
                className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              Save Task
            </button>
          </div>
        </form>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
          {(["all", "pending", "completed"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`rounded-md px-3 py-1 text-xs font-medium capitalize ${
                statusFilter === s ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        {state.isManager && (
          <select
            value={filterEmployeeId}
            onChange={(e) => setFilterEmployeeId(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
          >
            <option value="all">All Employees</option>
            {state.employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Task List */}
      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
        {visibleTasks.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No tasks match the current filter.</div>
        ) : (
          visibleTasks.map((task) => {
            const done = task.status === "completed";
            const overdue = !done && task.deadlineDate < state.effectiveDateStr;
            const assignee = empMap.get(task.assignedEmployeeId);
            const deps = task.dependsOnTaskIds
              .map((id) => taskTitleMap.get(id))
              .filter(Boolean);

            return (
              <div
                key={task.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 hover:bg-slate-50"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <button
                    onClick={() => handleToggleStatus(task.id, done)}
                    className={`mt-0.5 ${
                      done ? "text-emerald-600" : "text-slate-400 hover:text-sky-700"
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-5 w-5" />
                    ) : (
                      <Circle className="h-5 w-5" />
                    )}
                  </button>
                  <div className="min-w-0 space-y-1">
                    <p
                      className={`text-sm font-medium ${
                        done ? "line-through text-slate-400" : "text-slate-900"
                      }`}
                    >
                      {task.title}
                    </p>
                    {task.description && (
                      <p className="text-xs text-slate-500">{task.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      {state.isManager && assignee && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                          {assignee.name}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" /> Due {task.deadlineDate} ({task.estimatedMinutes}m)
                      </span>
                      {overdue && (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-700">
                          Overdue
                        </span>
                      )}
                      <span className="capitalize rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-800">
                        {task.priority}
                      </span>
                      {task.sourceMeetingTitle && (
                        <span className="text-slate-400">From: {task.sourceMeetingTitle}</span>
                      )}
                    </div>
                    {deps.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-amber-800">
                        <GitBranch className="h-3 w-3" />
                        <span>
                          Depends on:{" "}
                          {deps
                            .map((d) => `${d!.title} (${d!.status})`)
                            .join(", ")}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  {!done && (
                    state.calendarEvents.some(
                      (ev) => ev.relatedTaskId === task.id || ev.idempotencyKey === `hp-task-${task.id}`
                    ) ? (
                      <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
                        On Calendar
                      </span>
                    ) : (
                      <button
                        onClick={() => handleAddDeadlineToCalendar(task)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-700"
                        title="Schedule deadline on Google Calendar"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" /> Add to Calendar
                      </button>
                    )
                  )}
                  <button
                    onClick={() => handleToggleStatus(task.id, done)}
                    className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-700"
                  >
                    {done ? "Reopen" : "Complete"}
                  </button>
                  <button
                    onClick={() => handleDelete(task.id)}
                    className="rounded-md p-1.5 text-slate-400 hover:text-red-600"
                    title="Delete task"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Follow-up Commitments Section */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-sky-700" />
          <h2 className="text-sm font-semibold text-slate-900">
            Meeting Follow-Up Commitments
          </h2>
        </div>
        <div className="divide-y divide-slate-100">
          {state.followUps.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">No follow-up commitments tracked.</p>
          ) : (
            state.followUps.map((fu) => (
              <div key={fu.id} className="p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium text-slate-900">{fu.description}</p>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                      fu.status === "completed"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {fu.status === "completed" ? "Follow-up Completed" : "Pending Follow-up"}
                  </span>
                </div>
                <p className="text-xs text-slate-500">With: {fu.withEmployeeName}</p>

                {fu.status === "pending" ? (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <input
                      type="text"
                      placeholder="Record discussion outcome (optional)..."
                      value={outcomeNotes[fu.id] || ""}
                      onChange={(e) =>
                        setOutcomeNotes((prev) => ({ ...prev, [fu.id]: e.target.value }))
                      }
                      className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      onClick={() => handleCompleteFollowUp(fu.id)}
                      className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Mark Follow-up Done
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {fu.outcomeNote ? (
                      <p className="flex-1 text-xs text-emerald-800 bg-emerald-50 rounded px-3 py-1.5">
                        Outcome: {fu.outcomeNote}
                      </p>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => handleRevertFollowUp(fu.id)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-700"
                    >
                      Reopen
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
