import { NextResponse } from "next/server";
import { disconnectGoogleOAuth } from "@/lib/google";

export const dynamic = "force-dynamic";

export async function POST() {
  const result = await disconnectGoogleOAuth();
  return NextResponse.json(result);
}
