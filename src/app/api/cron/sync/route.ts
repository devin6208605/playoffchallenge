import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { syncSeason } from "@/lib/sync/sync";

export const maxDuration = 60;

/**
 * Scheduled sync. Call with `Authorization: Bearer $CRON_SECRET` (Vercel Cron sends this automatically).
 * Syncs every non-demo season that is active or still in progress.
 */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = getDb();
  const seasons = await db.query<{ id: number }>(`SELECT id FROM seasons WHERE NOT is_demo AND (is_active OR year >= extract(year FROM now())::int - 1)`);
  const results: Record<number, unknown> = {};
  for (const s of seasons) results[s.id] = await syncSeason(db, s.id, { trigger: "cron" });
  return NextResponse.json({ ok: true, results });
}

export const GET = handle;
export const POST = handle;
