"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Radio,
  Square,
  Send,
  Volume2,
  X,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useHuddlePilot } from "./HuddlePilotProvider";

interface AssistantMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  lang?: string;
  pendingAction?: {
    type: string;
    label: string;
    payload: Record<string, string>;
  } | null;
}

const SAMPLE_COMMANDS = [
  "Schedule a project review meeting tomorrow at 10 AM",
  "Am I free today at 3 PM?",
  "ನಾಳೆ ಬೆಳಿಗ್ಗೆ 10 ಗಂಟೆಗೆ ಪ್ರಾಜೆಕ್ಟ್ ಮೀಟಿಂಗ್ ಶೆಡ್ಯೂಲ್ ಮಾಡು.",
  "कल project deployment है, Rahul को task assign कर दो।",
  "நாளை காலை 10 மணிக்கு project meeting schedule செய்.",
  "రేపు ఉదయం 10 గంటలకు project meeting schedule చేయి.",
];

const LANGUAGES = [
  { code: "auto", label: "Auto Detect (EN / KN / HI / TA / TE)" },
  { code: "en-IN", label: "English (en-IN)" },
  { code: "kn-IN", label: "Kannada / ಕನ್ನಡ (kn-IN)" },
  { code: "hi-IN", label: "Hindi / हिन्दी (hi-IN)" },
  { code: "ta-IN", label: "Tamil / தமிழ் (ta-IN)" },
  { code: "te-IN", label: "Telugu / తెలుగు (te-IN)" },
];

