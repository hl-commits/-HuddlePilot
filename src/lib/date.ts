/**
 * Date, timezone, and working-week utilities for HuddlePilot.
 * Uses Asia/Kolkata as the initial default timezone.
 */

export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export function getEffectiveNow(simulatedNowIso?: string | null): Date {
  if (simulatedNowIso) {
    const parsed = new Date(simulatedNowIso);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

export function getZonedParts(date: Date, timeZone = DEFAULT_TIMEZONE): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekdayIndex: number; // 0=Sun..6=Sat
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
} {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  let hour = Number(map.hour);
  if (hour === 24) hour = 0;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const weekdayIndex = weekdayMap[map.weekday] ?? date.getDay();
  const dateStr = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const timeStr = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  return { year, month, day, hour, minute, second, weekdayIndex, dateStr, timeStr };
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function minutesToHHmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTime12h(hhmm: string): string {
  const [hRaw, mRaw] = hhmm.split(":").map(Number);
  const h = Number.isNaN(hRaw) ? 9 : hRaw;
  const m = Number.isNaN(mRaw) ? 0 : mRaw;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function getMondayOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  // If Sunday (0), show the upcoming Monday or current week's Monday?
  // For workplace Mon-Fri planning: on Sat/Sun show next Monday if Sunday or current week's Monday?
  // Standard: Monday of the week containing `dateStr` (Sun -> -6 or +1; let's use ISO week Monday so Mon=0, Tue=-1..Sun=-6,
  // OR if weekend, let's check: if today is Sunday Nov 29, 2026, ISO Monday is Nov 23, while upcoming workweek is Nov 30.
  // Actually, if Sat/Sun, showing the upcoming Mon-Fri workweek OR current week? Let's provide `getPlanningWeekMonday`:
  // Mon-Fri -> that week's Monday; Sat/Sun -> upcoming Monday! That way a weekend demo immediately shows a clean Mon-Fri schedule!)
  if (day === 6) {
    dt.setUTCDate(dt.getUTCDate() + 2);
  } else if (day === 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
  } else {
    dt.setUTCDate(dt.getUTCDate() - (day - 1));
  }
  return dt.toISOString().slice(0, 10);
}

export function getDayLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dt.getUTCDay()];
}

export function getWeekdayIndex(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCDay();
}

export function resolveNamedWeekdayDate(
  weekdayName: string,
  baseDateStr: string
): string | null {
  const map: Record<string, number> = {
    sunday: 0,
    sun: 0,
    monday: 1,
    mon: 1,
    tuesday: 2,
    tue: 2,
    tues: 2,
    wednesday: 3,
    wed: 3,
    thursday: 4,
    thu: 4,
    thur: 4,
    thurs: 4,
    friday: 5,
    fri: 5,
    saturday: 6,
    sat: 6,
  };
  const key = weekdayName.trim().toLowerCase();
  if (key === "today") return baseDateStr;
  if (key === "tomorrow") return addDaysToDateStr(baseDateStr, 1);
  const target = map[key];
  if (target === undefined) return null;
  const monday = getMondayOfWeek(baseDateStr);
  // Return day within the planning week (Mon=1..Fri=5)
  const offset = target === 0 ? 6 : target - 1;
  return addDaysToDateStr(monday, offset);
}

export function buildZonedIso(dateStr: string, timeStr: string, timeZone = DEFAULT_TIMEZONE): string {
  // Construct approximate ISO by computing timezone offset at that date
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  // India Standard Time is +05:30; for arbitrary IANA TZ, compute offset cleanly via Intl
  const utcGuess = new Date(Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0));
  const zoned = getZonedParts(utcGuess, timeZone);
  const zonedAsUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, 0);
  const targetAsUtc = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0);
  const diffMs = targetAsUtc - zonedAsUtc;
  return new Date(utcGuess.getTime() + diffMs).toISOString();
}
