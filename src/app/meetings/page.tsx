"use client";

import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  FileText,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
} from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import type { ExtractedTaskDraft, Meeting, TaskPriority, TranscriptSegment } from "@/lib/types";

export default function MeetingsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-sm text-slate-500">Loading meetings...</div>}>
      <MeetingsPageInner />
    </Suspense>
  );
}

function MeetingsPageInner() {
  const searchParams = useSearchParams();
  const requestedId = searchParams.get("id");
  const { state, loading, refresh } = useHuddlePilot();

  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [speakerMappings, setSpeakerMappings] = useState<Record<string, string>>({});
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [taskDrafts, setTaskDrafts] = useState<ExtractedTaskDraft[]>([]);
  const [createSuggestedMeetings, setCreateSuggestedMeetings] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualLanguage, setManualLanguage] = useState("auto");
  const [manualConsent, setManualConsent] = useState(false);
  const [manualText, setManualText] = useState("");

  const meetings = useMemo(() => state?.meetings ?? [], [state?.meetings]);
  const activeMeeting: Meeting | undefined =
    meetings.find((m) => m.id === (selectedMeetingId || requestedId)) ?? meetings[0];
  const lastSyncedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (requestedId) setSelectedMeetingId(requestedId);
  }, [requestedId]);

  useEffect(() => {
    if (!activeMeeting) {
      lastSyncedKeyRef.current = null;
      setSpeakerMappings({});
      setSegments([]);
      setTaskDrafts([]);
      return;
    }
    const syncKey = `${activeMeeting.id}::${activeMeeting.analysis?.analyzedAt ?? "none"}`;
    if (lastSyncedKeyRef.current === syncKey) return;
    lastSyncedKeyRef.current = syncKey;
    setSpeakerMappings(activeMeeting.speakerMappings || {});
    setSegments(activeMeeting.transcriptSegments || []);
    setTaskDrafts(activeMeeting.analysis?.taskDrafts || []);
  }, [activeMeeting]);

  if (loading || !state) {
    return <div className="py-12 text-sm text-slate-500">Loading meetings...</div>;
  }

  const handleReanalyze = async () => {
    if (!activeMeeting) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/meetings/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId: activeMeeting.id,
          speakerMappings,
          segments,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Analysis failed." });
      } else {
        setTaskDrafts(data.analysis.taskDrafts || []);
        setFeedback({ type: "success", text: "Refreshed AI task extraction." });
        await refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Network error while re-analyzing transcript." });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateManualTranscript = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!manualConsent) {
      setFeedback({
        type: "error",
        text: "Participant consent must be confirmed before processing a transcript.",
      });
      return;
    }
    const lines = manualText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setFeedback({ type: "error", text: "Enter at least one transcript line." });
      return;
    }

    setBusy(true);
    try {
      const parsedSegments = lines.map((line, idx) => {
        const match = line.match(/^(Speaker\s*\d+|[A-Za-z]+)\s*:\s*(.+)$/i);
        return {
          speakerLabel: match ? match[1].trim() : "Speaker 0",
          text: match ? match[2].trim() : line,
          startSec: idx * 8,
          endSec: (idx + 1) * 8,
          language: manualLanguage === "auto" ? "en-IN" : manualLanguage,
        };
      });

      const res = await fetch("/api/meetings/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: manualTitle.trim() || "Manual Workplace Transcript",
          consentObtained: true,
          languageMode: manualLanguage,
          provider: "manual",
          segments: parsedSegments,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Could not save transcript." });
        return;
      }

      // Auto-map speaker labels that match employee names/aliases
      const autoMap: Record<string, string> = {};
      for (const seg of data.meeting.transcriptSegments as TranscriptSegment[]) {
        const matchedEmp = state.employees.find(
          (emp) =>
            emp.name.toLowerCase().startsWith(seg.speakerLabel.toLowerCase()) ||
            emp.speakerAliases.some((a) => a.toLowerCase() === seg.speakerLabel.toLowerCase())
        );
        if (matchedEmp) {
          autoMap[seg.speakerLabel] = matchedEmp.id;
        }
      }

      await fetch("/api/meetings/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId: data.meeting.id,
          speakerMappings: autoMap,
        }),
      });

      setSelectedMeetingId(data.meeting.id);
      setShowManualForm(false);
      setManualTitle("");
      setManualText("");
      setFeedback({
        type: "success",
        text: "Manual transcript analyzed. Review and confirm tasks below.",
      });
      await refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error while saving manual transcript." });
    } finally {
      setBusy(false);
    }
  };

  const updateDraft = (draftId: string, patch: Partial<ExtractedTaskDraft>) => {
    setTaskDrafts((prev) =>
      prev.map((d) => {
        if (d.draftId !== draftId) return d;
        const next = { ...d, ...patch };
        if (patch.assignedEmployeeId !== undefined) {
          const emp = state.employees.find((e) => e.id === patch.assignedEmployeeId);
          next.assignedEmployeeName = emp?.name ?? "Unassigned";
        }
        // Automatically mark ready for confirmation when user resolves missing owner/deadline
        if (
          patch.confirmed === undefined &&
          (patch.assignedEmployeeId !== undefined || patch.deadlineDate !== undefined)
        ) {
          const isReady = Boolean(
            next.title?.trim() && next.assignedEmployeeId && next.deadlineDate
          );
          if (isReady) {
            next.confirmed = true;
            next.needsConfirmation = false;
            next.uncertaintyReason = undefined;
          }
        }
        return next;
      })
    );
  };

  const handleConfirmTasks = async () => {
    if (!activeMeeting) return;
    const selectedDrafts = taskDrafts.filter((d) => d.confirmed);
    if (selectedDrafts.length === 0) {
      setFeedback({
        type: "error",
        text: "Please select at least one task draft (Include in Confirmation) before confirming.",
      });
      return;
    }

    for (const d of selectedDrafts) {
      if (!d.title?.trim()) {
        setFeedback({ type: "error", text: "Each selected task must have a task title." });
        return;
      }
      if (!d.assignedEmployeeId) {
        setFeedback({
          type: "error",
          text: `Please select an Assigned Employee for "${d.title}" before confirming.`,
        });
        return;
      }
      if (!d.deadlineDate) {
        setFeedback({
          type: "error",
          text: `Please select a Deadline for "${d.title}" before confirming.`,
        });
        return;
      }
    }

    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/meetings/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId: activeMeeting.id,
          taskDrafts,
          followUps: activeMeeting.analysis?.followUps ?? [],
          meetingsToSchedule: activeMeeting.analysis?.meetingsToSchedule ?? [],
          createSuggestedMeetings,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to confirm tasks." });
      } else {
        const createdCount = data.createdTasks?.length ?? 0;
        const followUpCount = data.createdFollowUps?.length ?? 0;
        const skippedCount = data.skippedDuplicates ?? 0;
        if (createdCount === 0 && skippedCount > 0) {
          setFeedback({
            type: "info",
            text: "All selected tasks were already saved to My Tasks and My Planner (duplicates skipped).",
          });
        } else {
          setFeedback({
            type: "success",
            text: `Confirmed and saved ${createdCount} task(s)${
              followUpCount > 0 ? ` and ${followUpCount} follow-up(s)` : ""
            } to My Tasks and My Planner.${
              skippedCount > 0 ? ` (${skippedCount} duplicate skipped.)` : ""
            }`,
          });
        }
        await refresh();
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Failed to save confirmed tasks. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMeeting = async (meetingId: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/meetings?id=${encodeURIComponent(meetingId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: "error", text: data.error || "Failed to delete meeting." });
        return;
      }
      setConfirmDeleteId(null);
      if (selectedMeetingId === meetingId || activeMeeting?.id === meetingId) {
        setSelectedMeetingId(null);
        lastSyncedKeyRef.current = null;
      }
      setFeedback({
        type: "success",
        text: "Meeting and unconfirmed suggestions deleted. Already confirmed tasks in My Tasks and My Planner were preserved.",
      });
      await refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error while deleting meeting." });
    } finally {
      setBusy(false);
    }
  };

  const addBlankDraft = () => {
    setTaskDrafts((prev) => [
      ...prev,
      {
        draftId: `draft-manual-${Date.now()}`,
        title: "",
        description: "",
        assignedEmployeeId: state.activeEmployee.id,
        assignedEmployeeName: state.activeEmployee.name,
        deadlineDate: state.effectiveDateStr,
        deadlineTime: "17:00",
        priority: "medium",
        estimatedMinutes: 60,
        dependsOnDraftIds: [],
        dependsOnTaskTitles: [],
        needsConfirmation: false,
        confirmed: true,
      },
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Meetings & Task Review</h1>
          <p className="text-sm text-slate-500">
            Map speakers to employees, inspect multilingual transcripts, and confirm tasks before adding them to planners.
          </p>
        </div>
        <button
          onClick={() => setShowManualForm(!showManualForm)}
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Plus className="h-3.5 w-3.5" /> Paste / Manual Transcript
        </button>
      </div>

      {showManualForm && (
        <form
          onSubmit={handleCreateManualTranscript}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Analyze Custom / Multilingual Transcript
            </h2>
            <span className="text-[11px] text-slate-500">
              Format lines as &quot;Speaker: text&quot; (e.g. &quot;Speaker 0: Complete the API tests by Thursday.&quot;)
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              placeholder="Meeting Title"
              value={manualTitle}
              onChange={(e) => setManualTitle(e.target.value)}
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={manualLanguage}
              onChange={(e) => setManualLanguage(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="auto">Auto / Mixed Multilingual</option>
              <option value="en-IN">English (en-IN)</option>
              <option value="kn-IN">Kannada / Kanglish (kn-IN)</option>
              <option value="hi-IN">Hindi / Hinglish (hi-IN)</option>
              <option value="ta-IN">Tamil (ta-IN)</option>
              <option value="te-IN">Telugu (te-IN)</option>
            </select>
          </div>
          <textarea
            rows={4}
            required
            placeholder={"Speaker 0: Prepare the UI designs by Tuesday.\nSpeaker 1: Okay, I will share them by Tuesday."}
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={manualConsent}
                onChange={(e) => setManualConsent(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-sky-700"
              />
              Participant consent obtained for processing this transcript
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowManualForm(false)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-sky-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-50"
              >
                Save & Analyze
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-4">
        {/* Meeting List */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden lg:col-span-1 self-start">
          <div className="border-b border-slate-200 px-4 py-3 bg-slate-50">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Recorded Meetings
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {meetings.length === 0 ? (
              <p className="px-4 py-6 text-xs text-slate-500">No recorded meetings.</p>
            ) : (
              meetings.map((m) => (
                <div
                  key={m.id}
                  className={`transition-colors ${
                    activeMeeting?.id === m.id ? "bg-sky-50" : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-start gap-2 px-4 py-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMeetingId(m.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="text-sm font-medium text-slate-900 truncate">{m.title}</p>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                        <span>{m.languageMode}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 font-medium ${
                            m.status === "confirmed"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {m.status === "confirmed" ? "Confirmed" : "Needs Review"}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDeleteId(confirmDeleteId === m.id ? null : m.id);
                      }}
                      disabled={busy}
                      title="Delete meeting"
                      aria-label={`Delete ${m.title}`}
                      className="mt-0.5 shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {confirmDeleteId === m.id && (
                    <div className="border-t border-rose-100 bg-rose-50/70 px-4 py-2.5 text-[11px] text-rose-900 space-y-2">
                      <p>
                        Delete this meeting, transcript, and unconfirmed suggestions? Already
                        confirmed tasks in My Tasks and My Planner will be kept.
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDeleteMeeting(m.id)}
                          disabled={busy}
                          className="rounded bg-rose-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={busy}
                          className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Active Meeting Workspace */}
        {activeMeeting ? (
          <div className="lg:col-span-3 space-y-6">
            {/* Speaker Mapping & Transcript */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {activeMeeting.title}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Source: {activeMeeting.sourceMode.replace("_", " ")}
                    {activeMeeting.meetingPlatform
                      ? ` (${activeMeeting.meetingPlatform.replace("_", " ")})`
                      : ""}{" "}
                    · Transcript: {activeMeeting.transcriptProvider} · Language:{" "}
                    {activeMeeting.languageMode}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleReanalyze}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {busy ? "Analyzing…" : "Re-analyze"}
                  </button>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                    {activeMeeting.consentObtained ? "Consent Verified" : "No Consent"}
                  </span>
                </div>
              </div>

              {/* Transcript Segments */}
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {segments.map((seg) => {
                  const mappedEmp = state.employees.find(
                    (e) => e.id === speakerMappings[seg.speakerLabel]
                  );
                  return (
                    <div
                      key={seg.id}
                      className="flex items-start gap-3 rounded-lg border border-slate-100 bg-slate-50/60 px-3.5 py-2.5 text-xs"
                    >
                      <span className="w-28 shrink-0 font-semibold text-slate-900">
                        {mappedEmp ? mappedEmp.name.split(" ")[0] : seg.speakerLabel}
                      </span>
                      <p className="text-slate-700 leading-relaxed">{seg.text}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* AI Intelligence Summary */}
            {activeMeeting.analysis && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-sky-700" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      AI Meeting Intelligence
                    </h3>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                    Analyzer: {activeMeeting.analysis.provider}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-800 mb-1.5">
                      Important Discussions
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {activeMeeting.analysis.importantDiscussions.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-800 mb-1.5">
                      Decisions Taken
                    </p>
                    <ul className="space-y-1 text-xs text-slate-600 list-disc pl-4">
                      {activeMeeting.analysis.decisions.length > 0 ? (
                        activeMeeting.analysis.decisions.map((d, i) => <li key={i}>{d}</li>)
                      ) : (
                        <li>No explicit decisions extracted.</li>
                      )}
                    </ul>
                  </div>
                </div>

                {activeMeeting.analysis.followUps.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                    <p className="text-xs font-semibold text-amber-900 mb-1">
                      Follow-up Commitments Detected
                    </p>
                    {activeMeeting.analysis.followUps.map((f) => (
                      <p key={f.draftId} className="text-xs text-amber-800">
                        • {f.ownerEmployeeName} → {f.withEmployeeName}: {f.description}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Task Review & Confirmation Screen */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Task Review (AI Suggestions vs Confirmed)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Only confirmed tasks enter employee planners. Verify unclear assignees or deadlines below.
                  </p>
                </div>
                <button
                  onClick={addBlankDraft}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Task Row
                </button>
              </div>

              {feedback && (
                <div
                  className={`rounded-lg border px-4 py-2.5 text-xs ${
                    feedback.type === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-900"
                      : feedback.type === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : "border-sky-200 bg-sky-50 text-sky-900"
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {taskDrafts.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  {activeMeeting.status === "confirmed"
                    ? "Tasks from this meeting have already been confirmed and created."
                    : "No task drafts extracted yet. Click Re-analyze above."}
                </p>
              ) : (
                <div className="space-y-3">
                  {taskDrafts.map((draft) => (
                    <div
                      key={draft.draftId}
                      className={`rounded-lg border p-4 space-y-3 ${
                        draft.needsConfirmation && (!draft.assignedEmployeeId || !draft.deadlineDate)
                          ? "border-amber-300 bg-amber-50/40"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.confirmed}
                            onChange={(e) =>
                              updateDraft(draft.draftId, { confirmed: e.target.checked })
                            }
                            className="h-4 w-4 rounded border-slate-300 text-sky-700"
                          />
                          Include in Confirmation
                        </label>

                        <div className="flex items-center gap-2">
                          {draft.needsConfirmation && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                              <AlertTriangle className="h-3 w-3" />
                              {draft.uncertaintyReason || "Needs Confirmation"}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">
                            Source: {activeMeeting.title}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Task
                          </label>
                          <input
                            type="text"
                            value={draft.title}
                            onChange={(e) =>
                              updateDraft(draft.draftId, { title: e.target.value })
                            }
                            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Assigned Employee
                          </label>
                          <select
                            value={draft.assignedEmployeeId || ""}
                            onChange={(e) =>
                              updateDraft(draft.draftId, {
                                assignedEmployeeId: e.target.value || null,
                              })
                            }
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          >
                            <option value="">Select Employee...</option>
                            {state.employees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Deadline
                          </label>
                          <input
                            type="date"
                            value={draft.deadlineDate || ""}
                            onChange={(e) =>
                              updateDraft(draft.draftId, {
                                deadlineDate: e.target.value || null,
                              })
                            }
                            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Priority
                          </label>
                          <select
                            value={draft.priority}
                            onChange={(e) =>
                              updateDraft(draft.draftId, {
                                priority: e.target.value as TaskPriority,
                              })
                            }
                            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                          >
                            <option value="urgent">Urgent</option>
                            <option value="high">High</option>
                            <option value="medium">Medium</option>
                            <option value="low">Low</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-slate-500 mb-1">
                            Estimated Minutes
                          </label>
                          <input
                            type="number"
                            min={15}
                            max={480}
                            step={15}
                            value={draft.estimatedMinutes}
                            onChange={(e) =>
                              updateDraft(draft.draftId, {
                                estimatedMinutes: Number(e.target.value || 60),
                              })
                            }
                            className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                          />
                        </div>
                      </div>
                    </div>
                  ))}

                  {feedback && (
                    <div
                      className={`rounded-lg border px-4 py-2.5 text-xs ${
                        feedback.type === "error"
                          ? "border-rose-200 bg-rose-50 text-rose-900"
                          : feedback.type === "success"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                            : "border-sky-200 bg-sky-50 text-sky-900"
                      }`}
                    >
                      {feedback.text}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createSuggestedMeetings}
                        onChange={(e) => setCreateSuggestedMeetings(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-sky-700"
                      />
                      Also add suggested follow-up meetings to Calendar
                    </label>

                    <div className="flex items-center gap-3">
                      <span className="text-xs text-slate-500">
                        {taskDrafts.filter((d) => d.confirmed).length} of {taskDrafts.length}{" "}
                        selected
                      </span>
                      <button
                        type="button"
                        onClick={handleConfirmTasks}
                        disabled={busy}
                        className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {busy ? "Saving Tasks..." : "Confirm and Create Tasks"}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-8 space-y-3 text-sm text-slate-500">
            {feedback && (
              <div
                className={`rounded-lg border px-4 py-2.5 text-xs ${
                  feedback.type === "error"
                    ? "border-rose-200 bg-rose-50 text-rose-900"
                    : feedback.type === "success"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-sky-200 bg-sky-50 text-sky-900"
                }`}
              >
                {feedback.text}
              </div>
            )}
            <p>No meetings recorded yet. Start a meeting or run a Demo Sample from Home.</p>
          </div>
        )}
      </div>
    </div>
  );
}
