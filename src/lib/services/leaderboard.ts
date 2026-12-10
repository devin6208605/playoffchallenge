import type { Db } from "@/lib/db";
import { rankBy } from "@/lib/scoring/rank";
import { entryRoundScores, ensureScoresForConfig } from "./scores";
import type { SeasonContext } from "./season";

export type StandingsStatus = "live" | "provisional" | "final" | "pre";

export interface StandingRow {
  entryId: number;
  entryName: string;
  userId: string;
  displayName: string;
  rounds: [number, number, number, number];
  total: number;
  rank: number;
  prevRank: number | null;
  change: number | null;
  roundRank: number | null;
  activePlayers: number;
}

export interface Standings {
  status: StandingsStatus;
  displayRound: number; // round used for "round rank" (current, or 4 when over)
  rows: StandingRow[];
}

const CORRECTION_DAYS = Number(process.env.STAT_CORRECTION_DAYS ?? 4);

export function standingsStatus(ctx: SeasonContext): StandingsStatus {
  if (ctx.games.some((g) => g.status === "in_progress")) return "live";
  if (!ctx.games.some((g) => g.status === "final")) return "pre";
  if (ctx.currentRound <= 4) return "provisional";
  const lastFinal = Math.max(...ctx.games.map((g) => (g.final_at ? new Date(g.final_at).getTime() : 0)));
  return ctx.now.getTime() - lastFinal > CORRECTION_DAYS * 86400e3 ? "final" : "provisional";
}

/**
 * Standings for a set of entries (all season entries when entryIds is undefined).
 * Ranks are computed within the given set; ties share a rank.
 */
export async function computeStandings(
  db: Db, ctx: SeasonContext, configId: number, entryIds?: number[],
): Promise<Standings> {
  await ensureScoresForConfig(db, ctx.season.id, configId);
  const entries = await db.query<{ id: number; name: string; user_id: string; display_name: string }>(
    `SELECT e.id, e.name, e.user_id, u.display_name FROM entries e JOIN users u ON u.id = e.user_id
     WHERE e.season_id = $1 ${entryIds ? "AND e.id = ANY($2::int[])" : ""}`,
    entryIds ? [ctx.season.id, entryIds] : [ctx.season.id],
  );
  const scores = await entryRoundScores(db, ctx.season.id, configId, entries.map((e) => e.id));
  const displayRound = Math.min(ctx.currentRound, 4);
  const curRound = ctx.roundByNumber.get(displayRound);

  const active = curRound
    ? await db.query<{ entry_id: number; team_id: number }>(
        `SELECT ls.entry_id, sp.team_id FROM lineup_selections ls
         JOIN season_players sp ON sp.season_id = ls.season_id AND sp.player_id = ls.player_id
         WHERE ls.round_id = $1`,
        [curRound.id],
      )
    : [];
  const seasonOver = ctx.currentRound > 4;
  const activeCount = new Map<number, number>();
  for (const a of active) {
    const elim = ctx.eliminated.get(a.team_id);
    const alive = !seasonOver && (elim == null || elim > displayRound) && !(elim === displayRound);
    if (alive) activeCount.set(a.entry_id, (activeCount.get(a.entry_id) ?? 0) + 1);
  }

  const rows: StandingRow[] = entries.map((e) => {
    const r: [number, number, number, number] = [0, 0, 0, 0];
    for (const s of scores) if (s.entry_id === e.id && s.round_number >= 1 && s.round_number <= 4) r[s.round_number - 1] = s.points;
    return {
      entryId: e.id, entryName: e.name, userId: e.user_id, displayName: e.display_name,
      rounds: r, total: Math.round(r.reduce((a, b) => a + b, 0) * 100) / 100,
      rank: 0, prevRank: null, change: null, roundRank: null, activePlayers: activeCount.get(e.id) ?? 0,
    };
  });

  const rank = rankBy(rows, (x) => x.total);
  const roundRank = rankBy(rows, (x) => x.rounds[displayRound - 1]);
  // Rank after the last completed round before the one being displayed
  const lastDone = seasonOver ? 3 : displayRound - 1;
  const prevRank = lastDone >= 1 ? rankBy(rows, (x) => x.rounds.slice(0, lastDone).reduce((a, b) => a + b, 0)) : null;
  for (const row of rows) {
    row.rank = rank.get(row)!;
    row.roundRank = roundRank.get(row)!;
    if (prevRank) {
      row.prevRank = prevRank.get(row)!;
      row.change = row.prevRank - row.rank;
    }
  }
  rows.sort((a, b) => a.rank - b.rank || a.entryName.localeCompare(b.entryName));
  return { status: standingsStatus(ctx), displayRound, rows };
}
