"use client";

import React, { useEffect, useState } from "react";
import {
  Settings as SettingsIcon,
  Volume2,
  Bell,
  CheckCircle2,
} from "lucide-react";
import { useHuddlePilot } from "@/components/HuddlePilotProvider";
import type { EmployeeSettings, SupportedLanguage } from "@/lib/types";

const WEEKDAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 0, label: "Sun" },
];

export default function SettingsPage() {
  const { state, loading, refresh, announceReminders, ttsNotice } = useHuddlePilot();
  const [form, setForm] = useState<EmployeeSettings | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>("default");

  useEffect(() => {
    if (state?.settings) {
      setForm(state.settings);
    }
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    }
  }, [state?.settings]);

  if (loading || !state || !form) {
    return <div className="py-12 text-sm text-slate-500">Loading settings...</div>;
  }

  const toggleDay = (dayId: number) => {
    const exists = form.workingDays.includes(dayId);
    const next = exists
      ? form.workingDays.filter((d) => d !== dayId)
      : [...form.workingDays, dayId];
    setForm({ ...form, workingDays: next });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      setSavedNotice("Settings saved. Planner and reminder schedule updated.");
      await refresh();
    }
  };

  const requestNotificationPermission = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
  };

  const testLocalizedReminder = async () => {
    setSavedNotice(null);
    const res = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "trigger_test",
        triggerType: "deadline",
        language: form.preferredLanguage,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data.reminder) {
        await announceReminders([data.reminder]);
      }
      await refresh();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Workspace & Voice Settings</h1>
        <p className="text-sm text-slate-500">
          Configure working hours, timezone, language, and spoken reminder preferences for{" "}
          {state.activeEmployee.name}.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-6"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <SettingsIcon className="h-4 w-4 text-sky-700" />
          <h2 className="text-sm font-semibold text-slate-900">
            Working Hours & Schedule Defaults
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Workday Start
            </label>
            <input
              type="time"
              value={form.workdayStart}
              onChange={(e) => setForm({ ...form, workdayStart: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Workday End
            </label>
            <input
              type="time"
              value={form.workdayEnd}
              onChange={(e) => setForm({ ...form, workdayEnd: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Timezone
            </label>
            <select
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="America/New_York">America/New_York</option>
              <option value="Europe/London">Europe/London</option>
              <option value="Asia/Singapore">Asia/Singapore</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-2">
            Working Days
          </label>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d) => {
              const active = form.workingDays.includes(d.id);
              return (
                <button
                  type="button"
                  key={d.id}
                  onClick={() => toggleDay(d.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    active
                      ? "border-sky-700 bg-sky-700 text-white"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">
            Voice Reminders & Language
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Preferred Language
              </label>
              <select
                value={form.preferredLanguage}
                onChange={(e) =>
                  setForm({
                    ...form,
                    preferredLanguage: e.target.value as SupportedLanguage,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="en-IN">English (en-IN)</option>
                <option value="kn-IN">Kannada (kn-IN)</option>
                <option value="hi-IN">Hindi (hi-IN)</option>
                <option value="ta-IN">Tamil (ta-IN)</option>
                <option value="te-IN">Telugu (te-IN)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Meeting Advance Reminder
              </label>
              <select
                value={form.meetingReminderAdvanceMinutes}
                onChange={(e) =>
                  setForm({
                    ...form,
                    meetingReminderAdvanceMinutes: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value={10}>10 minutes before</option>
                <option value={15}>15 minutes before</option>
                <option value={30}>30 minutes before</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Voice Volume ({Math.round(form.reminderVolume * 100)}%)
              </label>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={form.reminderVolume}
                onChange={(e) =>
                  setForm({ ...form, reminderVolume: Number(e.target.value) })
                }
                className="w-full mt-2"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.spokenRemindersEnabled}
                onChange={(e) =>
                  setForm({ ...form, spokenRemindersEnabled: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300 text-sky-700"
              />
              Enable spoken voice reminders (Browser SpeechSynthesis)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.motivationalMessagesEnabled}
                onChange={(e) =>
                  setForm({ ...form, motivationalMessagesEnabled: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300 text-sky-700"
              />
              Enable occasional motivational messages (never interrupts meetings)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.browserNotificationsEnabled}
                onChange={(e) =>
                  setForm({ ...form, browserNotificationsEnabled: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300 text-sky-700"
              />
              Enable browser desktop notifications (Current permission: {notifPerm})
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={testLocalizedReminder}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Volume2 className="h-3.5 w-3.5" /> Test Spoken Reminder ({form.preferredLanguage})
            </button>
            <button
              type="button"
              onClick={requestNotificationPermission}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Bell className="h-3.5 w-3.5" /> Request Notification Permission
            </button>
          </div>

          <button
            type="submit"
            className="rounded-lg bg-sky-700 px-5 py-2 text-xs font-medium text-white hover:bg-sky-800"
          >
            Save Settings
          </button>
        </div>

        {savedNotice && (
          <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
            <CheckCircle2 className="h-4 w-4" />
            <span>{savedNotice}</span>
          </div>
        )}
        {ttsNotice && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            {ttsNotice}
          </div>
        )}
      </form>

      {/* Integration Status & Honest Browser Limitations */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Configured Integrations</h3>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                state.integrations.googleConnected
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "bg-slate-100 text-slate-600 border border-slate-200"
              }`}
            >
              {state.integrations.googleAuthMode === "service_account"
                ? "Service Account Active"
                : state.integrations.googleAuthMode === "oauth"
                  ? "OAuth Active"
                  : "Google Not Configured"}
            </span>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-600">
            <li>
              • Google Calendar:{" "}
              <strong>
                {state.integrations.googleCalendarConnected
                  ? state.integrations.googleServiceAccountEmail
                    ? `Connected via Service Account (${state.integrations.googleServiceAccountEmail})`
                    : "Connected"
                  : state.integrations.googleConnected
                    ? "Auth Ready (set GOOGLE_CALENDAR_ID)"
                    : "Not Configured (Optional)"}
              </strong>
            </li>
            <li>
              • Google Docs (Drive Folder):{" "}
              <strong>
                {state.integrations.googleConnected && state.integrations.googleDocsConfigured
                  ? "Connected"
                  : state.integrations.googleConnected
                    ? "Auth Ready (set GOOGLE_DOCS_FOLDER_ID)"
                    : "Not Configured (Optional)"}
              </strong>
            </li>
            <li>
              • Google Sheets:{" "}
              <strong>
                {state.integrations.googleConnected && state.integrations.googleSpreadsheetConfigured
                  ? "Connected"
                  : state.integrations.googleConnected
                    ? "Auth Ready (set GOOGLE_SHEETS_SPREADSHEET_ID)"
                    : "Not Configured (Optional)"}
              </strong>
            </li>
            <li>
              • Database:{" "}
              <strong>
                {state.integrations.mode === "supabase"
                  ? "Supabase PostgreSQL Live"
                  : state.integrations.supabaseConfigured
                    ? "Local JSON Store (Demo Mode — Supabase schema configured)"
                    : "Demo Mode (Local JSON Persistence)"}
              </strong>
            </li>
            <li>
              • Speech-to-Text:{" "}
              <strong>
                {state.integrations.deepgramConfigured
                  ? "Deepgram Nova-3 Diarized STT Connected"
                  : "Deepgram Not Configured (Using Browser Speech / Gemini / Demo Samples)"}
              </strong>
            </li>
            <li>
              • AI Analyzer:{" "}
              <strong>
                {state.integrations.llmProvider === "demo_local"
                  ? "Local Deterministic Multilingual Analyzer (Demo Mode)"
                  : `${state.integrations.llmProvider.toUpperCase()} Connected`}
              </strong>
            </li>
          </ul>
        </div>

      </div>
    </div>
  );
}
