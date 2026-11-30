import { NextResponse } from "next/server";
import { exchangeGoogleCode } from "@/lib/google";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");

  if (error) {
    return NextResponse.redirect(new URL(`/calendar?google=${encodeURIComponent(error)}`, request.url));
  }
  if (!code) {
    return NextResponse.redirect(new URL("/calendar?google=missing_code", request.url));
  }
  try {
    const tokens = await exchangeGoogleCode(code);
    const hasRefresh = Boolean(tokens.refresh_token);
    return NextResponse.redirect(
      new URL(
        `/calendar?google=${hasRefresh ? "connected" : "connected_session"}`,
        request.url
      )
    );
  } catch {
    return NextResponse.redirect(new URL("/calendar?google=oauth_error", request.url));
  }
}
