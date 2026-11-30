"use client";

import React, { useState } from "react";
import { Users, Plus, Edit2, Check } from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import type { Employee, EmployeeRole } from "@/lib/types";

export default function EmployeesPage() {
  const { state, loading, refresh, switchEmployee } = useHuddlePilot();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [role, setRole] = useState<EmployeeRole>("employee");
  const [speakerAliases, setSpeakerAliases] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<Employee>>({});
  const [error, setError] = useState<string | null>(null);

  if (loading || !state) {
    return <div className="py-12 text-sm text-slate-500">Loading employees...</div>;
  }

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, jobTitle, role, speakerAliases }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not add employee.");
      return;
    }
    setName("");
    setEmail("");
    setJobTitle("");
    setSpeakerAliases("");
    await refresh();
  };

  const handleSaveEdit = async (id: string) => {
    await fetch("/api/employees", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...editDraft }),
    });
    setEditingId(null);
    await refresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Employees & Speaker Mapping</h1>
        <p className="text-sm text-slate-500">
          Manage employee accounts, roles, speaker aliases, and inspect individual task loads.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Add Employee */}
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-3.5 self-start"
        >
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Plus className="h-4 w-4 text-sky-700" /> Add Employee
          </h2>
          {error && (
            <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
          )}
          <input
            type="text"
            required
            placeholder="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Work Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Job Title (e.g. QA Engineer)"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as EmployeeRole)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="employee">Employee (Own Tasks)</option>
            <option value="team_lead">Team Lead (Overall View)</option>
            <option value="manager">Manager (Overall View)</option>
          </select>
          <input
            type="text"
            placeholder="Speaker aliases (comma separated)"
            value={speakerAliases}
            onChange={(e) => setSpeakerAliases(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-sky-700 py-2 text-xs font-medium text-white hover:bg-sky-800"
          >
            Add Employee
          </button>
        </form>

        {/* Employee Directory */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5 flex items-center gap-2">
            <Users className="h-4 w-4 text-sky-700" />
            <h2 className="text-sm font-semibold text-slate-900">Team Directory</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {state.employees.map((emp) => {
              const empTasks = state.allTasksSummary.filter(
                (t) => t.assignedEmployeeId === emp.id
              );
              const openCount = empTasks.filter((t) => t.status !== "completed").length;
              const isEditing = editingId === emp.id;

              return (
                <div key={emp.id} className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                        {emp.avatarInitials}
                      </div>
                      <div>
                        {isEditing ? (
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="text"
                              value={editDraft.name ?? emp.name}
                              onChange={(e) =>
                                setEditDraft((p) => ({ ...p, name: e.target.value }))
                              }
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={editDraft.jobTitle ?? emp.jobTitle}
                              onChange={(e) =>
                                setEditDraft((p) => ({ ...p, jobTitle: e.target.value }))
                              }
                              className="rounded border border-slate-300 px-2 py-1 text-xs"
                            />
                          </div>
                        ) : (
                          <>
                            <p className="text-sm font-semibold text-slate-900">{emp.name}</p>
                            <p className="text-xs text-slate-500">
                              {emp.jobTitle} · {emp.email}
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {openCount} open / {empTasks.length} total tasks
                      </span>

                      {isEditing ? (
                        <button
                          onClick={() => handleSaveEdit(emp.id)}
                          className="inline-flex items-center gap-1 rounded bg-sky-700 px-2.5 py-1 text-xs font-medium text-white"
                        >
                          <Check className="h-3 w-3" /> Save
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setEditingId(emp.id);
                            setEditDraft({
                              name: emp.name,
                              jobTitle: emp.jobTitle,
                              role: emp.role,
                            });
                          }}
                          className="rounded border border-slate-200 p-1.5 text-slate-500 hover:text-slate-800"
                          title="Edit employee"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {state.activeEmployee.id !== emp.id && (
                        <button
                          onClick={() => switchEmployee(emp.id)}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Switch View
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Role: {emp.role.replace("_", " ")} · Speaker Aliases:{" "}
                    {emp.speakerAliases.join(", ") || "None"}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
