import { NextResponse } from "next/server";
import { getEffectiveNow } from "@/lib/date";
import { DEMO_MEETING_SAMPLES, transcribeAudioWithDeepgram } from "@/lib/intelligence";
import { validateAudioPayload } from "@/lib/meetingRecorder";
import { mutateStore } from "@/lib/store";
import type {
  Meeting,
  MeetingPlatform,
  MeetingRecordingMode,
  TranscriptSegment,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";

  // Case 1: JSON payload (Demo Sample or browser SpeechRecognition live transcript)
  if (contentType.includes("application/json")) {
    const body = await request.json();
    if (!body.consentObtained) {
      return NextResponse.json(
        { error: "Participant consent is required before recording or processing a meeting." },
        { status: 400 }
      );
    }

    if (body.sampleId) {
      const sample = DEMO_MEETING_SAMPLES.find((s) => s.id === body.sampleId);
      if (!sample) {
        return NextResponse.json({ error: "Demo sample not found." }, { status: 404 });
      }
      const meeting = mutateStore((store) => {
        const now = getEffectiveNow(store.simulatedNowIso);
        const m: Meeting = {
          id: `mtg-${Date.now()}`,
          title: String(body.title || sample.title),
          organizerEmployeeId: store.activeEmployeeId,
          recordedAt: now.toISOString(),
          durationSeconds: sample.segments.at(-1)?.endSec ?? 45,
          consentObtained: true,
          sourceMode: "demo_sample",
          recordingMode: "offline_mic",
          meetingPlatform: "demo",
          languageMode: sample.languageMode,
          transcriptProvider: "demo_sample",
          transcriptSegments: sample.segments,
          speakerMappings: { ...sample.suggestedMappings },
          analysis: null,
          status: "transcribed",
        };
        store.meetings.unshift(m);
        return m;
      });
      return NextResponse.json({ meeting });
    }

    // Browser speech recognition or manual transcript
    const rawSegments = Array.isArray(body.segments) ? body.segments : [];
    const segments: TranscriptSegment[] = rawSegments
      .filter((s: { text?: string }) => typeof s.text === "string" && s.text.trim())
      .map((s: { speakerLabel?: string; startSec?: number; endSec?: number; text: string; language?: string }, idx: number) => ({
        id: `seg-${idx + 1}`,
        speakerLabel: s.speakerLabel || "Speaker 0",
        startSec: Number(s.startSec || idx * 6),
        endSec: Number(s.endSec || (idx + 1) * 6),
        text: s.text.trim(),
        language: s.language || body.languageMode || "en-IN",
      }));

    if (segments.length === 0) {
      return NextResponse.json(
        {
          error:
            "No spoken transcript was captured and Deepgram is not configured. Please allow microphone/speech capture, upload audio with DEEPGRAM_API_KEY configured, or load a labeled Demo Sample.",
          requiresConfigurationOrSpeech: true,
        },
        { status: 422 }
      );
    }

    const meeting = mutateStore((store) => {
      const now = getEffectiveNow(store.simulatedNowIso);
      const m: Meeting = {
        id: `mtg-${Date.now()}`,
        title: String(body.title || "Workplace Meeting"),
        organizerEmployeeId: store.activeEmployeeId,
        recordedAt: now.toISOString(),
        durationSeconds: Math.max(1, Number(body.durationSeconds || 30)),
        consentObtained: true,
        sourceMode: body.sourceMode === "uploaded_audio" ? "uploaded_audio" : "live_recording",
        languageMode: String(body.languageMode || "en-IN"),
        transcriptProvider: body.provider === "manual" ? "manual" : "browser_speech",
        transcriptSegments: segments,
        speakerMappings: {},
        analysis: null,
        status: "transcribed",
      };
      store.meetings.unshift(m);
      return m;
    });

    return NextResponse.json({ meeting });
  }

  // Case 2: Multipart audio upload / live MediaRecorder blob
  const formData = await request.formData();
  const consent = formData.get("consentObtained") === "true";
  if (!consent) {
    return NextResponse.json(
      { error: "Participant consent must be confirmed before processing meeting audio." },
      { status: 400 }
    );
  }

  const audioFile = formData.get("audio") as File | null;
  const title = String(formData.get("title") || "Recorded Workplace Meeting").slice(0, 140);
  const languageMode = String(formData.get("languageMode") || "auto");
  const durationSeconds = Math.max(1, Number(formData.get("durationSeconds") || 30));
  const sourceMode =
    formData.get("sourceMode") === "uploaded_audio" ? "uploaded_audio" : "live_recording";
  const rawRecMode = String(formData.get("recordingMode") || "offline_mic");
  const recordingMode: MeetingRecordingMode =
    rawRecMode === "online_tab" ? "online_tab" : "offline_mic";
  const rawPlatform = String(formData.get("meetingPlatform") || "");
  const validPlatforms: MeetingPlatform[] = [
    "in_person",
    "google_meet",
    "microsoft_teams",
    "zoom",
    "upload",
    "demo",
  ];
  const meetingPlatform: MeetingPlatform = validPlatforms.includes(rawPlatform as MeetingPlatform)
    ? (rawPlatform as MeetingPlatform)
    : sourceMode === "uploaded_audio"
      ? "upload"
      : "in_person";
  const includedMicInOnline = formData.get("includedMicInOnline") === "true";
  const browserFallbackRaw = String(formData.get("browserTranscriptJson") || "[]");

  let browserFallback: TranscriptSegment[] = [];
  try {
    const parsed = JSON.parse(browserFallbackRaw);
    if (Array.isArray(parsed)) browserFallback = parsed;
  } catch {
    browserFallback = [];
  }

  if (audioFile) {
    const validation = validateAudioPayload({
      size: audioFile.size,
      mimeType: audioFile.type,
      isLiveRecording: sourceMode === "live_recording",
    });
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error },
        { status: audioFile.size > 50 * 1024 * 1024 ? 413 : 400 }
      );
    }
  }

  // Try Deepgram when configured and audio is present
  if (process.env.DEEPGRAM_API_KEY && audioFile && audioFile.size > 0) {
    let buffer: Buffer | null = null;
    try {
      const arrayBuf = await audioFile.arrayBuffer();
      buffer = Buffer.from(arrayBuf);
      const dg = await transcribeAudioWithDeepgram({
        audioBuffer: buffer,
        mimeType: audioFile.type || "audio/webm",
        languageHint: languageMode,
      });

      if (dg.segments.length === 0) {
        return NextResponse.json(
          {
            error:
              "Deepgram returned an empty transcript. Ensure meeting audio was audible and Share tab audio was enabled.",
          },
          { status: 422 }
        );
      }

      const meeting = mutateStore((store) => {
        const now = getEffectiveNow(store.simulatedNowIso);
        const m: Meeting = {
          id: `mtg-${Date.now()}`,
          title,
          organizerEmployeeId: store.activeEmployeeId,
          recordedAt: now.toISOString(),
          durationSeconds,
          consentObtained: true,
          sourceMode,
          recordingMode,
          meetingPlatform,
          includedMicInOnline: recordingMode === "online_tab" ? includedMicInOnline : undefined,
          languageMode: dg.detectedLanguage,
          transcriptProvider: "deepgram",
          transcriptSegments: dg.segments,
          speakerMappings: {},
          analysis: null,
          status: "transcribed",
        };
        store.meetings.unshift(m);
        return m;
      });
      return NextResponse.json({ meeting });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Deepgram transcription failed.";
      const isTimeout = /timed out/i.test(msg);
      return NextResponse.json({ error: msg }, { status: isTimeout ? 504 : 502 });
    } finally {
      // Clear reference to temporary audio buffer immediately after processing
      buffer = null;
    }
  }

  // Only allow browser SpeechRecognition fallback for offline microphone mode (not online tab capture)
  if (recordingMode !== "online_tab" && browserFallback.length > 0) {
    const meeting = mutateStore((store) => {
      const now = getEffectiveNow(store.simulatedNowIso);
      const m: Meeting = {
        id: `mtg-${Date.now()}`,
        title,
        organizerEmployeeId: store.activeEmployeeId,
        recordedAt: now.toISOString(),
        durationSeconds,
        consentObtained: true,
        sourceMode,
        recordingMode,
        meetingPlatform,
        languageMode,
        transcriptProvider: "browser_speech",
        transcriptSegments: browserFallback,
        speakerMappings: {},
        analysis: null,
        status: "transcribed",
      };
      store.meetings.unshift(m);
      return m;
    });
    return NextResponse.json({ meeting });
  }

  // Never fabricate a transcript when audio has no STT service or captured speech!
  const missingMsg =
    recordingMode === "online_tab"
      ? "Online meeting tab audio was recorded, but DEEPGRAM_API_KEY is not configured on the server. Add DEEPGRAM_API_KEY in .env.local to transcribe and diarize online meeting audio, or test the intelligence pipeline using a Demo Sample."
      : "Audio recorded/uploaded, but DEEPGRAM_API_KEY is not configured and no browser speech recognition text was captured. Add DEEPGRAM_API_KEY in .env.local for server-side diarized audio transcription, use Chrome live speech capture, or test with a labeled Demo Sample.";

  return NextResponse.json(
    {
      error: missingMsg,
      deepgramNotConfigured: true,
    },
    { status: 422 }
  );
}
