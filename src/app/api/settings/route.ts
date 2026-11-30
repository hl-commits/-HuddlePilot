import { NextResponse } from "next/server";
import { createDefaultSettings, mutateStore, readStore } from "@/lib/store";
import type { SupportedLanguage } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = readStore();
  const settings =
    store.settings[store.activeEmployeeId] ?? createDefaultSettings(store.activeEmployeeId);
  return NextResponse.json({ settings });
}

export async function PATCH(request: Request) {
  const body = await request.json();

  const updated = mutateStore((store) => {
    const empId = String(body.employeeId || store.activeEmployeeId);
    const current = store.settings[empId] ?? createDefaultSettings(empId);

    const validLangs: SupportedLanguage[] = ["en-IN", "kn-IN", "hi-IN", "ta-IN", "te-IN"];
    const next = {
      ...current,
      workdayStart:
        typeof body.workdayStart === "string" && /^\d{2}:\d{2}$/.test(body.workdayStart)
          ? body.workdayStart
          : current.workdayStart,
      workdayEnd:
        typeof body.workdayEnd === "string" && /^\d{2}:\d{2}$/.test(body.workdayEnd)
          ? body.workdayEnd
          : current.workdayEnd,
      workingDays: Array.isArray(body.workingDays)
        ? body.workingDays.map(Number).filter((n: number) => n >= 0 && n <= 6)
        : current.workingDays,
      timezone:
        typeof body.timezone === "string" && body.timezone.trim()
          ? body.timezone.trim()
          : current.timezone,
      preferredLanguage: validLangs.includes(body.preferredLanguage)
        ? body.preferredLanguage
        : current.preferredLanguage,
      spokenRemindersEnabled:
        typeof body.spokenRemindersEnabled === "boolean"
          ? body.spokenRemindersEnabled
          : current.spokenRemindersEnabled,
      reminderVolume:
        typeof body.reminderVolume === "number"
          ? Math.max(0, Math.min(1, body.reminderVolume))
          : current.reminderVolume,
      meetingReminderAdvanceMinutes:
        typeof body.meetingReminderAdvanceMinutes === "number"
          ? Math.max(5, Math.min(120, body.meetingReminderAdvanceMinutes))
          : current.meetingReminderAdvanceMinutes,
      motivationalMessagesEnabled:
        typeof body.motivationalMessagesEnabled === "boolean"
          ? body.motivationalMessagesEnabled
          : current.motivationalMessagesEnabled,
      browserNotificationsEnabled:
        typeof body.browserNotificationsEnabled === "boolean"
          ? body.browserNotificationsEnabled
          : current.browserNotificationsEnabled,
    };

    store.settings[empId] = next;
    return next;
  });

  return NextResponse.json({ settings: updated });
}
