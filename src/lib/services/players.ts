import type { Db } from "@/lib/db";
import { num } from "@/lib/db";
import { teamRoundStatus } from "@/lib/game/state";
import { SLOT_POSITION, SLOTS, type Position, type Slot } from "@/lib/scoring/types";
import { awarded } from "./scores";
import type { SeasonContext, Team } from "./season";

export interface TeamView {
  id: number; abbr: string; location: string; name: string; conference: "AFC" | "NFC"; seed: number | null;
  color: string; altColor: string; logoUrl: string | null;
}

export interface GameView {
  id: number; roundNumber: number; kickoffAt: string | null; status: string; statusDetail: string | null;
  home: TeamView; away: TeamView; homeScore: number | null; awayScore: number | null; neutral: boolean;
  period: number | null; clock: string | null;
}

export type AvailabilityKind = "game" | "bye" | "eliminated" | "not_playing";

export interface PlayerView {
  id: number;
  name: string; firstName: string | null; lastName: string | null;
  position: Position;
  headshotUrl: string | null;
  team: TeamView;
  injury: string | null;
  availability: AvailabilityKind;
  locked: boolean;
  lockAt: string | null;
  game: { id: number; opponent: TeamView; isHome: boolean; neutral: boolean; kickoffAt: string | null; status: string; statusDetail: string | null; teamScore: number | null; oppScore: number | null } | null;
  startPct: number;
  regGames: number;
  regPoints: number;
  regPpg: number;
  /** base points this round (null = game not started / no stats yet) */
  roundBase: number | null;
}

export function teamView(t: Team): TeamView {
  return { id: t.id, abbr: t.abbr, location: t.location, name: t.name, conference: t.conference, seed: t.seed, color: t.color, altColor: t.alt_color, logoUrl: t.logo_url };
}

export function gameViews(ctx: SeasonContext): GameView[] {
  return ctx.games.map((g) => ({
    id: g.id,
    roundNumber: ctx.roundById.get(g.round_id)!.number,
    kickoffAt: g.kickoff_at ? new Date(g.kickoff_at).toISOString() : null,
    status: g.status,
    statusDetail: g.status_detail,
    home: teamView(ctx.teamById.get(g.home_team_id)!),
    away: teamView(ctx.teamById.get(g.away_team_id)!),
    homeScore: g.home_score,
    awayScore: g.away_score,
    neutral: g.neutral_site,
    period: g.period,
    clock: g.clock,
  }));
}

/** Every player in the season pool, with availability for `roundNumber`, ownership % and round points. */
export async function playerPool(db: Db, ctx: SeasonContext, roundNumber: number, configId: number): Promise<PlayerView[]> {
  const round = ctx.roundByNumber.get(Math.min(roundNumber, 4))!;
  const rl = ctx.roundsLite.find((r) => r.id === round.id)!;
  const rows = await db.query<{
    id: number; full_name: string; first_name: string | null; last_name: string | null; position: Position; headshot_url: string | null;
    team_id: number; injury_status: string | null; reg_games: number; reg_points: number; depth_rank: number | null;
  }>(
    `SELECT p.id, p.full_name, p.first_name, p.last_name, sp.position, p.headshot_url, sp.team_id, sp.injury_status,
            sp.reg_games, sp.reg_points, sp.depth_rank
     FROM season_players sp JOIN players p ON p.id = sp.player_id
     WHERE sp.season_id = $1`,
    [ctx.season.id],
  );
  const own = await db.query<{ player_id: number; n: number }>(
    `SELECT player_id, count(*)::int AS n FROM lineup_selections WHERE round_id = $1 GROUP BY player_id`,
    [round.id],
  );
  const totalRow = await db.one<{ n: number }>(
    `SELECT count(DISTINCT entry_id)::int AS n FROM lineup_selections WHERE round_id = $1`,
    [round.id],
  );
  const total = totalRow?.n ?? 0;
  const ownMap = new Map(own.map((o) => [o.player_id, o.n]));
  const pts = await db.query<{ player_id: number; base_points: number }>(
    `SELECT player_id, base_points FROM player_round_scores WHERE round_id = $1 AND scoring_config_id = $2`,
    [round.id, configId],
  );
  const ptsMap = new Map(pts.map((p) => [p.player_id, num(p.base_points)]));

  return rows.map((r) => {
    const team = ctx.teamById.get(r.team_id)!;
    const st = teamRoundStatus(ctx.teamsLite.find((t) => t.id === r.team_id)!, rl, ctx.gamesLite, ctx.now);
    let game: PlayerView["game"] = null;
    if (st.game) {
      const g = ctx.games.find((x) => x.id === st.game!.id)!;
      const isHome = g.home_team_id === r.team_id;
      game = {
        id: g.id,
        opponent: teamView(ctx.teamById.get(isHome ? g.away_team_id : g.home_team_id)!),
        isHome,
        neutral: g.neutral_site,
        kickoffAt: g.kickoff_at ? new Date(g.kickoff_at).toISOString() : null,
        status: g.status,
        statusDetail: g.status_detail,
        teamScore: isHome ? g.home_score : g.away_score,
        oppScore: isHome ? g.away_score : g.home_score,
      };
    }
    const regGames = r.reg_games ?? 0;
    const regPoints = num(r.reg_points);
    const started = st.game ? st.game.status === "in_progress" || st.game.status === "final" : false;
    return {
      id: r.id,
      name: r.full_name,
      firstName: r.first_name,
      lastName: r.last_name,
      position: r.position,
      headshotUrl: r.headshot_url,
      team: teamView(team),
      injury: r.injury_status,
      availability: st.kind,
      locked: st.locked,
      lockAt: st.lockAt ? st.lockAt.toISOString() : null,
      game,
      startPct: total ? Math.round(((ownMap.get(r.id) ?? 0) / total) * 100) : 0,
      regGames,
      regPoints,
      regPpg: regGames ? Math.round((regPoints / regGames) * 10) / 10 : 0,
      roundBase: ptsMap.has(r.id) ? ptsMap.get(r.id)! : started || st.kind === "bye" ? 0 : null,
    };
  });
}

