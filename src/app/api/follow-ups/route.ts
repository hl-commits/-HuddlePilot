import { NextResponse } from "next/server";
import { getEffectiveNow } from "@/lib/date";
import { mutateStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function PATCH(request: Request) {
  const body = await request.json();
  const id = String(body.id || "");
  if (!id) {
    return NextResponse.json({ error: "Follow-up id is required." }, { status: 400 });
  }

  const updated = mutateStore((store) => {
    const fu = store.followUps.find((f) => f.id === id);
    if (!fu) return null;
    if (body.status === "completed" || body.status === "pending") {
      fu.status = body.status;
      fu.completedAt =
        body.status === "completed"
          ? getEffectiveNow(store.simulatedNowIso).toISOString()
          : null;
    }
    if (typeof body.outcomeNote === "string") {
      fu.outcomeNote = body.outcomeNote.trim();
    }
    return fu;
  });

  if (!updated) {
    return NextResponse.json({ error: "Follow-up not found." }, { status: 404 });
  }
  return NextResponse.json({ followUp: updated });
}
