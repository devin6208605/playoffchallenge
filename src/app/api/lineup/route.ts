import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { SLOTS } from "@/lib/scoring/types";
import { LineupError, setSlot } from "@/lib/services/lineup";

const body = z.object({
  seasonId: z.number().int().positive(),
  slot: z.enum(SLOTS),
  playerId: z.number().int().positive().nullable(),
  confirm: z.boolean().optional(),
});

/** Add / replace / move / clear one lineup slot. All rules are enforced in setSlot(). */
export async function POST(req: Request) {
  try {
    await assertSameOrigin();
  } catch {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in to edit your lineup." }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  try {
    const r = await setSlot(getDb(), { userId: user.id, ...parsed.data });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof LineupError) return NextResponse.json({ error: e.message, code: e.code, data: e.data }, { status: e.status });
    if (e instanceof Error && /locked/.test(e.message)) return NextResponse.json({ error: "That roster spot is locked.", code: "locked" }, { status: 409 });
    console.error(e);
    return NextResponse.json({ error: "Something went wrong saving your lineup." }, { status: 500 });
  }
}
