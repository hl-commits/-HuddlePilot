import { NextResponse } from "next/server";
import { DEFAULT_TIMEZONE, getEffectiveNow, getZonedParts } from "@/lib/date";
import { buildTaskCompletionReminders } from "@/lib/reminders";
import { mutateStore, readStore } from "@/lib/store";
import type { Task, TaskPriority, TaskStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = readStore();
  const active = store.employees.find((e) => e.id === store.activeEmployeeId);
  const isManager = active?.role === "team_lead" || active?.role === "manager";
  const tasks = isManager
    ? store.tasks
    : store.tasks.filter((t) => t.assignedEmployeeId === store.activeEmployeeId);
  return NextResponse.json({ tasks });
}

export async function POST(request: Request) {
  const body = await request.json();
  const title = String(body.title || "").trim();
  if (!title) {
    return NextResponse.json({ error: "Task title is required." }, { status: 400 });
  }

  const created = mutateStore((store) => {
    const now = getEffectiveNow(store.simulatedNowIso);
    const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
    const tz = (activeEmp && store.settings[activeEmp.id]?.timezone) || DEFAULT_TIMEZONE;
    const today = getZonedParts(now, tz).dateStr;

    const priority: TaskPriority = ["urgent", "high", "medium", "low"].includes(body.priority)
      ? body.priority
      : "medium";

    const task: Task = {
      id: `task-${Date.now()}`,
      title,
      description: String(body.description || "").trim(),
      assignedEmployeeId: String(body.assignedEmployeeId || store.activeEmployeeId),
      createdByEmployeeId: store.activeEmployeeId,
      sourceMeetingId: body.sourceMeetingId ? String(body.sourceMeetingId) : null,
      sourceMeetingTitle: body.sourceMeetingTitle ? String(body.sourceMeetingTitle) : null,
      deadlineDate:
        typeof body.deadlineDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.deadlineDate)
          ? body.deadlineDate
          : today,
      deadlineTime:
        typeof body.deadlineTime === "string" && /^\d{2}:\d{2}$/.test(body.deadlineTime)
          ? body.deadlineTime
          : "17:00",
      priority,
      estimatedMinutes: Math.max(15, Math.min(480, Number(body.estimatedMinutes || 60))),
      status: "pending",
      dependsOnTaskIds: Array.isArray(body.dependsOnTaskIds)
        ? body.dependsOnTaskIds.map(String)
        : [],
      createdAt: now.toISOString(),
    };
    store.tasks.push(task);
    return task;
  });

  return NextResponse.json({ task: created }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const id = String(body.id || "");
  if (!id) {
    return NextResponse.json({ error: "Task id is required." }, { status: 400 });
  }

  const result = mutateStore((store) => {
    const task = store.tasks.find((t) => t.id === id);
    if (!task) return null;

    const prevStatus = task.status;
    if (typeof body.title === "string" && body.title.trim()) {
      task.title = body.title.trim();
    }
    if (typeof body.description === "string") {
      task.description = body.description.trim();
    }
    if (typeof body.deadlineDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.deadlineDate)) {
      task.deadlineDate = body.deadlineDate;
    }
    if (typeof body.deadlineTime === "string" && /^\d{2}:\d{2}$/.test(body.deadlineTime)) {
      task.deadlineTime = body.deadlineTime;
    }
    if (["urgent", "high", "medium", "low"].includes(body.priority)) {
      task.priority = body.priority;
    }
    if (typeof body.estimatedMinutes === "number") {
      task.estimatedMinutes = Math.max(15, Math.min(480, body.estimatedMinutes));
    }
    if (typeof body.assignedEmployeeId === "string" && body.assignedEmployeeId) {
      task.assignedEmployeeId = body.assignedEmployeeId;
    }
    if (Array.isArray(body.dependsOnTaskIds)) {
      task.dependsOnTaskIds = body.dependsOnTaskIds.map(String);
    }

    // Manual planner adjustment
    if (typeof body.manualOverride === "boolean") {
      task.manualOverride = body.manualOverride;
      task.scheduledDate = body.scheduledDate ?? null;
      task.scheduledStartTime = body.scheduledStartTime ?? null;
    }

    const validStatuses: TaskStatus[] = ["pending", "in_progress", "completed"];
    let triggeredReminders: ReturnType<typeof buildTaskCompletionReminders> = [];

    if (validStatuses.includes(body.status)) {
      task.status = body.status;
      if (body.status === "completed" && prevStatus !== "completed") {
        task.completedAt = getEffectiveNow(store.simulatedNowIso).toISOString();
        triggeredReminders = buildTaskCompletionReminders(store, task);
      } else if (body.status !== "completed") {
        task.completedAt = null;
      }
    }

    return { task, triggeredReminders };
  });

  if (!result) {
    return NextResponse.json({ error: "Task not found." }, { status: 404 });
  }
  return NextResponse.json(result);
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Task id is required." }, { status: 400 });
  }

  const deleted = mutateStore((store) => {
    const idx = store.tasks.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    store.tasks.splice(idx, 1);
    return true;
  });

  if (!deleted) {
    return NextResponse.json({ error: "Task not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
