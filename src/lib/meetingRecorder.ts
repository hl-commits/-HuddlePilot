import type { MeetingPlatform } from "./types";

export type OnlinePlatform = "google_meet" | "microsoft_teams" | "zoom";

export interface PlatformGuide {
  id: OnlinePlatform;
  name: string;
  instruction: string;
  desktopLimitation: string | null;
}

export const ONLINE_PLATFORM_GUIDES: Record<OnlinePlatform, PlatformGuide> = {
  google_meet: {
    id: "google_meet",
    name: "Google Meet",
    instruction:
      "Open your Google Meet meeting in Chrome, return to HuddlePilot, click Start Recording, select the Google Meet tab, and enable Share tab audio.",
    desktopLimitation: null,
  },
  microsoft_teams: {
    id: "microsoft_teams",
    name: "Microsoft Teams",
    instruction:
      "Open your Microsoft Teams meeting in Chrome, return to HuddlePilot, click Start Recording, select the Microsoft Teams tab, and enable Share tab audio.",
    desktopLimitation:
      "Browser tab capture applies to Microsoft Teams running in Chrome/Edge. If you are using the Microsoft Teams desktop app, direct app audio capture is not guaranteed—use Upload Existing Recording or Offline Microphone mode instead.",
  },
  zoom: {
    id: "zoom",
    name: "Zoom",
    instruction:
      "Open your Zoom meeting in Chrome (Zoom Web Client), return to HuddlePilot, click Start Recording, select the Zoom tab, and enable Share tab audio.",
    desktopLimitation:
      "Browser tab capture applies to Zoom running in a browser tab. If you are using the Zoom desktop app, direct app audio capture is not guaranteed—use Upload Existing Recording or Offline Microphone mode instead.",
  },
};

export const SUPPORTED_AUDIO_MIME_PREFIXES = [
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/x-m4a",
  "audio/m4a",
  "audio/aac",
  "audio/flac",
  "video/webm",
];

export const MAX_MEETING_AUDIO_BYTES = 50 * 1024 * 1024; // 50 MB
export const MIN_LIVE_RECORDING_BYTES = 256;

export function normalizeMimeType(rawMime?: string | null): string {
  if (!rawMime) return "audio/webm";
  return rawMime.split(";")[0].trim().toLowerCase() || "audio/webm";
}

export function isSupportedAudioMimeType(rawMime?: string | null): boolean {
  if (!rawMime) return true; // allow fallback when browser omits mime
  const normalized = normalizeMimeType(rawMime);
  return SUPPORTED_AUDIO_MIME_PREFIXES.some((prefix) => normalized === prefix);
}

export function validateAudioPayload(params: {
  size: number;
  mimeType?: string | null;
  isLiveRecording?: boolean;
}): { valid: boolean; error?: string } {
  const { size, mimeType, isLiveRecording } = params;
  if (!Number.isFinite(size) || size <= 0) {
    return {
      valid: false,
      error: "Recorded audio is empty. Please record at least a few seconds before stopping.",
    };
  }
  if (isLiveRecording && size < MIN_LIVE_RECORDING_BYTES) {
    return {
      valid: false,
      error: "Recording was too short or empty. No usable meeting audio was captured.",
    };
  }
  if (size > MAX_MEETING_AUDIO_BYTES) {
    return {
      valid: false,
      error: `Audio file exceeds the ${Math.round(
        MAX_MEETING_AUDIO_BYTES / (1024 * 1024)
      )} MB upload limit. Please upload a shorter or compressed recording.`,
    };
  }
  if (mimeType && !isSupportedAudioMimeType(mimeType)) {
    return {
      valid: false,
      error: `Unsupported audio format "${mimeType}". Supported formats include WebM, WAV, MP3, M4A, OGG, and MP4 audio.`,
    };
  }
  return { valid: true };
}

export class CaptureError extends Error {
  code:
    | "unsupported_browser"
    | "mic_permission_denied"
    | "mic_unavailable"
    | "display_permission_denied"
    | "missing_tab_audio"
    | "recorder_init_failed";

