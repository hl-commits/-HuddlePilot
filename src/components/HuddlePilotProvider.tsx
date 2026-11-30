"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  CalendarEvent,
  DayPlan,
  Employee,
  EmployeeSettings,
  FollowUp,
  IntegrationStatus,
  Meeting,
  ReminderRecord,
  Task,
  WeeklyPlanResult,
  WeeklySummaryReport,
} from "@/lib/types";

export interface AppStatePayload {
  activeEmployee: Employee;
  employees: Employee[];
  settings: EmployeeSettings;
  allSettings: Record<string, EmployeeSettings>;
  effectiveNowIso: string;
  simulatedNowIso: string | null;
  effectiveDateStr: string;
  effectiveTimeStr: string;
  effectiveWeekdayIndex: number;
  isManager: boolean;
  tasks: Task[];
  allTasksSummary: {
    id: string;
    title: string;
    assignedEmployeeId: string;
    status: string;
  }[];
  followUps: FollowUp[];
  meetings: Meeting[];
  calendarEvents: CalendarEvent[];
  dailyPlan: DayPlan;
  weeklyPlan: WeeklyPlanResult;
  weeklySummary: WeeklySummaryReport;
  dueReminders: ReminderRecord[];
  reminderHistory: ReminderRecord[];
  googleSyncLog: {
    id: string;
    service: string;
    action: string;
    status: string;
    detail: string;
    timestamp: string;
  }[];
  integrations: IntegrationStatus;
  demoSamples: {
    id: string;
    title: string;
    languageMode: string;
    description: string;
  }[];
}

interface HuddlePilotContextValue {
  state: AppStatePayload | null;
  loading: boolean;
  activeAlerts: ReminderRecord[];
  lastSpokenText: string | null;
  ttsNotice: string | null;
  refresh: (opts?: { weekOffset?: number; date?: string }) => Promise<void>;
  speak: (text: string, langOverride?: string) => void;
  announceReminders: (reminders: ReminderRecord[]) => Promise<void>;
  dismissAlert: (id: string) => Promise<void>;
  snoozeAlert: (id: string, minutes?: number) => Promise<void>;
  triggerTestReminder: (triggerType: string) => Promise<void>;
  switchEmployee: (employeeId: string) => Promise<void>;
  setDemoClock: (preset: string) => Promise<void>;
  resetDemo: () => Promise<void>;
}

const HuddlePilotContext = createContext<HuddlePilotContextValue | null>(null);

export function useHuddlePilot() {
  const ctx = useContext(HuddlePilotContext);
  if (!ctx) throw new Error("useHuddlePilot must be used inside HuddlePilotProvider");
  return ctx;
}

function playReminderChime(volume = 0.5) {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.12); // A5
    gain.gain.setValueAtTime(Math.max(0.02, Math.min(0.25, volume * 0.2)), ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch {
    // Ignore audio context autoplay restrictions cleanly
  }
}

