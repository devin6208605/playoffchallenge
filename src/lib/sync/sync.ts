import type { Db } from "@/lib/db";
import type { DemoScript } from "@/lib/demo/generate";
import { DemoProvider } from "@/lib/providers/demo";
import { EspnProvider } from "@/lib/providers/espn";
import type { NflDataProvider, ProviderGameStats, ProviderPlayer, ProviderTeam, StoredStatLine } from "@/lib/providers/types";
import { DEFAULT_PPR } from "@/lib/scoring/config";
import { scorePlayer } from "@/lib/scoring/score";
import { ensureRoundState } from "@/lib/services/lineup";
import { recomputeScores } from "@/lib/services/scores";
import { getScoringConfig } from "@/lib/services/scoringConfigs";
import { getSeason, loadSeasonContext, seasonNow, type Season } from "@/lib/services/season";

const ROSTER_INTERVAL_MS = Number(process.env.ROSTER_SYNC_HOURS ?? 6) * 3600e3;
const CORRECTION_MS = Number(process.env.STAT_CORRECTION_DAYS ?? 4) * 86400e3;
const LOCK_TTL_MS = 5 * 60e3;

export async function providerFor(db: Db, season: Season): Promise<NflDataProvider | null> {
  if (season.provider === "espn") return new EspnProvider(season.year);
  if (season.provider === "demo") {
    const row = await db.one<{ payload: DemoScript }>(`SELECT payload FROM demo_scripts WHERE season_id = $1`, [season.id]);
    if (!row) return null;
    return new DemoProvider(row.payload, seasonNow(season));
  }
  return null; // manual: data comes from admin CSV imports
}

