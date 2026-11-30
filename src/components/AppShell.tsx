"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Mic,
  CheckSquare,
  CalendarClock,
  Calendar,
  Users,
  Settings,
  Bell,
  Volume2,
  Clock,
  RotateCcw,
  X,
  AlarmClock,
  Menu,
} from "lucide-react";
import { useHuddlePilot } from "./HuddlePilotProvider";
import { VoiceAssistantModal } from "./VoiceAssistantModal";


const NAV_ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/meetings", label: "Meetings", icon: Mic },
  { href: "/tasks", label: "My Tasks", icon: CheckSquare },
  { href: "/planner", label: "My Planner", icon: CalendarClock },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/employees", label: "Employees", icon: Users },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    state,
    activeAlerts,
    ttsNotice,
    speak,
    dismissAlert,
    snoozeAlert,
    triggerTestReminder,
    switchEmployee,
    setDemoClock,
    resetDemo,
  } = useHuddlePilot();

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [demoControlsOpen, setDemoControlsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Real-time clock that updates every second
  const [realTime, setRealTime] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => setRealTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const tz = state?.settings?.timezone || "Asia/Kolkata";
  const realFormatted = realTime.toLocaleTimeString("en-IN", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const realDay = realTime.toLocaleDateString("en-IN", {
    timeZone: tz,
    weekday: "short",
  });

  const pendingHistoryCount =
    state?.reminderHistory.filter((r) => r.status === "pending" || r.status === "snoozed")
      .length ?? 0;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop Compact Sidebar */}
      <aside className="hidden md:flex md:w-60 md:flex-col md:fixed md:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800">
        <div className="flex h-16 items-center gap-2.5 px-5 border-b border-slate-800">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 font-bold text-white text-sm">
            HP
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-white">HuddlePilot</p>
            <p className="text-[11px] text-slate-400">Voice Workplace Agent</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-sky-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Active Employee & Quick Login Switcher */}
        {state && (
          <div className="border-t border-slate-800 p-4 space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold text-white">
                {state.activeEmployee.avatarInitials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-white">
                  {state.activeEmployee.name}
                </p>
                <p className="truncate text-[11px] text-slate-400">
                  {state.activeEmployee.jobTitle}
                </p>
              </div>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                Switch Account (Demo)
              </label>
              <select
                value={state.activeEmployee.id}
                onChange={(e) => switchEmployee(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
              >
                {state.employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.role === "employee" ? "Employee" : "Lead"})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col md:pl-60 min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileNavOpen(!mobileNavOpen)}
              className="md:hidden rounded-lg border border-slate-200 p-2 text-slate-700"
              aria-label="Toggle navigation"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  state?.integrations.mode === "demo"
                    ? "bg-amber-50 text-amber-800 border border-amber-200"
                    : "bg-emerald-50 text-emerald-800 border border-emerald-200"
                }`}
              >
                {state?.integrations.mode === "demo" ? "Demo Mode" : "Supabase Live"}
              </span>

              {state && (
                <button
                  onClick={() => setDemoControlsOpen(!demoControlsOpen)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  title="Current time & demo controls"
                >
                  <Clock className="h-3.5 w-3.5 text-sky-700" />
                  <span>
                    {realDay} {realFormatted}
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setAssistantOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Mic className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Voice Assistant</span>
            </button>

            <button
              onClick={() => setRemindersOpen(true)}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Bell className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reminders</span>
              {(activeAlerts.length > 0 || pendingHistoryCount > 0) && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-600 px-1 text-[10px] font-semibold text-white">
                  {activeAlerts.length || pendingHistoryCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Mobile Nav Drawer */}
        {mobileNavOpen && (
          <div className="md:hidden border-b border-slate-200 bg-slate-900 px-3 py-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium ${
                    active ? "bg-sky-600 text-white" : "text-slate-300"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        )}

        {/* Controllable Demo Clock & Judge Trigger Bar */}
        {demoControlsOpen && (
          <div className="border-b border-slate-200 bg-slate-100 px-4 sm:px-6 py-3">
            <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Demo Clock:</span>
                {[
                  { id: "tuesday_0915", label: "Tue 9:15 AM" },
                  { id: "tuesday_1445", label: "Tue 2:45 PM (Meeting in 15m)" },
                  { id: "tuesday_1600", label: "Tue 4:00 PM (1h EOD)" },
                  { id: "friday_0915", label: "Fri 9:15 AM (Weekly Check)" },
                  { id: "friday_1635", label: "Fri 4:35 PM (Pre-Logout)" },
                  { id: "live", label: "Real Clock" },
                ].map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setDemoClock(p.id)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-sky-500 hover:text-sky-700"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-700">Voice Triggers:</span>
                <button
                  onClick={() => triggerTestReminder("eod_4pm")}
                  className="rounded-md bg-sky-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-800"
                >
                  Test 4 PM Voice
                </button>
                <button
                  onClick={() => triggerTestReminder("upcoming_meeting")}
                  className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-900"
                >
                  Test Meeting Alert
                </button>
                <button
                  onClick={() => triggerTestReminder("friday_morning")}
                  className="rounded-md bg-slate-800 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-900"
                >
                  Test Friday Summary
                </button>
                <button
                  onClick={resetDemo}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-red-50 hover:text-red-700"
                >
                  <RotateCcw className="h-3 w-3" /> Reset Demo
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Active Spoken Reminder Banner */}
        {activeAlerts.length > 0 && (
          <div className="border-b border-sky-200 bg-sky-50 px-4 sm:px-6 py-3">
            <div className="mx-auto max-w-6xl space-y-2">
              {activeAlerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-sky-200 bg-white px-4 py-3 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <Volume2 className="h-5 w-5 shrink-0 text-sky-700 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">
                        {alert.title}
                      </p>
                      <p className="text-sm text-slate-800 mt-0.5">{alert.message}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() =>
                        speak(alert.message, alert.language || state?.settings.preferredLanguage)
                      }
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Volume2 className="h-3.5 w-3.5" /> Speak
                    </button>
                    <button
                      onClick={() => snoozeAlert(alert.id, 10)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <AlarmClock className="h-3.5 w-3.5" /> Snooze 10m
                    </button>
                    <button
                      onClick={() => dismissAlert(alert.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {ttsNotice && (
              <div className="mx-auto max-w-6xl mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {ttsNotice}
              </div>
            )}
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      {/* Voice Assistant Drawer */}
      <VoiceAssistantModal
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
      />

      {/* Reminder History Panel */}
      {remindersOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl border-l border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-5 py-4 text-white">
              <div>
                <h2 className="text-sm font-semibold">Voice Reminder Center</h2>
                <p className="text-xs text-slate-300">
                  Stored reminders & spoken notification log
                </p>
              </div>
              <button
                onClick={() => setRemindersOpen(false)}
                className="rounded-md p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap gap-2">
              <button
                onClick={() => triggerTestReminder("eod_4pm")}
                className="rounded-md bg-sky-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-800"
              >
                Simulate 4:00 PM Check
              </button>
              <button
                onClick={() => triggerTestReminder("upcoming_meeting")}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Meeting Reminder
              </button>
              <button
                onClick={() => triggerTestReminder("friday_morning")}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Friday Check
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {state?.reminderHistory.length === 0 && (
                <p className="text-sm text-slate-500">No reminders recorded yet.</p>
              )}
              {state?.reminderHistory.map((rem) => (
                <div
                  key={rem.id}
                  className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{rem.title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium uppercase ${
                        rem.status === "delivered"
                          ? "bg-emerald-50 text-emerald-700"
                          : rem.status === "dismissed"
                            ? "bg-slate-100 text-slate-500"
                            : "bg-sky-50 text-sky-700"
                      }`}
                    >
                      {rem.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{rem.message}</p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-400">
                      {new Date(rem.dueAt).toLocaleString()}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          speak(rem.message, rem.language || state?.settings.preferredLanguage)
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900"
                      >
                        <Volume2 className="h-3.5 w-3.5" /> Speak
                      </button>
                      {rem.status !== "dismissed" && (
                        <button
                          onClick={() => snoozeAlert(rem.id, 10)}
                          className="text-xs text-slate-500 hover:text-slate-800"
                        >
                          Snooze
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
