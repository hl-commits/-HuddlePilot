import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function splitTextForTts(text: string, maxLen = 180): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return [clean];
  const chunks: string[] = [];
  let current = "";
  for (const word of clean.split(" ")) {
    if ((current + " " + word).trim().length > maxLen) {
      if (current) chunks.push(current.trim());
      current = word;
    } else {
      current = (current + " " + word).trim();
    }
  }
  if (current) chunks.push(current.trim());
  return chunks;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const text = String(body.text || "").trim();
    const language = String(body.language || "en-IN");
    const tl = language.split("-")[0].toLowerCase();

    if (!text) {
      return NextResponse.json({ error: "Text is required." }, { status: 400 });
    }

    const supported = ["en", "kn", "hi", "ta", "te"];
    const targetLang = supported.includes(tl) ? tl : "en";
    const chunks = splitTextForTts(text.slice(0, 600));
    const buffers: Buffer[] = [];

    for (const chunk of chunks) {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(
        targetLang
      )}&q=${encodeURIComponent(chunk)}`;

      const controller = new AbortController();
      const tId = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(url, {
          headers: {
            "User-Agent": "Mozilla/5.0",
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`TTS provider returned ${res.status}`);
        }
        const ab = await res.arrayBuffer();
        buffers.push(Buffer.from(ab));
      } finally {
        clearTimeout(tId);
      }
    }

    const combined = Buffer.concat(buffers);
    return new NextResponse(new Uint8Array(combined), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Multilingual cloud TTS unavailable: ${err.message}`
            : "Multilingual cloud TTS unavailable.",
      },
      { status: 503 }
    );
  }
}
