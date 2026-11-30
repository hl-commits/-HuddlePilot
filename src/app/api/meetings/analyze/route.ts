import { NextResponse } from "next/server";
import { DEFAULT_TIMEZONE, getEffectiveNow, getZonedParts } from "@/lib/date";
import { analyzeMeetingTranscript } from "@/lib/intelligence";
import { mutateStore, readStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json();
  const meetingId = String(body.meetingId || "");
  if (!meetingId) {
    return NextResponse.json({ error: "meetingId is required." }, { status: 400 });
  }

  const store = readStore();
  const meeting = store.meetings.find((m) => m.id === meetingId);
  if (!meeting) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }

  const speakerMappings: Record<string, string> =
    body.speakerMappings && typeof body.speakerMappings === "object"
      ? body.speakerMappings
      : meeting.speakerMappings;

  const segments = Array.isArray(body.segments) ? body.segments : meeting.transcriptSegments;
  const activeEmp = store.employees.find((e) => e.id === store.activeEmployeeId);
  const tz = (activeEmp && store.settings[activeEmp.id]?.timezone) || DEFAULT_TIMEZONE;
  const baseDateStr = getZonedParts(getEffectiveNow(store.simulatedNowIso), tz).dateStr;

  const analysis = await analyzeMeetingTranscript({
    segments,
    speakerMappings,
    employees: store.employees,
    baseDateStr,
  });

  const updated = mutateStore((s) => {
    const target = s.meetings.find((m) => m.id === meetingId);
    if (!target) return null;
    target.speakerMappings = speakerMappings;
    target.transcriptSegments = segments;
    target.analysis = analysis;
    if (target.status !== "confirmed") {
      target.status = "analyzed";
    }
    return target;
  });

  return NextResponse.json({ meeting: updated, analysis });
}
