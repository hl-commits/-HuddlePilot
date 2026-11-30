import { NextResponse } from "next/server";
import { transcribeSpeechCommandAudio } from "@/lib/intelligence";
import { validateAudioPayload } from "@/lib/meetingRecorder";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const audioFile = formData.get("audio") as File | null;
    const languageHint = String(formData.get("languageHint") || "auto");

    if (!audioFile) {
      return NextResponse.json({ error: "Audio clip is required." }, { status: 400 });
    }

    const validation = validateAudioPayload({
      size: audioFile.size,
      mimeType: audioFile.type,
      isLiveRecording: true,
    });
    if (!validation.valid) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const buf = Buffer.from(await audioFile.arrayBuffer());
    const result = await transcribeSpeechCommandAudio({
      audioBuffer: buf,
      mimeType: audioFile.type || "audio/webm",
      languageHint,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not transcribe multilingual voice command.",
      },
      { status: 422 }
    );
  }
}
