import { NextResponse } from "next/server";
import { autoCheckSpeech, getWatchConfig, runAutoCheck } from "@/lib/jarvis";
import { mutateStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Scan recent git commits and saved files on this laptop for finished work.
 * Strong matches are ticked automatically; weaker ones come back as suggestions
 * for Jarvis to confirm by voice.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const lookbackHours = Math.max(1, Math.min(24 * 14, Number(body.lookbackHours) || 72));
  const result = mutateStore((store) => runAutoCheck(store, lookbackHours));
  return NextResponse.json({ ...result, speech: autoCheckSpeech(result), watching: getWatchConfig() });
}