export function VoiceAssistantModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { state, speak, ttsNotice, announceReminders, refresh } = useHuddlePilot();
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [busy, setBusy] = useState(false);
  const [language, setLanguage] = useState<string>("auto");
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      lang: "en-IN",
      text: "Hello! Speak or type in English, Kannada, Hindi, Tamil, Telugu, or mixed workplace speech to manage tasks, check availability, or schedule Google Calendar meetings.",
    },
  ]);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!open) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setRecordingAudio(false);
      setListening(false);
    }
  }, [open]);

  if (!open) return null;

  const effectiveBrowserLang =
    language === "auto" ? state?.settings.preferredLanguage || "en-IN" : language;

  const sendCommand = async (
    commandText: string,
    confirmedAction?: AssistantMessage["pendingAction"]
  ) => {
    if (!commandText.trim() && !confirmedAction) return;
    setBusy(true);
    setSpeechNotice(null);

    if (commandText.trim()) {
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "user", text: commandText.trim() },
      ]);
      setInput("");
    }

    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command: commandText,
          language,
          confirmedAction,
        }),
      });
      const data = await res.json();
      const replyText = data.spokenResponse || data.error || "Done.";
      const replyLang = data.responseLanguage || effectiveBrowserLang;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: replyText,
          lang: replyLang,
          pendingAction: data.requiresConfirmation ? data.pendingAction : null,
        },
      ]);

      speak(replyText, replyLang);

      if (Array.isArray(data.triggeredReminders) && data.triggeredReminders.length > 0) {
        await announceReminders(data.triggeredReminders);
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const startBrowserSpeech = () => {
    setSpeechNotice(null);
    const SpeechRec =
      typeof window !== "undefined"
        ? (
            window as unknown as {
              SpeechRecognition?: new () => {
                lang: string;
                interimResults: boolean;
                onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
                onerror: () => void;
                onend: () => void;
                start: () => void;
              };
              webkitSpeechRecognition?: new () => {
                lang: string;
                interimResults: boolean;
                onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
                onerror: () => void;
                onend: () => void;
                start: () => void;
              };
            }
          ).SpeechRecognition ||
          (
            window as unknown as {
              webkitSpeechRecognition?: new () => {
                lang: string;
                interimResults: boolean;
                onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
                onerror: () => void;
                onend: () => void;
                start: () => void;
              };
            }
          ).webkitSpeechRecognition
        : undefined;

    if (!SpeechRec) {
      setSpeechNotice(
        "Browser SpeechRecognition is unavailable here. Use the AI Audio STT button or type your command."
      );
      return;
    }

    const rec = new SpeechRec();
    rec.lang = effectiveBrowserLang;
    rec.interimResults = false;
    setListening(true);

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript.trim()) {
        void sendCommand(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setSpeechNotice(
        `Browser SpeechRecognition could not capture in ${effectiveBrowserLang}. Try the AI Audio STT button (for code-switched/regional speech) or type your command.`
      );
    };
    rec.onend = () => {
      setListening(false);
    };
    rec.start();
  };

  const toggleServerAudioStt = async () => {
    setSpeechNotice(null);
    if (recordingAudio && mediaRecRef.current) {
      const rec = mediaRecRef.current;
      setRecordingAudio(false);
      setBusy(true);
      const blob: Blob = await new Promise((resolve) => {
        rec.onstop = () => {
          resolve(new Blob(audioChunksRef.current, { type: rec.mimeType || "audio/webm" }));
        };
        rec.stop();
      });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      mediaRecRef.current = null;

      try {
        const fd = new FormData();
        fd.append("audio", blob, "command.webm");
        fd.append("languageHint", language);
        const res = await fetch("/api/assistant/transcribe", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) {
          setSpeechNotice(data.error || "Could not transcribe voice command.");
          setBusy(false);
          return;
        }
        if (data.transcript) {
          await sendCommand(data.transcript);
        } else {
          setSpeechNotice("No speech detected in audio clip.");
          setBusy(false);
        }
      } catch {
        setSpeechNotice("Network error while transcribing voice command.");
        setBusy(false);
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      audioChunksRef.current = [];
      const rec = new MediaRecorder(stream);
      mediaRecRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      rec.start();
      setRecordingAudio(true);
      setSpeechNotice(
        "Recording voice command for multilingual AI STT... Click the stop button when finished."
      );
    } catch {
      setSpeechNotice("Microphone permission denied or unavailable.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
          <div>
            <h2 className="text-sm font-semibold">Multilingual Voice Assistant</h2>
            <p className="text-xs text-slate-300">
              {state?.activeEmployee.name} · Google Calendar{" "}
              {state?.integrations.googleCalendarConnected
                ? state.integrations.googleAuthMode === "service_account"
                  ? "Service Account"
                  : "Connected"
                : "Local Mode"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
            aria-label="Close voice assistant"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-200 bg-slate-50 px-5 py-2.5 flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-slate-600">Language</label>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${
                  m.role === "user"
                    ? "bg-sky-700 text-white"
                    : "bg-slate-100 text-slate-800 border border-slate-200"
                }`}
              >
                <p>{m.text}</p>
                {m.role === "assistant" && (
                  <button
                    onClick={() => speak(m.text, m.lang || effectiveBrowserLang)}
                    className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:text-sky-900"
                  >
                    <Volume2 className="h-3 w-3" /> Speak again ({m.lang || effectiveBrowserLang})
                  </button>
                )}
              </div>

              {m.pendingAction && (
                <div className="mt-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span className="font-medium">{m.pendingAction.label}</span>
                  <button
                    onClick={() => sendCommand("", m.pendingAction)}
                    disabled={busy}
                    className="ml-2 inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 font-medium text-white hover:bg-slate-800"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Confirm
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Multilingual & Calendar Examples
          </p>
          <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
            {SAMPLE_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                onClick={() => sendCommand(cmd)}
                disabled={busy}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-700 hover:border-sky-400 hover:text-sky-700 text-left"
              >
                {cmd}
              </button>
            ))}
          </div>
        </div>

        {(speechNotice || ttsNotice) && (
          <div className="border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
            {speechNotice || ttsNotice}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendCommand(input);
          }}
          className="flex items-center gap-1.5 border-t border-slate-200 bg-white p-3"
        >
          <button
            type="button"
            onClick={startBrowserSpeech}
            disabled={busy || listening || recordingAudio}
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              listening
                ? "border-red-500 bg-red-50 text-red-600"
                : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
            title="Browser SpeechRecognition (instant)"
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={toggleServerAudioStt}
            disabled={busy || listening}
            className={`inline-flex h-10 px-2.5 shrink-0 items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors ${
              recordingAudio
                ? "border-red-600 bg-red-600 text-white"
                : "border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
            title="Record audio for Gemini / Deepgram Nova-3 multilingual code-switched STT"
          >
            {recordingAudio ? (
              <>
                <Square className="h-3.5 w-3.5" /> Stop
              </>
            ) : (
              <>
                <Radio className="h-3.5 w-3.5 text-sky-700" /> AI STT
              </>
            )}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Type or speak (EN/KN/HI/TA/TE)..."
            className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-sky-700 px-3 text-sm font-medium text-white hover:bg-sky-800 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