async function getState<T>(db: Db, seasonId: number, key: string): Promise<T | null> {
  const r = await db.one<{ value: T }>(`SELECT value FROM sync_state WHERE season_id = $1 AND key = $2`, [seasonId, key]);
  return r?.value ?? null;
}
export async function setState(db: Db, seasonId: number, key: string, value: unknown) {
  await db.query(
    `INSERT INTO sync_state (season_id, key, value, updated_at) VALUES ($1,$2,$3,now())
     ON CONFLICT (season_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [seasonId, key, JSON.stringify(value)],
  );
}

/** Row-based lock that works on any Postgres (and PGlite). Returns false if another sync holds it. */
async function acquireLock(db: Db, seasonId: number): Promise<boolean> {
  const r = await db.query(
    `INSERT INTO sync_state (season_id, key, value, updated_at) VALUES ($1, 'lock', '{}'::jsonb, now())
     ON CONFLICT (season_id, key) DO UPDATE SET updated_at = now()
       WHERE sync_state.updated_at < now() - ($2 || ' milliseconds')::interval
     RETURNING 1`,
    [seasonId, String(LOCK_TTL_MS)],
  );
  return r.length > 0;
}
async function releaseLock(db: Db, seasonId: number) {
  await db.query(`DELETE FROM sync_state WHERE season_id = $1 AND key = 'lock'`, [seasonId]);
}

export async function upsertTeams(db: Db, seasonId: number, teams: ProviderTeam[]) {
  for (const t of teams) {
    await db.query(
      `INSERT INTO teams (season_id, external_id, abbr, location, name, conference, seed, color, alt_color, logo_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (season_id, external_id) DO UPDATE SET abbr = EXCLUDED.abbr, location = EXCLUDED.location, name = EXCLUDED.name,
         conference = EXCLUDED.conference, seed = EXCLUDED.seed, color = EXCLUDED.color, alt_color = EXCLUDED.alt_color, logo_url = EXCLUDED.logo_url`,
      [seasonId, t.externalId, t.abbr, t.location, t.name, t.conference, t.seed, t.color, t.altColor, t.logoUrl],
    );
    // Team defense / special teams unit as a selectable "player"
    const p = await db.one<{ id: number }>(
      `INSERT INTO players (external_id, full_name, first_name, last_name, position, headshot_url)
       VALUES ($1,$2,$3,$4,'DEF',$5)
       ON CONFLICT (external_id) DO UPDATE SET full_name = EXCLUDED.full_name, first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name, headshot_url = EXCLUDED.headshot_url, updated_at = now()
       RETURNING id`,
      [`DEF:${t.externalId}`, `${t.location} ${t.name}`, t.location, t.name, t.logoUrl],
    );
    await db.query(
      `INSERT INTO season_players (season_id, player_id, team_id, position)
       SELECT $1, $2, id, 'DEF' FROM teams WHERE season_id = $1 AND external_id = $3
       ON CONFLICT (season_id, player_id) DO UPDATE SET team_id = EXCLUDED.team_id`,
      [seasonId, p!.id, t.externalId],
    );
  }
}

/**
 * Before the playoffs, seeds move around until Week 18 ends. Remove teams that are no longer in the provider's
 * playoff field, with their players and any unlocked picks of them. Only teams with no playoff games are touched,
 * and only when the provider returns a complete 14-team field, so a partial response never removes anything.
 */
export async function pruneTeams(db: Db, seasonId: number, keepExternalIds: string[]): Promise<string[]> {
  if (new Set(keepExternalIds).size !== 14) return [];
  return db.tx(async (tx) => {
    const gone = await tx.query<{ id: number; abbr: string }>(
      `SELECT t.id, t.abbr FROM teams t
       WHERE t.season_id = $1 AND NOT (t.external_id = ANY($2::text[]))
         AND NOT EXISTS (SELECT 1 FROM games g WHERE g.season_id = $1 AND (g.home_team_id = t.id OR g.away_team_id = t.id))`,
      [seasonId, keepExternalIds],
    );
    if (!gone.length) return [];
    const ids = gone.map((t) => t.id);
    const players = `SELECT player_id FROM season_players WHERE season_id = $1 AND team_id = ANY($2::int[])`;
    const locked = await tx.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM lineup_selections WHERE season_id = $1 AND locked_at IS NOT NULL AND player_id IN (${players})`,
      [seasonId, ids],
    );
    if (locked!.n > 0) return [];
    await tx.query(`DELETE FROM lineup_selections WHERE season_id = $1 AND locked_at IS NULL AND player_id IN (${players})`, [seasonId, ids]);
    await tx.query(`DELETE FROM regular_season_stats WHERE season_id = $1 AND player_id IN (${players})`, [seasonId, ids]);
    await tx.query(`DELETE FROM teams WHERE season_id = $1 AND id = ANY($2::int[])`, [seasonId, ids]); // season_players cascade
    return gone.map((t) => t.abbr);
  });
}

export async function upsertRoster(db: Db, seasonId: number, players: ProviderPlayer[]) {
  for (const p of players) {
    const row = await db.one<{ id: number }>(
      `INSERT INTO players (external_id, full_name, first_name, last_name, position, headshot_url)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (external_id) DO UPDATE SET full_name = EXCLUDED.full_name, first_name = EXCLUDED.first_name,
         last_name = EXCLUDED.last_name, position = EXCLUDED.position, headshot_url = COALESCE(EXCLUDED.headshot_url, players.headshot_url), updated_at = now()
       RETURNING id`,
      [p.externalId, p.fullName, p.firstName, p.lastName, p.position, p.headshotUrl],
    );
    await db.query(
      `INSERT INTO season_players (season_id, player_id, team_id, position, jersey, injury_status, updated_at)
       SELECT $1, $2, t.id, $4, $5, $6, now() FROM teams t WHERE t.season_id = $1 AND t.external_id = $3
       ON CONFLICT (season_id, player_id) DO UPDATE SET team_id = EXCLUDED.team_id, position = EXCLUDED.position,
         jersey = EXCLUDED.jersey, injury_status = EXCLUDED.injury_status, updated_at = now()`,
      [seasonId, row!.id, p.teamExternalId, p.position, p.jersey, p.injuryStatus],
    );
  }
}

