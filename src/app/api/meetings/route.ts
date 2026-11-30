import { NextResponse } from "next/server";
import { deleteMeetingFromStore, mutateStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id")?.trim();

  if (!id) {
    return NextResponse.json({ error: "Meeting id is required." }, { status: 400 });
  }

  const deleted = mutateStore((store) => deleteMeetingFromStore(store, id));

  if (!deleted) {
    return NextResponse.json({ error: "Meeting not found." }, { status: 404 });
  }

  return NextResponse.json({ ok: true, deletedMeetingId: id });
}