  constructor(code: CaptureError["code"], message: string) {
    super(message);
    this.name = "CaptureError";
    this.code = code;
  }
}

export interface TrackLike {
  kind: string;
  stop: () => void;
  onended: (() => void) | null;
}

export interface MediaStreamLike {
  getAudioTracks: () => TrackLike[];
  getVideoTracks: () => TrackLike[];
  getTracks: () => TrackLike[];
}

export interface MediaDevicesLike {
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStreamLike>;
  getDisplayMedia?: (constraints: DisplayMediaStreamOptions) => Promise<MediaStreamLike>;
}

export interface AudioContextLike {
  state?: string;
  createMediaStreamSource: (stream: MediaStreamLike) => {
    connect: (dest: unknown) => void;
    disconnect?: () => void;
  };
  createMediaStreamDestination: () => {
    stream: MediaStreamLike;
  };
  close: () => Promise<void> | void;
}

export interface CaptureRuntimeEnv {
  mediaDevices?: MediaDevicesLike;
  hasMediaRecorder?: boolean;
  createAudioContext?: () => AudioContextLike;
  createMediaStream?: (tracks: TrackLike[]) => MediaStreamLike;
}

function getDefaultCaptureEnv(): CaptureRuntimeEnv {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const win = typeof window !== "undefined" ? window : undefined;
  const AudioCtx =
    win &&
    (win.AudioContext ||
      (win as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);

  return {
    mediaDevices: nav?.mediaDevices as unknown as MediaDevicesLike | undefined,
    hasMediaRecorder: typeof MediaRecorder !== "undefined",
    createAudioContext: AudioCtx
      ? () => new AudioCtx() as unknown as AudioContextLike
      : undefined,
    createMediaStream:
      typeof MediaStream !== "undefined"
        ? (tracks: TrackLike[]) =>
            new MediaStream(tracks as unknown as MediaStreamTrack[]) as unknown as MediaStreamLike
        : undefined,
  };
}

export function pickSupportedAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}

export function classifyMediaError(
  err: unknown,
  context: "mic" | "display"
): CaptureError {
  if (err instanceof CaptureError) return err;
  const name =
    err && typeof err === "object" && "name" in err
      ? String((err as { name?: string }).name)
      : "";

  if (context === "mic") {
    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
      return new CaptureError(
        "mic_permission_denied",
        "Microphone permission was denied. Allow microphone access in your browser settings or upload an existing recording."
      );
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return new CaptureError(
        "mic_unavailable",
        "No microphone was detected on this device. Connect a microphone or upload an existing audio file."
      );
    }
    return new CaptureError(
      "mic_unavailable",
      "Could not access the microphone. Check browser permissions or upload an audio recording instead."
    );
  }

  if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "AbortError") {
    return new CaptureError(
      "display_permission_denied",
      "Tab sharing was cancelled or permission was denied. Click Start Recording and select the meeting tab with Share tab audio enabled."
    );
  }
  return new CaptureError(
    "unsupported_browser",
    "Could not start browser tab audio capture. Use desktop Chrome or Edge, or upload an existing meeting recording."
  );
}

export interface AcquiredCaptureSession {
  recordingStream: MediaStreamLike;
  platform: MeetingPlatform;
  includedMic: boolean;
  micWarning: string | null;
  attachShareEndedListener: (cb: () => void) => void;
  cleanup: () => void;
}

/**
 * Acquires offline room microphone audio using getUserMedia.
 */
