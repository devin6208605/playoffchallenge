import type { Db } from "@/lib/db";

/** NFL team ids represented in a user's lineup for a round (for bracket / game-center highlights). */
export async function myTeamIds(db: Db, userId: string | undefined, seasonId: number, roundId: number | undefined): Promise<Set<number>> {
  if (!userId || !roundId) return new Set();
  const rows = await db.query<{ team_id: number }>(
    `SELECT DISTINCT sp.team_id FROM lineup_selections ls
     JOIN entries e ON e.id = ls.entry_id AND e.user_id = $1
     JOIN season_players sp ON sp.season_id = ls.season_id AND sp.player_id = ls.player_id
     WHERE ls.season_id = $2 AND ls.round_id = $3`,
    [userId, seasonId, roundId],
  );
  return new Set(rows.map((r) => r.team_id));
}