/** Write one game's box score. Rows edited by an admin (manual_override) are left alone. */
export async function writeGameStats(db: Db, seasonId: number, gameId: number, s: ProviderGameStats): Promise<{ players: number; warnings: string[] }> {
  const warnings = [...s.warnings];
  const teams = await db.query<{ id: number; external_id: string }>(`SELECT id, external_id FROM teams WHERE season_id = $1`, [seasonId]);
  const teamId = new Map(teams.map((t) => [t.external_id, t.id]));
  let n = 0;
  await db.tx(async (tx) => {
    for (const p of s.players) {
      const tId = teamId.get(p.teamExternalId);
      if (!tId) continue;
      let player = await tx.one<{ id: number }>(`SELECT id FROM players WHERE external_id = $1`, [p.playerExternalId]);
      const inPool = player
        ? await tx.one(`SELECT 1 FROM season_players WHERE season_id = $1 AND player_id = $2`, [seasonId, player.id])
        : null;
      if (!inPool) {
        // A fantasy-relevant player not on the synced roster (e.g. a late call-up): add them to the pool.
        if (!p.positionHint) continue;
        player = await tx.one<{ id: number }>(
          `INSERT INTO players (external_id, full_name, position, headshot_url) VALUES ($1,$2,$3,$4)
           ON CONFLICT (external_id) DO UPDATE SET updated_at = now() RETURNING id`,
          [p.playerExternalId, p.fullName, p.positionHint, p.headshotUrl],
        );
        await tx.query(
          `INSERT INTO season_players (season_id, player_id, team_id, position) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
          [seasonId, player!.id, tId, p.positionHint],
        );
        warnings.push(`Added ${p.fullName} (${p.positionHint}) to the player pool from the box score`);
      }
      await upsertPlayerStats(tx, gameId, player!.id, tId, p.stats, "provider", false);
      n++;
    }
    for (const d of s.defenses) {
      const tId = teamId.get(d.teamExternalId);
      if (!tId) continue;
      const x = d.stats;
      await tx.query(
        `INSERT INTO defense_game_stats (game_id, team_id, sacks, interceptions, fumble_recoveries, def_td, st_td, safeties, blocked_kicks,
           points_allowed_total, points_allowed_nondef, source, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'provider',now())
         ON CONFLICT (game_id, team_id) DO UPDATE SET sacks = EXCLUDED.sacks, interceptions = EXCLUDED.interceptions,
           fumble_recoveries = EXCLUDED.fumble_recoveries, def_td = EXCLUDED.def_td, st_td = EXCLUDED.st_td, safeties = EXCLUDED.safeties,
           blocked_kicks = EXCLUDED.blocked_kicks, points_allowed_total = EXCLUDED.points_allowed_total,
           points_allowed_nondef = EXCLUDED.points_allowed_nondef, updated_at = now()
         WHERE defense_game_stats.manual_override = false`,
        [gameId, tId, x.sacks, x.interceptions, x.fumbleRecoveries, x.defTd, x.stTd, x.safeties, x.blockedKicks, x.pointsAllowedTotal, x.pointsAllowedNonDefensive],
      );
    }
  });
  return { players: n, warnings };
}

export async function upsertPlayerStats(db: Db, gameId: number, playerId: number, teamId: number, s: StoredStatLine, source: string, manual: boolean) {
  await db.query(
    `INSERT INTO player_game_stats (game_id, player_id, team_id, pass_att, pass_cmp, pass_yds, pass_td, pass_int, rush_att, rush_yds, rush_td,
       targets, rec, rec_yds, rec_td, two_pt_pass, two_pt_rush, two_pt_rec, fumbles, fumbles_lost, ret_td, xp_made, xp_att,
       fg_made_0_39, fg_made_40_49, fg_made_50_plus, fg_att, manual_override, source, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,now())
     ON CONFLICT (game_id, player_id) DO UPDATE SET team_id = EXCLUDED.team_id, pass_att = EXCLUDED.pass_att, pass_cmp = EXCLUDED.pass_cmp,
       pass_yds = EXCLUDED.pass_yds, pass_td = EXCLUDED.pass_td, pass_int = EXCLUDED.pass_int, rush_att = EXCLUDED.rush_att,
       rush_yds = EXCLUDED.rush_yds, rush_td = EXCLUDED.rush_td, targets = EXCLUDED.targets, rec = EXCLUDED.rec, rec_yds = EXCLUDED.rec_yds,
       rec_td = EXCLUDED.rec_td, two_pt_pass = EXCLUDED.two_pt_pass, two_pt_rush = EXCLUDED.two_pt_rush, two_pt_rec = EXCLUDED.two_pt_rec,
       fumbles = EXCLUDED.fumbles, fumbles_lost = EXCLUDED.fumbles_lost, ret_td = EXCLUDED.ret_td, xp_made = EXCLUDED.xp_made,
       xp_att = EXCLUDED.xp_att, fg_made_0_39 = EXCLUDED.fg_made_0_39, fg_made_40_49 = EXCLUDED.fg_made_40_49,
       fg_made_50_plus = EXCLUDED.fg_made_50_plus, fg_att = EXCLUDED.fg_att, manual_override = EXCLUDED.manual_override,
       source = EXCLUDED.source, updated_at = now()
     WHERE player_game_stats.manual_override = false OR EXCLUDED.manual_override = true`,
    [gameId, playerId, teamId, s.passAtt, s.passCmp, s.passYds, s.passTd, s.passInt, s.rushAtt, s.rushYds, s.rushTd,
     s.targets, s.rec, s.recYds, s.recTd, s.twoPtPass, s.twoPtRush, s.twoPtRec, s.fumbles, s.fumblesLost, s.returnTd, s.xpMade, s.xpAtt,
     s.fgMade0to39, s.fgMade40to49, s.fgMade50plus, s.fgAtt, manual, source],
  );
}

export interface SyncResult { status: "ok" | "error" | "skipped"; message: string; details: Record<string, unknown> }

/**
 * One sync pass for a season. Safe to call often (cron every minute and/or on page views):
 * teams & rosters refresh every ROSTER_SYNC_HOURS, schedule every run, box scores for
 * live games every run and for final games during the stat-correction window.
 */
export async function syncSeason(db: Db, seasonId: number, opts: { trigger?: string; full?: boolean } = {}): Promise<SyncResult> {
  const season = await getSeason(db, seasonId);
  if (!season) return { status: "error", message: "Season not found", details: {} };
  const provider = await providerFor(db, season);
  if (!provider) {
    // Manual seasons still need carryover/locks to advance with the clock.
    const ctx = await loadSeasonContext(db, seasonId);
    await ensureRoundState(db, ctx);
    return { status: "skipped", message: "Manual season: no automated provider", details: {} };
  }
  if (!(await acquireLock(db, seasonId))) return { status: "skipped", message: "Another sync is running", details: {} };
  const run = await db.one<{ id: number }>(
    `INSERT INTO sync_runs (season_id, kind, status, trigger) VALUES ($1, $2, 'running', $3) RETURNING id`,
    [seasonId, opts.full ? "full" : "incremental", opts.trigger ?? "cron"],
  );
  const details: Record<string, unknown> = {};
  const warnings: string[] = [];
  try {
    const now = seasonNow(season);
    const lastRoster = await getState<number>(db, seasonId, "roster_synced_at");
    const teamCount = (await db.one<{ n: number }>(`SELECT count(*)::int AS n FROM teams WHERE season_id = $1`, [seasonId]))!.n;
    const rosterDue = opts.full || teamCount === 0 || !lastRoster || Date.now() - lastRoster > ROSTER_INTERVAL_MS;

    if (rosterDue) {
      const teams = await provider.getPlayoffTeams();
      const known = new Set((await db.query<{ external_id: string }>(`SELECT external_id FROM teams WHERE season_id = $1`, [seasonId])).map((t) => t.external_id));
      const joined = known.size ? teams.filter((t) => !known.has(t.externalId)) : [];
      if (teams.length) await upsertTeams(db, seasonId, teams);
      if (joined.length) {
        // New teams need their regular-season stats: re-import every week (Full sync loads them in one go)
        await setState(db, seasonId, "reg_weeks_done", []);
        warnings.push(`New teams in the playoff field: ${joined.map((t) => t.abbr).join(", ")}; regular-season stats will be re-imported`);
      }
      if (season.provider !== "demo") {
        const removed = await pruneTeams(db, seasonId, teams.map((t) => t.externalId));
        if (removed.length) {
          details.removedTeams = removed;
          warnings.push(`Removed teams no longer in the playoff field: ${removed.join(", ")}`);
        }
      }
      details.teams = teams.length;
      let rostered = 0;
      for (const t of teams) {
        const roster = await provider.getRoster(t.externalId);
        await upsertRoster(db, seasonId, roster);
        rostered += roster.length;
      }
      details.players = rostered;
      if (season.provider === "demo") await loadDemoRegularSeason(db, seasonId);
      await setState(db, seasonId, "roster_synced_at", Date.now());
    }

    // Schedule & live game status
    const pgames = await provider.getPostseasonGames();
    const teams = await db.query<{ id: number; external_id: string }>(`SELECT id, external_id FROM teams WHERE season_id = $1`, [seasonId]);
    const teamId = new Map(teams.map((t) => [t.external_id, t.id]));
    const rounds = await db.query<{ id: number; number: number }>(`SELECT id, number FROM rounds WHERE season_id = $1`, [seasonId]);
    const roundId = new Map(rounds.map((r) => [r.number, r.id]));
    let gamesWritten = 0;
    for (const g of pgames) {
      const h = teamId.get(g.homeTeamExternalId);
      const a = teamId.get(g.awayTeamExternalId);
      const r = roundId.get(g.roundNumber);
      if (!h || !a || !r) {
        warnings.push(`Skipped game ${g.externalId}: unknown team or round`);
        continue;
      }
      await db.query(
        `INSERT INTO games (season_id, round_id, external_id, home_team_id, away_team_id, neutral_site, kickoff_at, status, home_score, away_score,
           period, clock, status_detail, final_at, last_synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, CASE WHEN $8 = 'final' THEN $14::timestamptz END, now())
         ON CONFLICT (season_id, external_id) DO UPDATE SET round_id = EXCLUDED.round_id, home_team_id = EXCLUDED.home_team_id,
           away_team_id = EXCLUDED.away_team_id, neutral_site = EXCLUDED.neutral_site, kickoff_at = EXCLUDED.kickoff_at,
           status = EXCLUDED.status, home_score = EXCLUDED.home_score, away_score = EXCLUDED.away_score, period = EXCLUDED.period,
           clock = EXCLUDED.clock, status_detail = EXCLUDED.status_detail,
           final_at = CASE WHEN EXCLUDED.status = 'final' THEN COALESCE(games.final_at, $14::timestamptz) ELSE NULL END,
           last_synced_at = now()`,
        [seasonId, r, g.externalId, h, a, g.neutral, g.kickoffAt, g.status, g.homeScore, g.awayScore, g.period, g.clock, g.statusDetail, now],
      );
      gamesWritten++;
    }
    details.games = gamesWritten;

    // Box scores: live games, recently final games, and finals inside the correction window
    const statsDue = await db.query<{ id: number; external_id: string; status: string; final_at: Date | null; stats_at: number | null }>(
      `SELECT g.id, g.external_id, g.status, g.final_at,
              (SELECT (value->>'at')::bigint FROM sync_state WHERE season_id = $1 AND key = 'stats:' || g.id) AS stats_at
       FROM games g WHERE g.season_id = $1 AND (g.status IN ('in_progress','final') OR (g.kickoff_at IS NOT NULL AND g.kickoff_at <= $2))`,
      [seasonId, now],
    );
    const changed: number[] = [];
    for (const g of statsDue) {
      const finalAge = g.final_at ? now.getTime() - new Date(g.final_at).getTime() : 0;
      const sinceStats = g.stats_at ? Date.now() - g.stats_at : Infinity;
      const due =
        opts.full ||
        g.status === "in_progress" ||
        g.stats_at == null ||
        (g.status === "final" && finalAge < 6 * 3600e3) ||
        (g.status === "final" && finalAge < CORRECTION_MS && sinceStats > 6 * 3600e3) ||
        (g.status === "scheduled" && sinceStats > 5 * 60e3);
      if (!due) continue;
      const stats = await provider.getGameStats(g.external_id);
      const res = await writeGameStats(db, seasonId, g.id, stats);
      warnings.push(...res.warnings);
      await setState(db, seasonId, `stats:${g.id}`, { at: Date.now(), status: stats.game.status });
      changed.push(g.id);
    }
    if (changed.length) await recomputeScores(db, seasonId, changed);
    details.statsGames = changed.length;

    // Regular-season PPR totals (ESPN only, only when nothing is live). A normal run imports one week; a full
    // sync keeps importing weeks for up to REG_SEASON_BUDGET_MS so a few clicks of "Full sync" load the season.
    if (provider.getRegularSeasonGames && !statsDue.some((g) => g.status === "in_progress")) {
      const budget = opts.full ? Number(process.env.REG_SEASON_BUDGET_MS ?? 35_000) : 0;
      const started = Date.now();
      const imported: number[] = [];
      do {
        const week = await importRegularSeasonWeek(db, season, provider);
        if (week == null) break;
        imported.push(week);
      } while (Date.now() - started < budget);
      details.regularSeasonWeek = imported.length ? imported[imported.length - 1] : null;
      const doneWeeks = (await getState<number[]>(db, seasonId, "reg_weeks_done")) ?? [];
      details.regularSeasonWeeksDone = `${doneWeeks.length}/${provider.regularSeasonWeeks ?? 18}`;
    }

    const ctx = await loadSeasonContext(db, seasonId);
    await ensureRoundState(db, ctx);
    details.currentRound = ctx.currentRound;
    if (warnings.length) details.warnings = warnings.slice(0, 50);

    await setState(db, seasonId, "last_success", { at: new Date().toISOString() });
    await db.query(`UPDATE sync_runs SET status = 'ok', finished_at = now(), message = $2, details = $3 WHERE id = $1`, [
      run!.id, `Synced ${gamesWritten} games, ${changed.length} box scores`, JSON.stringify(details),
    ]);
    return { status: "ok", message: "ok", details };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await db.query(`UPDATE sync_runs SET status = 'error', finished_at = now(), message = $2, details = $3 WHERE id = $1`, [
      run!.id, message.slice(0, 500), JSON.stringify(details),
    ]);
    await setState(db, seasonId, "last_error", { at: new Date().toISOString(), message });
    return { status: "error", message, details };
  } finally {
    await releaseLock(db, seasonId);
  }
}

/** Regular-season PPR totals for the demo come straight from the script. */
async function loadDemoRegularSeason(db: Db, seasonId: number) {
  const row = await db.one<{ payload: DemoScript }>(`SELECT payload FROM demo_scripts WHERE season_id = $1`, [seasonId]);
  if (!row) return;
  const season = await getSeason(db, seasonId);
  const cfg = (await getScoringConfig(db, season!.scoring_config_id)).config;
  for (const p of row.payload.players) {
    await db.query(
      `UPDATE season_players sp SET reg_games = $3, reg_points = $4, reg_stats = $5
       FROM players p WHERE p.id = sp.player_id AND sp.season_id = $1 AND p.external_id = $2`,
      [seasonId, p.externalId, p.regGames, scorePlayer(p.regStats, cfg).base, JSON.stringify(p.regStats)],
    );
  }
}

/** Import one regular-season week of box scores for playoff teams, then refresh season totals. */
export async function importRegularSeasonWeek(db: Db, season: Season, provider: NflDataProvider): Promise<number | null> {
  const weeks = provider.regularSeasonWeeks ?? 18;
  const done = (await getState<number[]>(db, season.id, "reg_weeks_done")) ?? [];
  const week = Array.from({ length: weeks }, (_, i) => i + 1).find((w) => !done.includes(w));
  if (!week) return null;
  const teamRows = await db.query<{ id: number; external_id: string }>(`SELECT id, external_id FROM teams WHERE season_id = $1`, [season.id]);
  if (!teamRows.length) return null;
  const ours = new Set(teamRows.map((t) => t.external_id));
  const games = (await provider.getRegularSeasonGames!(week)).filter((g) => g.teamExternalIds.some((t) => ours.has(t)));
  if (games.some((g) => !g.final)) return null; // week not finished yet
  for (const g of games) {
    const s = await provider.getGameStats(g.externalId);
    for (const p of s.players) {
      if (!ours.has(p.teamExternalId)) continue;
      const player = await db.one<{ id: number }>(
        `SELECT p.id FROM players p JOIN season_players sp ON sp.player_id = p.id AND sp.season_id = $2 WHERE p.external_id = $1`,
        [p.playerExternalId, season.id],
      );
      if (!player) continue;
      await db.query(
        `INSERT INTO regular_season_stats (season_id, player_id, week, game_external_id, stats) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (season_id, player_id, week) DO UPDATE SET stats = EXCLUDED.stats, game_external_id = EXCLUDED.game_external_id`,
        [season.id, player.id, week, g.externalId, JSON.stringify(p.stats)],
      );
    }
  }
  await setState(db, season.id, "reg_weeks_done", [...done, week].sort((a, b) => a - b));
  await refreshRegularSeasonTotals(db, season);
  return week;
}

export async function refreshRegularSeasonTotals(db: Db, season: Season) {
  const cfg = (await getScoringConfig(db, season.scoring_config_id).catch(() => null))?.config ?? DEFAULT_PPR;
  const rows = await db.query<{ player_id: number; stats: StoredStatLine }>(
    `SELECT player_id, stats FROM regular_season_stats WHERE season_id = $1`,
    [season.id],
  );
  const agg = new Map<number, { games: number; points: number; totals: Record<string, number> }>();
  for (const r of rows) {
    const a = agg.get(r.player_id) ?? { games: 0, points: 0, totals: {} };
    a.games++;
    a.points += scorePlayer(r.stats, cfg).base;
    for (const [k, v] of Object.entries(r.stats)) a.totals[k] = (a.totals[k] ?? 0) + (v as number);
    agg.set(r.player_id, a);
  }
  for (const [pid, a] of agg) {
    await db.query(`UPDATE season_players SET reg_games = $3, reg_points = $4, reg_stats = $5 WHERE season_id = $1 AND player_id = $2`, [
      season.id, pid, a.games, Math.round(a.points * 100) / 100, JSON.stringify(a.totals),
    ]);
  }
}

export async function lastSuccess(db: Db, seasonId: number): Promise<{ at: string } | null> {
  return getState<{ at: string }>(db, seasonId, "last_success");
}
export async function lastError(db: Db, seasonId: number): Promise<{ at: string; message: string } | null> {
  return getState<{ at: string; message: string }>(db, seasonId, "last_error");
}
