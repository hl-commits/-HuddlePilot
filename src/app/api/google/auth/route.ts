import { NextResponse } from "next/server";
import { getGoogleAuthUrl } from "@/lib/google";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const scopeMode = searchParams.get("scope") === "calendar" ? "calendar" : "workspace";
  const url = getGoogleAuthUrl(scopeMode);
  if (!url) {
    return NextResponse.json(
      {
        connected: false,
        error:
          "Google OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured in .env.local.",
      },
      { status: 400 }
    );
  }
  return NextResponse.redirect(url);
}