export interface SlotView {
  slot: Slot;
  position: Position;
  player: PlayerView | null;
  consecutive: number | null;
  multiplier: number | null;
  base: number | null;
  adjusted: number | null;
  locked: boolean;
  hidden: boolean;
  /** Empty slot whose previous-round player was eliminated */
  eliminatedPrevious: PlayerView | null;
  /** multiplier this player would carry if added now (for the selection panel) */
}

export interface LineupView {
  entryId: number;
  roundNumber: number;
  editable: boolean;
  slots: SlotView[];
  roundPoints: number;
}

/**
 * Lineup for one entry and round. When `revealAll` is false (viewing someone else's entry),
 * unlocked selections in a round that is still in progress are hidden.
 */
export async function lineupView(
  db: Db, ctx: SeasonContext, entryId: number, roundNumber: number, configId: number, pool: PlayerView[], revealAll: boolean,
): Promise<LineupView> {
  const round = ctx.roundByNumber.get(roundNumber)!;
  const sels = await db.query<{ slot: Slot; player_id: number; consecutive_rounds: number; multiplier: number; locked_at: Date | null }>(
    `SELECT slot, player_id, consecutive_rounds, multiplier, locked_at FROM lineup_selections WHERE entry_id = $1 AND round_id = $2`,
    [entryId, round.id],
  );
  const poolMap = new Map(pool.map((p) => [p.id, p]));
  const prevRound = ctx.roundByNumber.get(roundNumber - 1);
  const prevSels = prevRound
    ? await db.query<{ slot: Slot; player_id: number }>(`SELECT slot, player_id FROM lineup_selections WHERE entry_id = $1 AND round_id = $2`, [entryId, prevRound.id])
    : [];
  const prevPlayers = prevSels.length
    ? await db.query<{ id: number; full_name: string; first_name: string | null; last_name: string | null; position: Position; headshot_url: string | null; team_id: number }>(
        `SELECT p.id, p.full_name, p.first_name, p.last_name, sp.position, p.headshot_url, sp.team_id FROM players p
         JOIN season_players sp ON sp.player_id = p.id AND sp.season_id = $2 WHERE p.id = ANY($1::int[])`,
        [prevSels.map((s) => s.player_id), ctx.season.id],
      )
    : [];

  // Base points for this round under this config (may differ from pool when viewing another round)
  const pts = await db.query<{ player_id: number; base_points: number }>(
    `SELECT player_id, base_points FROM player_round_scores WHERE round_id = $1 AND scoring_config_id = $2 AND player_id = ANY($3::int[])`,
    [round.id, configId, sels.map((s) => s.player_id)],
  );
  const ptsMap = new Map(pts.map((p) => [p.player_id, num(p.base_points)]));

  const roundOver = roundNumber < ctx.currentRound;
  const slots: SlotView[] = SLOTS.map((slot) => {
    const sel = sels.find((s) => s.slot === slot);
    const position = SLOT_POSITION[slot];
    if (!sel) {
      let eliminatedPrevious: PlayerView | null = null;
      const prev = prevSels.find((s) => s.slot === slot);
      if (prev && ctx.eliminated.has(prevPlayers.find((p) => p.id === prev.player_id)?.team_id ?? -1)) {
        const pp = prevPlayers.find((p) => p.id === prev.player_id)!;
        const fromPool = poolMap.get(pp.id);
        eliminatedPrevious = fromPool ?? null;
      }
      return { slot, position, player: null, consecutive: null, multiplier: null, base: null, adjusted: null, locked: false, hidden: false, eliminatedPrevious };
    }
    const player = poolMap.get(sel.player_id) ?? null;
    const locked = roundOver || sel.locked_at != null || (player?.locked ?? false);
    const hidden = !revealAll && !locked;
    if (hidden) {
      return { slot, position, player: null, consecutive: null, multiplier: null, base: null, adjusted: null, locked: false, hidden: true, eliminatedPrevious: null };
    }
    const base = ptsMap.has(sel.player_id) ? ptsMap.get(sel.player_id)! : locked ? 0 : null;
    return {
      slot, position, player,
      consecutive: sel.consecutive_rounds,
      multiplier: sel.multiplier,
      base,
      adjusted: base == null ? null : awarded(base, sel.multiplier),
      locked,
      hidden: false,
      eliminatedPrevious: null,
    };
  });
  return {
    entryId,
    roundNumber,
    editable: revealAll && roundNumber === ctx.currentRound && roundNumber <= 4,
    slots,
    roundPoints: Math.round(slots.reduce((t, s) => t + (s.adjusted ?? 0), 0) * 100) / 100,
  };
}
