import type { Db } from "@/lib/db";
import { syncSeason } from "./sync";

const STALE_MS = Number(process.env.SYNC_STALE_SECONDS ?? 60) * 1000;
const inflight = new Set<number>();

/**
 * Called after rendering a page (via next/server `after`). If live games are on and the
 * last successful sync is older than SYNC_STALE_SECONDS, run an incremental sync.
 * Keeps scores moving even on hosts whose cron cannot run every minute.
 */
export async function maybeRefresh(db: Db, seasonId: number) {
  if (process.env.DISABLE_VIEW_SYNC === "1" || inflight.has(seasonId)) return;
  const row = await db.one<{ provider: string; last: string | null; window: boolean }>(
    `SELECT s.provider,
            (SELECT value->>'at' FROM sync_state WHERE season_id = s.id AND key = 'last_success') AS last,
            EXISTS (SELECT 1 FROM games g WHERE g.season_id = s.id AND (g.status = 'in_progress'
               OR (g.status = 'scheduled' AND g.kickoff_at BETWEEN now() - interval '1 hour' AND now() + interval '30 minutes')
               OR (g.status = 'final' AND g.final_at > now() - interval '2 hours'))) AS window
     FROM seasons s WHERE s.id = $1`,
    [seasonId],
  );
  if (!row || row.provider !== "espn" || !row.window) return;
  if (row.last && Date.now() - new Date(row.last).getTime() < STALE_MS) return;
  inflight.add(seasonId);
  try {
    await syncSeason(db, seasonId, { trigger: "page-view" });
  } finally {
    inflight.delete(seasonId);
  }
}