export async function acquireOfflineMicrophoneSession(
  env: CaptureRuntimeEnv = getDefaultCaptureEnv()
): Promise<AcquiredCaptureSession> {
  if (!env.hasMediaRecorder || !env.mediaDevices?.getUserMedia) {
    throw new CaptureError(
      "unsupported_browser",
      "Your browser does not support microphone audio recording (MediaRecorder / getUserMedia)."
    );
  }

  let micStream: MediaStreamLike;
  try {
    micStream = await env.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    throw classifyMediaError(err, "mic");
  }

  if (micStream.getAudioTracks().length === 0) {
    micStream.getTracks().forEach((t) => t.stop());
    throw new CaptureError(
      "mic_unavailable",
      "Microphone stream did not contain an audio track."
    );
  }

  return {
    recordingStream: micStream,
    platform: "in_person",
    includedMic: true,
    micWarning: null,
    attachShareEndedListener: () => {
      // Offline microphone has no tab share-ended event
    },
    cleanup: () => {
      micStream.getTracks().forEach((t) => t.stop());
    },
  };
}

/**
 * Acquires online meeting tab audio via getDisplayMedia({ video: true, audio: true }),
 * validates that tab audio exists (never falls back to mic if missing),
 * stops unnecessary video tracks, and optionally mixes user microphone via AudioContext.
 */
export async function acquireOnlineTabSession(params: {
  platform: OnlinePlatform;
  includeMic: boolean;
  env?: CaptureRuntimeEnv;
}): Promise<AcquiredCaptureSession> {
  const env = params.env ?? getDefaultCaptureEnv();

  if (!env.hasMediaRecorder || !env.mediaDevices?.getDisplayMedia) {
    throw new CaptureError(
      "unsupported_browser",
      "This browser does not support tab audio capture (getDisplayMedia). Use desktop Chrome or Edge, or upload an existing recording."
    );
  }

  let displayStream: MediaStreamLike;
  try {
    displayStream = await env.mediaDevices.getDisplayMedia({
      video: true,
      audio: true,
    });
  } catch (err) {
    throw classifyMediaError(err, "display");
  }

  const audioTracks = displayStream.getAudioTracks();
  if (audioTracks.length === 0) {
    displayStream.getTracks().forEach((t) => t.stop());
    throw new CaptureError(
      "missing_tab_audio",
      "Meeting audio was not detected. Please select the meeting tab and enable Share tab audio."
    );
  }

  // Stop unnecessary video tracks after validating the required audio track
  for (const vt of displayStream.getVideoTracks()) {
    vt.stop();
  }

  const tabAudioStream = env.createMediaStream
    ? env.createMediaStream(audioTracks)
    : displayStream;

  let micStream: MediaStreamLike | null = null;
  let audioCtx: AudioContextLike | null = null;
  let recordingStream: MediaStreamLike = tabAudioStream;
  let includedMic = false;
  let micWarning: string | null = null;

  if (params.includeMic) {
    if (!env.mediaDevices.getUserMedia || !env.createAudioContext) {
      micWarning =
        "Browser audio mixing or microphone access is unavailable; recording meeting tab audio only.";
    } else {
      try {
        micStream = await env.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        audioCtx = env.createAudioContext();
        const tabSource = audioCtx.createMediaStreamSource(tabAudioStream);
        const micSource = audioCtx.createMediaStreamSource(micStream);
        const destination = audioCtx.createMediaStreamDestination();

        // Connect only to MediaStreamAudioDestinationNode (not audioCtx.destination) to avoid echo/feedback
        tabSource.connect(destination);
        micSource.connect(destination);

        recordingStream = destination.stream;
        includedMic = true;
      } catch {
        micWarning =
          "Microphone permission was denied or unavailable; continuing with meeting tab audio only.";
      }
    }
  }

  return {
    recordingStream,
    platform: params.platform,
    includedMic,
    micWarning,
    attachShareEndedListener: (cb: () => void) => {
      for (const track of audioTracks) {
        track.onended = cb;
      }
    },
    cleanup: () => {
      for (const track of audioTracks) {
        track.onended = null;
      }
      displayStream.getTracks().forEach((t) => t.stop());
      tabAudioStream.getTracks().forEach((t) => t.stop());
      if (micStream) {
        micStream.getTracks().forEach((t) => t.stop());
      }
      if (audioCtx) {
        try {
          void audioCtx.close();
        } catch {
          // Ignore already-closed AudioContext
        }
      }
    },
  };
}
