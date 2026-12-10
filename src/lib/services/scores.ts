import type { Db } from "@/lib/db";
import { num } from "@/lib/db";
import type { ScoringConfig } from "@/lib/scoring/config";
import { round2, scoreDefense, scorePlayer } from "@/lib/scoring/score";
import type { DefenseStatLine, PlayerStatLine, ScoreResult } from "@/lib/scoring/types";
import { configsInUse, getScoringConfig } from "./scoringConfigs";

export interface PlayerGameStatsRow {
  game_id: number; player_id: number; team_id: number;
  pass_att: number; pass_cmp: number; pass_yds: number; pass_td: number; pass_int: number;
  rush_att: number; rush_yds: number; rush_td: number;
  targets: number; rec: number; rec_yds: number; rec_td: number;
  two_pt_pass: number; two_pt_rush: number; two_pt_rec: number;
  fumbles: number; fumbles_lost: number; ret_td: number;
  xp_made: number; xp_att: number; fg_made_0_39: number; fg_made_40_49: number; fg_made_50_plus: number; fg_att: number;
  manual_override: boolean;
}

export interface DefenseGameStatsRow {
  game_id: number; team_id: number; sacks: number; interceptions: number; fumble_recoveries: number;
  def_td: number; st_td: number; safeties: number; blocked_kicks: number;
  points_allowed_total: number; points_allowed_nondef: number; manual_override: boolean;
}

export function rowToStatLine(r: PlayerGameStatsRow): PlayerStatLine {
  return {
    passYds: r.pass_yds, passTd: r.pass_td, passInt: r.pass_int,
    rushYds: r.rush_yds, rushTd: r.rush_td,
    rec: r.rec, recYds: r.rec_yds, recTd: r.rec_td,
    twoPtPass: r.two_pt_pass, twoPtRush: r.two_pt_rush, twoPtRec: r.two_pt_rec,
    fumblesLost: r.fumbles_lost, returnTd: r.ret_td,
    xpMade: r.xp_made, xpAtt: r.xp_att,
    fgMade0to39: r.fg_made_0_39, fgMade40to49: r.fg_made_40_49, fgMade50plus: r.fg_made_50_plus, fgAtt: r.fg_att,
  };
}

export function rowToDefenseLine(r: DefenseGameStatsRow): DefenseStatLine {
  return {
    sacks: num(r.sacks), interceptions: r.interceptions, fumbleRecoveries: r.fumble_recoveries,
    defTd: r.def_td, stTd: r.st_td, safeties: r.safeties, blockedKicks: r.blocked_kicks,
    pointsAllowedTotal: r.points_allowed_total, pointsAllowedNonDefensive: r.points_allowed_nondef,
  };
}

/**
 * Rebuild the derived `player_round_scores` cache from raw statistics.
 * Rows are replaced (never incremented), so repeated syncs and stat corrections cannot double count.
 * Pass gameIds to limit the work to games whose stats changed.
 */
export async function recomputeScores(db: Db, seasonId: number, gameIds?: number[]): Promise<number> {
  const configIds = await configsInUse(db, seasonId);
  const configs = await Promise.all(configIds.map((id) => getScoringConfig(db, id)));
  const games = await db.query<{ id: number; round_id: number; home_team_id: number; away_team_id: number; status: string }>(
    `SELECT id, round_id, home_team_id, away_team_id, status FROM games WHERE season_id = $1 ${gameIds ? "AND id = ANY($2::int[])" : ""}`,
    gameIds ? [seasonId, gameIds] : [seasonId],
  );
  let written = 0;
  for (const g of games) {
    const stats = await db.query<PlayerGameStatsRow>(`SELECT * FROM player_game_stats WHERE game_id = $1`, [g.id]);
    const dst = await db.query<DefenseGameStatsRow & { def_player_id: number | null }>(
      `SELECT d.*, p.id AS def_player_id FROM defense_game_stats d
       JOIN teams t ON t.id = d.team_id
       LEFT JOIN players p ON p.external_id = 'DEF:' || t.external_id
       WHERE d.game_id = $1`,
      [g.id],
    );
    await db.tx(async (tx) => {
      for (const c of configs) {
        const rows: { playerId: number; res: ScoreResult }[] = [];
        for (const s of stats) rows.push({ playerId: s.player_id, res: scorePlayer(rowToStatLine(s), c.config) });
        for (const d of dst) if (d.def_player_id) rows.push({ playerId: d.def_player_id, res: scoreDefense(rowToDefenseLine(d), c.config) });
        // Remove scores for players whose stat rows were removed by a correction.
        await tx.query(
          `DELETE FROM player_round_scores WHERE scoring_config_id = $1 AND game_id = $2 AND NOT (player_id = ANY($3::int[]))`,
          [c.id, g.id, rows.map((r) => r.playerId)],
        );
        for (const r of rows) {
          await tx.query(
            `INSERT INTO player_round_scores (scoring_config_id, round_id, player_id, game_id, base_points, breakdown, computed_at)
             VALUES ($1,$2,$3,$4,$5,$6, now())
             ON CONFLICT (scoring_config_id, round_id, player_id)
             DO UPDATE SET game_id = EXCLUDED.game_id, base_points = EXCLUDED.base_points, breakdown = EXCLUDED.breakdown, computed_at = now()`,
            [c.id, g.round_id, r.playerId, g.id, r.res.base, JSON.stringify(r.res.breakdown)],
          );
          written++;
        }
      }
    });
  }
  return written;
}

/** Ensure a newly used scoring config (e.g. a league's custom config) has scores. */
export async function ensureScoresForConfig(db: Db, seasonId: number, configId: number) {
  const have = await db.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM player_round_scores prs JOIN rounds r ON r.id = prs.round_id
     WHERE prs.scoring_config_id = $1 AND r.season_id = $2`,
    [configId, seasonId],
  );
  const stats = await db.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM player_game_stats s JOIN games g ON g.id = s.game_id WHERE g.season_id = $1`,
    [seasonId],
  );
  if ((have?.n ?? 0) === 0 && (stats?.n ?? 0) > 0) await recomputeScores(db, seasonId);
}

export interface EntryRoundScore {
  entry_id: number; round_number: number; points: number;
}

/**
 * Awarded points per entry per round = Σ round(base × multiplier, 2) over that round's lineup snapshot.
 * Totals are always summed from these rows — no stored running totals.
 */
export async function entryRoundScores(db: Db, seasonId: number, configId: number, entryIds?: number[]): Promise<EntryRoundScore[]> {
  const rows = await db.query<EntryRoundScore>(
    `SELECT ls.entry_id, r.number AS round_number,
            COALESCE(SUM(ROUND(prs.base_points * ls.multiplier, 2)), 0)::numeric(10,2) AS points
     FROM lineup_selections ls
     JOIN rounds r ON r.id = ls.round_id
     LEFT JOIN player_round_scores prs
       ON prs.round_id = ls.round_id AND prs.player_id = ls.player_id AND prs.scoring_config_id = $2
     WHERE ls.season_id = $1 ${entryIds ? "AND ls.entry_id = ANY($3::int[])" : ""}
     GROUP BY ls.entry_id, r.number`,
    entryIds ? [seasonId, configId, entryIds] : [seasonId, configId],
  );
  return rows.map((r) => ({ ...r, points: num(r.points) }));
}

export function awarded(base: number, multiplier: number) {
  return round2(base * multiplier);
}

export type { ScoringConfig };
