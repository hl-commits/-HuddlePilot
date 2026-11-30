"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Mic,
  Monitor,
  Square,
  Pause,
  Play,
  Upload,
  FileText,
  CheckCircle2,
  Circle,
  Clock,
  Calendar,
  Bell,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  AlertCircle,
  XCircle,
} from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import { formatTime12h, getZonedParts } from "@/lib/date";
import {
  acquireOfflineMicrophoneSession,
  acquireOnlineTabSession,
  ONLINE_PLATFORM_GUIDES,
  pickSupportedAudioMimeType,
  validateAudioPayload,
  type AcquiredCaptureSession,
  type OnlinePlatform,
} from "@/lib/meetingRecorder";
import type { MeetingRecordingMode, TranscriptSegment } from "@/lib/types";

type RecorderPhase =
  | "idle"
  | "requesting_mic"
  | "waiting_for_tab"
  | "connecting_audio"
  | "recording"
  | "paused"
  | "transcribing"
  | "analyzing"
  | "ready"
  | "error";

export default function HomePage() {
  const router = useRouter();
  const { state, loading, refresh, announceReminders } = useHuddlePilot();

  const [meetingTitle, setMeetingTitle] = useState("New Meeting");
  const [languageMode, setLanguageMode] = useState("auto");
  const [recordingMode, setRecordingMode] = useState<MeetingRecordingMode>("offline_mic");
  const [onlinePlatform, setOnlinePlatform] = useState<OnlinePlatform>("google_meet");
  const [includeMicInOnline, setIncludeMicInOnline] = useState(false);
  const [consentObtained, setConsentObtained] = useState(false);
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [lastMeetingId, setLastMeetingId] = useState<string | null>(null);
  const [selectedSampleId, setSelectedSampleId] = useState("sample-sprint-en");
  const [liveLines, setLiveLines] = useState<string[]>([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const captureSessionRef = useRef<AcquiredCaptureSession | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const capturedSegmentsRef = useRef<TranscriptSegment[]>([]);
  const isPausedRef = useRef(false);
  const stoppingRef = useRef(false);
  const cancelledRef = useRef(false);
  const elapsedSecondsRef = useRef(0);
  const activeRecordingMetaRef = useRef<{
    recordingMode: MeetingRecordingMode;
    platform: OnlinePlatform | "in_person";
    includedMic: boolean;
  }>({ recordingMode: "offline_mic", platform: "in_person", includedMic: true });

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      captureSessionRef.current?.cleanup();
      speechRecRef.current?.stop();
    };
  }, []);

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const cleanupActiveCapture = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // Ignore speech rec stop errors
    }
    speechRecRef.current = null;
    captureSessionRef.current?.cleanup();
    captureSessionRef.current = null;
    mediaRecorderRef.current = null;
  };

  const finalizeAndSubmitRecording = async (
    recorder: MediaRecorder,
    reason?: string
  ) => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      speechRecRef.current?.stop();
    } catch {
      // Ignore
    }

    const audioBlob: Blob = await new Promise((resolve) => {
      if (recorder.state === "inactive") {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
        return;
      }
      recorder.onstop = () => {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      };
      try {
        recorder.stop();
      } catch {
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      }
    });

    captureSessionRef.current?.cleanup();
    captureSessionRef.current = null;
    mediaRecorderRef.current = null;

    if (cancelledRef.current) {
      cancelledRef.current = false;
      stoppingRef.current = false;
      setPhase("idle");
      setElapsedSeconds(0);
      elapsedSecondsRef.current = 0;
      setStatusMessage("Recording cancelled. No audio was sent for transcription.");
      return;
    }

    const validation = validateAudioPayload({
      size: audioBlob.size,
      mimeType: audioBlob.type,
      isLiveRecording: true,
    });
    if (!validation.valid) {
      stoppingRef.current = false;
      setPhase("error");
      setStatusMessage(
        validation.error || "No usable meeting audio was recorded."
      );
      return;
    }

    setPhase("transcribing");
    setStatusMessage(
      reason
        ? `${reason} Processing audio and generating transcript...`
        : "Processing audio and generating transcript..."
    );

    const meta = activeRecordingMetaRef.current;
    const formData = new FormData();
    formData.append("audio", audioBlob, "meeting.webm");
    formData.append("title", meetingTitle || "Recorded Meeting");
    formData.append("consentObtained", String(consentObtained));
    formData.append("languageMode", languageMode);
    formData.append("durationSeconds", String(Math.max(1, elapsedSecondsRef.current)));
    formData.append("sourceMode", "live_recording");
    formData.append("recordingMode", meta.recordingMode);
    formData.append("meetingPlatform", meta.platform);
    formData.append("includedMicInOnline", String(meta.includedMic));
    if (meta.recordingMode === "offline_mic") {
      formData.append("browserTranscriptJson", JSON.stringify(capturedSegmentsRef.current));
    }

    await processTranscriptionRequest(formData);
    stoppingRef.current = false;
  };

  const startMeeting = async () => {
    setStatusMessage(null);
    if (!consentObtained) {
      setPhase("error");
      setStatusMessage("Please confirm participant consent before recording audio.");
      return;
    }

    stoppingRef.current = false;
    cancelledRef.current = false;
    chunksRef.current = [];
    capturedSegmentsRef.current = [];
    setLiveLines([]);
    setElapsedSeconds(0);
    elapsedSecondsRef.current = 0;

    let session: AcquiredCaptureSession;
    try {
      if (recordingMode === "online_tab") {
        setPhase("waiting_for_tab");
        setStatusMessage(
          `Waiting for ${ONLINE_PLATFORM_GUIDES[onlinePlatform].name} tab selection. Select the meeting tab and enable "Share tab audio".`
        );
        session = await acquireOnlineTabSession({
          platform: onlinePlatform,
          includeMic: includeMicInOnline,
        });
        setPhase("connecting_audio");
      } else {
        setPhase("requesting_mic");
        session = await acquireOfflineMicrophoneSession();
      }
    } catch (err) {
      cleanupActiveCapture();
      setPhase("error");
      setStatusMessage(
        err instanceof Error
          ? err.message
          : "Could not initialize audio capture for this meeting."
      );
      return;
    }

    captureSessionRef.current = session;
    activeRecordingMetaRef.current = {
      recordingMode,
      platform: recordingMode === "online_tab" ? onlinePlatform : "in_person",
      includedMic: session.includedMic,
    };

    let recorder: MediaRecorder;
    try {
      const mimeType = pickSupportedAudioMimeType();
      recorder = mimeType
        ? new MediaRecorder(session.recordingStream as MediaStream, { mimeType })
        : new MediaRecorder(session.recordingStream as MediaStream);
    } catch {
      cleanupActiveCapture();
      setPhase("error");
      setStatusMessage(
        "MediaRecorder could not initialize with the selected audio stream. Try Chrome desktop or upload an audio file."
      );
      return;
    }

    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorder.onerror = () => {
      cleanupActiveCapture();
      setPhase("error");
      setStatusMessage("A recording error occurred while capturing meeting audio.");
    };

    // Detect if user stops sharing the browser tab during an online meeting
    session.attachShareEndedListener(() => {
      if (!stoppingRef.current && !cancelledRef.current && mediaRecorderRef.current) {
        void finalizeAndSubmitRecording(
          mediaRecorderRef.current,
          "Tab sharing stopped."
        );
      }
    });

    try {
      recorder.start(1000);
    } catch {
      cleanupActiveCapture();
      setPhase("error");
      setStatusMessage("Failed to start audio recording. Please try again.");
      return;
    }

    isPausedRef.current = false;
    setPhase("recording");
    if (session.micWarning) {
      setStatusMessage(session.micWarning);
    } else if (recordingMode === "online_tab") {
      setStatusMessage(
        `Recording ${ONLINE_PLATFORM_GUIDES[onlinePlatform].name} tab audio${
          session.includedMic ? " + your microphone" : " only"
        }.`
      );
    }

    timerRef.current = setInterval(() => {
      elapsedSecondsRef.current += 1;
      setElapsedSeconds(elapsedSecondsRef.current);
    }, 1000);

    // Live browser speech preview applies ONLY to Offline Microphone mode (not online tab audio)
    if (recordingMode === "offline_mic") {
      const SpeechRec =
        (
          window as unknown as {
            SpeechRecognition?: new () => {
              continuous: boolean;
              interimResults: boolean;
              lang: string;
              onresult: (e: {
                resultIndex: number;
                results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
              }) => void;
              start: () => void;
              stop: () => void;
            };
            webkitSpeechRecognition?: new () => {
              continuous: boolean;
              interimResults: boolean;
              lang: string;
              onresult: (e: {
                resultIndex: number;
                results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
              }) => void;
              start: () => void;
              stop: () => void;
            };
          }
        ).SpeechRecognition ||
        (
          window as unknown as {
            webkitSpeechRecognition?: new () => {
              continuous: boolean;
              interimResults: boolean;
              lang: string;
              onresult: (e: {
                resultIndex: number;
                results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
              }) => void;
              start: () => void;
              stop: () => void;
            };
          }
        ).webkitSpeechRecognition;

      if (SpeechRec) {
        try {
          const rec = new SpeechRec();
          rec.continuous = true;
          rec.interimResults = false;
          rec.lang =
            languageMode === "auto"
              ? state?.settings.preferredLanguage || "en-IN"
              : languageMode;
          rec.onresult = (event) => {
            if (isPausedRef.current) return;
            for (let i = event.resultIndex; i < event.results.length; i++) {
              const res = event.results[i];
              if (res.isFinal) {
                const txt = res[0].transcript.trim();
                if (txt) {
                  const idx = capturedSegmentsRef.current.length;
                  capturedSegmentsRef.current.push({
                    id: `live-${idx + 1}`,
                    speakerLabel: "Speaker 0",
                    startSec: idx * 5,
                    endSec: (idx + 1) * 5,
                    text: txt,
                    language: rec.lang,
                  });
                  setLiveLines((prev) => [...prev, txt]);
                }
              }
            }
          };
          rec.start();
          speechRecRef.current = rec;
        } catch {
          // Ignore if browser speech API unavailable
        }
      }
    }
  };

  const togglePause = () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (phase === "recording") {
      try {
        rec.pause();
      } catch {
        // Ignore if pause unsupported on this stream
      }
      isPausedRef.current = true;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setPhase("paused");
    } else if (phase === "paused") {
      try {
        rec.resume();
      } catch {
        // Ignore
      }
      isPausedRef.current = false;
      timerRef.current = setInterval(() => {
        elapsedSecondsRef.current += 1;
        setElapsedSeconds(elapsedSecondsRef.current);
      }, 1000);
      setPhase("recording");
    }
  };

  const stopMeeting = async () => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    await finalizeAndSubmitRecording(rec);
  };

  const cancelMeeting = async () => {
    const rec = mediaRecorderRef.current;
    cancelledRef.current = true;
    if (rec) {
      await finalizeAndSubmitRecording(rec);
    } else {
      cleanupActiveCapture();
      cancelledRef.current = false;
      setPhase("idle");
      setElapsedSeconds(0);
      elapsedSecondsRef.current = 0;
      setStatusMessage("Recording cancelled.");
    }
  };

  const handleUploadAudio = async (file: File) => {
    setStatusMessage(null);
    if (!consentObtained) {
      setPhase("error");
      setStatusMessage("Please confirm participant consent before uploading meeting audio.");
      return;
    }

    const validation = validateAudioPayload({
      size: file.size,
      mimeType: file.type,
      isLiveRecording: false,
    });
    if (!validation.valid) {
      setPhase("error");
      setStatusMessage(validation.error || "Invalid audio file.");
      return;
    }

    setPhase("transcribing");
    setStatusMessage(`Uploading "${file.name}" and processing transcript...`);

    const formData = new FormData();
    formData.append("audio", file);
    formData.append("title", meetingTitle || file.name.replace(/\.[^.]+$/, ""));
    formData.append("consentObtained", "true");
    formData.append("languageMode", languageMode);
    formData.append("durationSeconds", "60");
    formData.append("sourceMode", "uploaded_audio");
    formData.append(
      "meetingPlatform",
      recordingMode === "online_tab" ? onlinePlatform : "upload"
    );

    await processTranscriptionRequest(formData);
  };

  const processTranscriptionRequest = async (formData: FormData) => {
    try {
      const res = await fetch("/api/meetings/transcribe", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setPhase("error");
        setStatusMessage(data.error || "Transcription could not complete.");
        return;
      }

      setPhase("analyzing");
      setStatusMessage("Extracting discussions, decisions, dependencies, and employee tasks...");

      const analyzeRes = await fetch("/api/meetings/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meetingId: data.meeting.id }),
      });
      const analyzed = await analyzeRes.json();
      if (!analyzeRes.ok) {
        setPhase("error");
        setStatusMessage(analyzed.error || "Analysis failed.");
        return;
      }

      setLastMeetingId(data.meeting.id);
      setPhase("ready");
      setStatusMessage(
        "Transcript and AI task suggestions ready. Open Transcript Review to map speakers and confirm tasks."
      );
      await refresh();
    } catch {
      setPhase("error");
      setStatusMessage("Network error while processing meeting.");
    }
  };

  const runDemoSample = async () => {
    setStatusMessage(null);
    setConsentObtained(true);
    setPhase("transcribing");
    setStatusMessage("Loading labeled demo meeting transcript...");

    const res = await fetch("/api/meetings/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sampleId: selectedSampleId,
        consentObtained: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setPhase("error");
      setStatusMessage(data.error || "Failed to load demo sample.");
      return;
    }

    setPhase("analyzing");
    setStatusMessage("Analyzing multilingual conversation and extracting tasks...");

    await fetch("/api/meetings/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ meetingId: data.meeting.id }),
    });

    setLastMeetingId(data.meeting.id);
    setPhase("ready");
    setStatusMessage("Demo meeting analyzed. Click Open Transcript & Review to confirm tasks.");
    await refresh();
  };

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
      await refresh();
    }
  };

  if (loading || !state) {
    return (
      <div className="py-12 text-sm text-slate-500">Loading HuddlePilot workspace...</div>
    );
  }

  const myTasks = state.tasks.filter(
    (t) => t.assignedEmployeeId === state.activeEmployee.id
  );
  const completedCount = myTasks.filter((t) => t.status === "completed").length;
  const remainingTasks = myTasks.filter((t) => t.status !== "completed");

  const tz = state.settings.timezone || "Asia/Kolkata";
  const nowMs = new Date(state.effectiveNowIso).getTime();

  const nextMeeting = state.calendarEvents
    .filter(
      (ev) =>
        (ev.attendeeEmployeeIds.includes(state.activeEmployee.id) ||
          ev.createdByEmployeeId === state.activeEmployee.id) &&
        new Date(ev.endAt).getTime() >= nowMs
    )
    .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];

  const nextReminder = state.reminderHistory.find(
    (r) => r.status === "pending" || r.status === "snoozed"
  );

  const nextActions = remainingTasks.slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">
            Welcome back, {state.activeEmployee.name.split(" ")[0]}
          </h1>
          <p className="text-sm text-slate-500">
            Record meetings, confirm extracted tasks, and stay ahead with proactive voice reminders.
          </p>
        </div>
        <Link
          href="/planner"
          className="inline-flex items-center gap-1.5 self-start rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Open My Planner <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Prominent Meeting Assistant */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-900 px-6 py-4 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Mic className="h-4 w-4 text-sky-400" />
              <h2 className="text-base font-semibold">Meeting Assistant</h2>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Multilingual audio capture, diarized transcription, and AI task extraction
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
                phase === "recording"
                  ? "bg-red-500/20 text-red-200 border border-red-400/40"
                  : phase === "paused"
                    ? "bg-amber-500/20 text-amber-200 border border-amber-400/40"
                    : "bg-slate-800 text-slate-200"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  phase === "recording"
                    ? "bg-red-400 animate-pulse"
                    : phase === "paused"
                      ? "bg-amber-400"
                      : "bg-slate-400"
                }`}
              />
              {phase === "idle" && "Ready"}
              {phase === "requesting_mic" && "Requesting Mic..."}
              {phase === "waiting_for_tab" &&
                `Waiting for ${ONLINE_PLATFORM_GUIDES[onlinePlatform].name} tab`}
              {phase === "connecting_audio" && "Connecting to meeting audio"}
              {phase === "recording" &&
                (activeRecordingMetaRef.current.recordingMode === "online_tab"
                  ? "Recording online meeting"
                  : "Recording offline meeting")}
              {phase === "paused" && "Recording paused"}
              {phase === "transcribing" && "Processing audio"}
              {phase === "analyzing" && "Analyzing transcript"}
              {phase === "ready" && "Transcription completed"}
              {phase === "error" && "Attention Needed"}
            </span>
            <span className="font-mono text-sm font-semibold tabular-nums text-white">
              {formatDuration(elapsedSeconds)}
            </span>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {/* Meeting Mode Selector: Offline vs Online */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">
              Meeting Recording Mode
            </label>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={
                  phase === "recording" ||
                  phase === "paused" ||
                  phase === "waiting_for_tab" ||
                  phase === "connecting_audio"
                }
                onClick={() => setRecordingMode("offline_mic")}
                className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors disabled:opacity-60 ${
                  recordingMode === "offline_mic"
                    ? "border-sky-700 bg-sky-50/70 ring-1 ring-sky-700"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <Mic
                  className={`h-4 w-4 mt-0.5 shrink-0 ${
                    recordingMode === "offline_mic" ? "text-sky-700" : "text-slate-500"
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Offline Meeting – Microphone
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    In-person or room conversation captured via laptop microphone.
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={
                  phase === "recording" ||
                  phase === "paused" ||
                  phase === "waiting_for_tab" ||
                  phase === "connecting_audio"
                }
                onClick={() => setRecordingMode("online_tab")}
                className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-left transition-colors disabled:opacity-60 ${
                  recordingMode === "online_tab"
                    ? "border-sky-700 bg-sky-50/70 ring-1 ring-sky-700"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <Monitor
                  className={`h-4 w-4 mt-0.5 shrink-0 ${
                    recordingMode === "online_tab" ? "text-sky-700" : "text-slate-500"
                  }`}
                />
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Online Meeting – Browser Tab Audio
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Google Meet, Microsoft Teams, or Zoom browser tab audio capture.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {recordingMode === "online_tab" && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Select Online Meeting Platform
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
                  {(
                    [
                      { id: "google_meet", label: "Google Meet" },
                      { id: "microsoft_teams", label: "Microsoft Teams" },
                      { id: "zoom", label: "Zoom" },
                    ] as const
                  ).map((plat) => (
                    <button
                      key={plat.id}
                      type="button"
                      disabled={
                        phase === "recording" ||
                        phase === "paused" ||
                        phase === "waiting_for_tab"
                      }
                      onClick={() => setOnlinePlatform(plat.id)}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        onlinePlatform === plat.id
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {plat.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-xs text-slate-700 leading-relaxed">
                {ONLINE_PLATFORM_GUIDES[onlinePlatform].instruction}
              </p>

              {ONLINE_PLATFORM_GUIDES[onlinePlatform].desktopLimitation && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  {ONLINE_PLATFORM_GUIDES[onlinePlatform].desktopLimitation}
                </p>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-slate-200/80">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeMicInOnline}
                    disabled={phase === "recording" || phase === "paused"}
                    onChange={(e) => setIncludeMicInOnline(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                  />
                  <span>
                    <strong className="font-medium text-slate-900">Include My Microphone</strong>{" "}
                    (mixes your mic with meeting tab audio via Web Audio API)
                  </span>
                </label>
                <span className="text-[11px] text-slate-500">
                  Supported best in desktop Chrome / Edge
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Meeting Title
              </label>
              <input
                type="text"
                value={meetingTitle}
                onChange={(e) => setMeetingTitle(e.target.value)}
                disabled={phase === "recording" || phase === "paused"}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Meeting Language
              </label>
              <select
                value={languageMode}
                onChange={(e) => setLanguageMode(e.target.value)}
                disabled={phase === "recording" || phase === "paused"}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              >
                <option value="auto">Auto / Mixed Multilingual</option>
                <option value="en-IN">English (en-IN)</option>
                <option value="kn-IN">Kannada / Kanglish (kn-IN)</option>
                <option value="hi-IN">Hindi / Hinglish (hi-IN)</option>
                <option value="ta-IN">Tamil (ta-IN)</option>
                <option value="te-IN">Telugu (te-IN)</option>
              </select>
            </div>
          </div>

          {/* Participant Consent Indicator */}
          <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={consentObtained}
              onChange={(e) => setConsentObtained(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-sky-700 focus:ring-sky-600"
            />
            <div className="flex-1 text-xs">
              <span className="font-semibold text-slate-800 inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-sky-700" />
                Participant Consent Confirmed
              </span>
              <p className="text-slate-600 mt-0.5">
                All meeting participants have been informed and agreed to audio recording and AI task extraction.
              </p>
            </div>
          </label>

          {/* Primary Controls */}
          <div className="flex flex-wrap items-center gap-3">
            {phase !== "recording" && phase !== "paused" ? (
              <button
                onClick={startMeeting}
                disabled={
                  phase === "transcribing" ||
                  phase === "analyzing" ||
                  phase === "waiting_for_tab" ||
                  phase === "connecting_audio" ||
                  phase === "requesting_mic"
                }
                className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
              >
                {recordingMode === "online_tab" ? (
                  <Monitor className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
                Start Recording
              </button>
            ) : (
              <>
                <button
                  onClick={togglePause}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                >
                  {phase === "paused" ? (
                    <>
                      <Play className="h-4 w-4" /> Resume
                    </>
                  ) : (
                    <>
                      <Pause className="h-4 w-4" /> Pause
                    </>
                  )}
                </button>
                <button
                  onClick={stopMeeting}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700"
                >
                  <Square className="h-4 w-4" /> Stop Recording
                </button>
                <button
                  type="button"
                  onClick={cancelMeeting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  <XCircle className="h-4 w-4" /> Cancel
                </button>
              </>
            )}

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4" />
              <span>
                {recordingMode === "online_tab"
                  ? "Upload Existing Recording"
                  : "Upload Audio"}
              </span>
              <input
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadAudio(file);
                  e.target.value = "";
                }}
              />
            </label>

            {lastMeetingId && (
              <button
                onClick={() => router.push(`/meetings?id=${lastMeetingId}`)}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                <FileText className="h-4 w-4" /> Open Transcript & Task Review
              </button>
            )}
          </div>

          {liveLines.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
              <p className="font-semibold text-slate-800">Live Speech Preview:</p>
              {liveLines.slice(-3).map((l, idx) => (
                <p key={idx}>• {l}</p>
              ))}
            </div>
          )}

          {statusMessage && (
            <div
              className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-xs ${
                phase === "error"
                  ? "border-red-200 bg-red-50 text-red-800"
                  : phase === "ready"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-sky-200 bg-sky-50 text-sky-900"
              }`}
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Clearly Labeled Demo Mode Sample Runner */}
          <div className="border-t border-slate-200 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <Sparkles className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                <strong className="text-slate-800">Demo Sample Mode</strong> (no mic or paid API key required):
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedSampleId}
                onChange={(e) => setSelectedSampleId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
              >
                {state.demoSamples.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
              <button
                onClick={runDemoSample}
                disabled={phase === "transcribing" || phase === "analyzing"}
                className="rounded-lg border border-sky-700 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
              >
                Run Sample Meeting
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Today's Overview */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500">
          Today&apos;s Overview
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Assigned Tasks</p>
            <p className="mt-1.5 text-2xl font-semibold text-slate-900">{myTasks.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Completed</p>
            <p className="mt-1.5 text-2xl font-semibold text-emerald-700">{completedCount}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Remaining</p>
            <p className="mt-1.5 text-2xl font-semibold text-sky-700">{remainingTasks.length}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Calendar className="h-3.5 w-3.5" /> Next Meeting
            </div>
            <p className="mt-1.5 text-sm font-semibold text-slate-900 truncate">
              {nextMeeting ? nextMeeting.title : "None upcoming"}
            </p>
            {nextMeeting && (
              <p className="text-xs text-slate-500 mt-0.5">
                {getZonedParts(new Date(nextMeeting.startAt), tz).dateStr} ·{" "}
                {formatTime12h(getZonedParts(new Date(nextMeeting.startAt), tz).timeStr)}
              </p>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Bell className="h-3.5 w-3.5" /> Next Reminder
            </div>
            <p className="mt-1.5 text-sm font-semibold text-slate-900 truncate">
              {nextReminder ? nextReminder.title : "All caught up"}
            </p>
            {nextReminder && (
              <p className="text-xs text-slate-500 mt-0.5">
                {formatTime12h(getZonedParts(new Date(nextReminder.dueAt), tz).timeStr)}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* My Next Actions */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">My Next Actions</h2>
          <Link
            href="/tasks"
            className="text-xs font-medium text-sky-700 hover:text-sky-900"
          >
            View all tasks
          </Link>
        </div>
        <div className="divide-y divide-slate-100">
          {nextActions.length === 0 ? (
            <div className="p-6 text-sm text-slate-500 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              All your assigned tasks are completed.
            </div>
          ) : (
            nextActions.map((task) => {
              const overdue = task.deadlineDate < state.effectiveDateStr;
              return (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      onClick={() => completeTask(task.id)}
                      className="mt-0.5 text-slate-400 hover:text-sky-700"
                      title="Mark completed"
                    >
                      <Circle className="h-5 w-5" />
                    </button>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">
                        {task.title}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> Due {task.deadlineDate}
                        </span>
                        {overdue && (
                          <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                            Overdue
                          </span>
                        )}
                        <span className="capitalize rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          {task.priority}
                        </span>
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={() => completeTask(task.id)}
                    className="shrink-0 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-700"
                  >
                    Complete
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Upcoming Calendar Events */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Upcoming Calendar Events
          </h2>
          <Link
            href="/calendar"
            className="text-xs font-medium text-sky-700 hover:text-sky-900"
          >
            Manage Calendar
          </Link>
        </div>
        <div className="divide-y divide-slate-100">
          {state.calendarEvents
            .filter(
              (ev) =>
                (ev.source === "google_calendar" ||
                  ev.attendeeEmployeeIds.includes(state.activeEmployee.id) ||
                  ev.createdByEmployeeId === state.activeEmployee.id) &&
                new Date(ev.endAt).getTime() >= nowMs
            )
            .sort((a, b) => a.startAt.localeCompare(b.startAt))
            .slice(0, 4)
            .map((ev) => {
              const s = getZonedParts(new Date(ev.startAt), tz);
              const e = getZonedParts(new Date(ev.endAt), tz);
              return (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-4 px-5 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{ev.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {s.dateStr} · {formatTime12h(s.timeStr)} – {formatTime12h(e.timeStr)} ·{" "}
                      {ev.attendeeNames.join(", ")}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                    {ev.source === "google_calendar" ? "Google Calendar" : "Local"}
                  </span>
                </div>
              );
            })}
          {state.calendarEvents.filter(
            (ev) =>
              (ev.source === "google_calendar" ||
                ev.attendeeEmployeeIds.includes(state.activeEmployee.id) ||
                ev.createdByEmployeeId === state.activeEmployee.id) &&
              new Date(ev.endAt).getTime() >= nowMs
          ).length === 0 && (
            <div className="p-5 text-xs text-slate-500">
              No upcoming meetings scheduled.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