export function HuddlePilotProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeAlerts, setActiveAlerts] = useState<ReminderRecord[]>([]);
  const [lastSpokenText, setLastSpokenText] = useState<string | null>(null);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  const deliveredIdsRef = useRef<Set<string>>(new Set());
  const settingsRef = useRef<EmployeeSettings | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  const speak = useCallback((text: string, langOverride?: string) => {
    setLastSpokenText(text);
    setTtsNotice(null);
    const settings = settingsRef.current;
    if (typeof window === "undefined") return;
    if (settings && !settings.spokenRemindersEnabled) return;

    const targetLang =
      langOverride && langOverride !== "auto"
        ? langOverride
        : settings?.preferredLanguage || "en-IN";
    const langPrefix = targetLang.split("-")[0].toLowerCase();

    // Stop any prior browser speech or audio fallback
    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current = null;
    }

    const voices = "speechSynthesis" in window ? window.speechSynthesis.getVoices() : [];
    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));

    if ("speechSynthesis" in window && matchedVoice) {
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = targetLang;
        utterance.voice = matchedVoice;
        utterance.volume = settings?.reminderVolume ?? 0.9;
        utterance.rate = 1.0;
        window.speechSynthesis.speak(utterance);
        return;
      } catch {
        // Fall through to server TTS fallback
      }
    }

    // Fallback to /api/tts when browser lacks a native voice for this language (e.g. kn-IN, ta-IN, te-IN)
    void (async () => {
      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, language: targetLang }),
        });
        if (!res.ok) {
          setTtsNotice(
            `No native ${targetLang} voice is installed in this browser and cloud TTS fallback is currently unavailable.`
          );
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.volume = settings?.reminderVolume ?? 0.9;
        audio.onended = () => URL.revokeObjectURL(url);
        audioPlayerRef.current = audio;
        await audio.play();
      } catch {
        setTtsNotice(
          `No native ${targetLang} voice is installed in this browser and cloud TTS playback could not start.`
        );
      }
    })();
  }, []);

  const announceReminders = useCallback(
    async (reminders: ReminderRecord[]) => {
      if (!reminders || reminders.length === 0) return;
      const fresh = reminders.filter((r) => !deliveredIdsRef.current.has(r.id));
      if (fresh.length === 0) return;

      for (const rem of fresh) {
        deliveredIdsRef.current.add(rem.id);
      }

      setActiveAlerts((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const additions = fresh.filter((f) => !existingIds.has(f.id));
        return [...additions, ...prev].slice(0, 5);
      });

      const settings = settingsRef.current;
      playReminderChime(settings?.reminderVolume ?? 0.8);

      // Speak top reminder in its target language
      speak(fresh[0].message, fresh[0].language);

      // Browser notification when enabled and granted
      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        settings?.browserNotificationsEnabled &&
        Notification.permission === "granted"
      ) {
        for (const rem of fresh) {
          new Notification(rem.title, { body: rem.message });
        }
      }

      // Mark delivered on server to prevent duplicates
      await Promise.all(
        fresh.map((rem) =>
          fetch("/api/reminders", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "mark_delivered", id: rem.id }),
          }).catch(() => null)
        )
      );
    },
    [speak]
  );

  const refresh = useCallback(
    async (opts?: { weekOffset?: number; date?: string }) => {
      const params = new URLSearchParams();
      if (opts?.weekOffset !== undefined) params.set("weekOffset", String(opts.weekOffset));
      if (opts?.date) params.set("date", opts.date);
      const url = `/api/state${params.toString() ? `?${params.toString()}` : ""}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data: AppStatePayload = await res.json();
      settingsRef.current = data.settings;
      setState(data);
      setLoading(false);

      if (data.dueReminders && data.dueReminders.length > 0) {
        await announceReminders(data.dueReminders);
      }
    },
    [announceReminders]
  );

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Background scheduler interval checking due reminders every 20s
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/reminders", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (Array.isArray(data.dueNow) && data.dueNow.length > 0) {
          await announceReminders(data.dueNow);
          await refresh();
        }
      } catch {
        // Ignore transient network errors
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [announceReminders, refresh]);

  const dismissAlert = useCallback(
    async (id: string) => {
      setActiveAlerts((prev) => prev.filter((a) => a.id !== id));
      await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "dismiss", id }),
      });
      await refresh();
    },
    [refresh]
  );

  const snoozeAlert = useCallback(
    async (id: string, minutes = 10) => {
      deliveredIdsRef.current.delete(id);
      setActiveAlerts((prev) => prev.filter((a) => a.id !== id));
      await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "snooze", id, minutes }),
      });
      await refresh();
    },
    [refresh]
  );

  const triggerTestReminder = useCallback(
    async (triggerType: string) => {
      const res = await fetch("/api/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "trigger_test", triggerType }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.reminder) {
        await announceReminders([data.reminder]);
      }
      await refresh();
    },
    [announceReminders, refresh]
  );

  const switchEmployee = useCallback(
    async (employeeId: string) => {
      deliveredIdsRef.current.clear();
      setActiveAlerts([]);
      await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "switch_employee", employeeId }),
      });
      await refresh();
    },
    [refresh]
  );

  const setDemoClock = useCallback(
    async (preset: string) => {
      await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_demo_clock", preset }),
      });
      await refresh();
    },
    [refresh]
  );

  const resetDemo = useCallback(async () => {
    deliveredIdsRef.current.clear();
    setActiveAlerts([]);
    await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reset_demo" }),
    });
    await refresh();
  }, [refresh]);

  return (
    <HuddlePilotContext.Provider
      value={{
        state,
        loading,
        activeAlerts,
        lastSpokenText,
        ttsNotice,
        refresh,
        speak,
        announceReminders,
        dismissAlert,
        snoozeAlert,
        triggerTestReminder,
        switchEmployee,
        setDemoClock,
        resetDemo,
      }}
    >
      {children}
    </HuddlePilotContext.Provider>
  );
}
