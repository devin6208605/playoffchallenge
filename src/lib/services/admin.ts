import type { Db } from "@/lib/db";
import type { StoredStatLine } from "@/lib/providers/types";
import type { Position } from "@/lib/scoring/types";
import { upsertPlayerStats, upsertRoster, upsertTeams } from "@/lib/sync/sync";
import { recomputeScores } from "./scores";
import { loadSeasonContext } from "./season";
import { ensureRoundState } from "./lineup";

export async function audit(db: Db, adminUserId: string | null, action: string, target: string, opts: { reason?: string; before?: unknown; after?: unknown } = {}) {
  await db.query(
    `INSERT INTO admin_audit (admin_user_id, action, target, reason, before, after) VALUES ($1,$2,$3,$4,$5,$6)`,
    [adminUserId, action, target, opts.reason ?? null, opts.before === undefined ? null : JSON.stringify(opts.before), opts.after === undefined ? null : JSON.stringify(opts.after)],
  );
}

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF). First row = headers. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, (r[i] ?? "").trim()])));
}

export const CSV_FORMATS = {
  teams: "external_id,abbr,location,name,conference,seed,color,alt_color,logo_url",
  players: "external_id,full_name,first_name,last_name,position,team_external_id,jersey,injury_status,headshot_url",
  games: "external_id,round,home_team_external_id,away_team_external_id,kickoff_utc,status,home_score,away_score,neutral",
  player_stats: "game_external_id,player_external_id,pass_yds,pass_td,pass_int,rush_yds,rush_td,rec,rec_yds,rec_td,two_pt,fumbles_lost,ret_td,xp_made,xp_att,fg_made_0_39,fg_made_40_49,fg_made_50_plus,fg_att",
  defense_stats: "game_external_id,team_external_id,sacks,interceptions,fumble_recoveries,def_td,st_td,safeties,blocked_kicks,points_allowed_total,points_allowed_nondef",
} as const;
export type CsvKind = keyof typeof CSV_FORMATS;

const n = (v: string | undefined) => {
  const x = Number(v ?? 0);
  if (!Number.isFinite(x)) throw new Error(`Not a number: "${v}"`);
  return x;
};

/** Manual / fallback data entry. Stats imported here are flagged manual_override so provider syncs won't overwrite them. */
export async function importCsv(db: Db, seasonId: number, kind: CsvKind, text: string, adminUserId: string): Promise<{ rows: number; errors: string[] }> {
  const rows = parseCsv(text);
  const errors: string[] = [];
  const teamRows = async () => new Map((await db.query<{ id: number; external_id: string }>(`SELECT id, external_id FROM teams WHERE season_id = $1`, [seasonId])).map((t) => [t.external_id, t.id]));
  const gameRows = async () => new Map((await db.query<{ id: number; external_id: string }>(`SELECT id, external_id FROM games WHERE season_id = $1`, [seasonId])).map((g) => [g.external_id, g.id]));
  let ok = 0;
  const changedGames = new Set<number>();

  if (kind === "teams") {
    const teams = rows.map((r, i) => {
      if (!["AFC", "NFC"].includes(r.conference?.toUpperCase())) errors.push(`Row ${i + 2}: conference must be AFC or NFC`);
      return { externalId: r.external_id, abbr: r.abbr.toUpperCase(), location: r.location, name: r.name, conference: r.conference.toUpperCase() as "AFC" | "NFC", seed: n(r.seed), color: (r.color || "1f2937").replace("#", ""), altColor: (r.alt_color || "9ca3af").replace("#", ""), logoUrl: r.logo_url || null };
    });
    if (!errors.length) { await upsertTeams(db, seasonId, teams); ok = teams.length; }
  } else if (kind === "players") {
    const players = rows.map((r, i) => {
      const pos = r.position.toUpperCase() as Position;
      if (!["QB", "RB", "WR", "TE", "K"].includes(pos)) errors.push(`Row ${i + 2}: position must be QB/RB/WR/TE/K (DEF units come from teams)`);
      return { externalId: r.external_id, fullName: r.full_name, firstName: r.first_name || null, lastName: r.last_name || null, position: pos, teamExternalId: r.team_external_id, jersey: r.jersey || null, injuryStatus: r.injury_status || null, headshotUrl: r.headshot_url || null };
    });
    if (!errors.length) { await upsertRoster(db, seasonId, players); ok = players.length; }
  } else if (kind === "games") {
    const teams = await teamRows();
    const rounds = new Map((await db.query<{ id: number; number: number }>(`SELECT id, number FROM rounds WHERE season_id = $1`, [seasonId])).map((r) => [r.number, r.id]));
    for (const [i, r] of rows.entries()) {
      const h = teams.get(r.home_team_external_id), a = teams.get(r.away_team_external_id), rid = rounds.get(n(r.round));
      const status = r.status || "scheduled";
      if (!h || !a || !rid) { errors.push(`Row ${i + 2}: unknown team or round`); continue; }
      if (!["scheduled", "in_progress", "final", "postponed", "canceled"].includes(status)) { errors.push(`Row ${i + 2}: bad status`); continue; }
      await db.query(
        `INSERT INTO games (season_id, round_id, external_id, home_team_id, away_team_id, kickoff_at, status, home_score, away_score, neutral_site, final_at, last_synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, CASE WHEN $7 = 'final' THEN now() END, now())
         ON CONFLICT (season_id, external_id) DO UPDATE SET round_id = EXCLUDED.round_id, home_team_id = EXCLUDED.home_team_id, away_team_id = EXCLUDED.away_team_id,
           kickoff_at = EXCLUDED.kickoff_at, status = EXCLUDED.status, home_score = EXCLUDED.home_score, away_score = EXCLUDED.away_score,
           neutral_site = EXCLUDED.neutral_site, final_at = CASE WHEN EXCLUDED.status = 'final' THEN COALESCE(games.final_at, now()) END`,
        [seasonId, rid, r.external_id, h, a, r.kickoff_utc || null, status, r.home_score === "" ? null : n(r.home_score), r.away_score === "" ? null : n(r.away_score), /^(1|true|yes)$/i.test(r.neutral ?? "")],
      );
      ok++;
    }
  } else if (kind === "player_stats") {
    const games = await gameRows();
    for (const [i, r] of rows.entries()) {
      const gid = games.get(r.game_external_id);
      const p = await db.one<{ id: number; team_id: number }>(
        `SELECT p.id, sp.team_id FROM players p JOIN season_players sp ON sp.player_id = p.id AND sp.season_id = $2 WHERE p.external_id = $1`,
        [r.player_external_id, seasonId],
      );
      if (!gid || !p) { errors.push(`Row ${i + 2}: unknown game or player`); continue; }
      const s: StoredStatLine = {
        passAtt: 0, passCmp: 0, passYds: n(r.pass_yds), passTd: n(r.pass_td), passInt: n(r.pass_int), rushAtt: 0, rushYds: n(r.rush_yds), rushTd: n(r.rush_td),
        targets: 0, rec: n(r.rec), recYds: n(r.rec_yds), recTd: n(r.rec_td), twoPtPass: 0, twoPtRush: n(r.two_pt), twoPtRec: 0, fumbles: n(r.fumbles_lost),
        fumblesLost: n(r.fumbles_lost), returnTd: n(r.ret_td), xpMade: n(r.xp_made), xpAtt: n(r.xp_att), fgMade0to39: n(r.fg_made_0_39),
        fgMade40to49: n(r.fg_made_40_49), fgMade50plus: n(r.fg_made_50_plus), fgAtt: n(r.fg_att),
      };
      await upsertPlayerStats(db, gid, p.id, p.team_id, s, "csv", true);
      changedGames.add(gid);
      ok++;
    }
  } else if (kind === "defense_stats") {
    const games = await gameRows();
    const teams = await teamRows();
    for (const [i, r] of rows.entries()) {
      const gid = games.get(r.game_external_id), tid = teams.get(r.team_external_id);
      if (!gid || !tid) { errors.push(`Row ${i + 2}: unknown game or team`); continue; }
      await db.query(
        `INSERT INTO defense_game_stats (game_id, team_id, sacks, interceptions, fumble_recoveries, def_td, st_td, safeties, blocked_kicks, points_allowed_total, points_allowed_nondef, manual_override, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,'csv')
         ON CONFLICT (game_id, team_id) DO UPDATE SET sacks = EXCLUDED.sacks, interceptions = EXCLUDED.interceptions, fumble_recoveries = EXCLUDED.fumble_recoveries,
           def_td = EXCLUDED.def_td, st_td = EXCLUDED.st_td, safeties = EXCLUDED.safeties, blocked_kicks = EXCLUDED.blocked_kicks,
           points_allowed_total = EXCLUDED.points_allowed_total, points_allowed_nondef = EXCLUDED.points_allowed_nondef, manual_override = true, source = 'csv', updated_at = now()`,
        [gid, tid, n(r.sacks), n(r.interceptions), n(r.fumble_recoveries), n(r.def_td), n(r.st_td), n(r.safeties), n(r.blocked_kicks), n(r.points_allowed_total), n(r.points_allowed_nondef)],
      );
      changedGames.add(gid);
      ok++;
    }
  }
  if (changedGames.size) await recomputeScores(db, seasonId, [...changedGames]);
  if (kind === "games") {
    await recomputeScores(db, seasonId);
    await ensureRoundState(db, await loadSeasonContext(db, seasonId));
  }
  await audit(db, adminUserId, `csv_import:${kind}`, `season:${seasonId}`, { after: { rows: ok, errors: errors.slice(0, 20) } });
  return { rows: ok, errors };
}

const STAT_FIELDS = ["pass_yds","pass_td","pass_int","rush_yds","rush_td","rec","rec_yds","rec_td","two_pt_pass","two_pt_rush","two_pt_rec","fumbles_lost","ret_td","xp_made","xp_att","fg_made_0_39","fg_made_40_49","fg_made_50_plus","fg_att"] as const;
const DEF_FIELDS = ["sacks","interceptions","fumble_recoveries","def_td","st_td","safeties","blocked_kicks","points_allowed_total","points_allowed_nondef"] as const;
export { STAT_FIELDS, DEF_FIELDS };

/** Admin correction of one player's line in one game. Logged with before/after; protected from provider overwrite. */
export async function correctPlayerStats(db: Db, adminUserId: string, gameId: number, playerId: number, values: Record<string, number>, reason: string, release = false) {
  const before = await db.one(`SELECT * FROM player_game_stats WHERE game_id = $1 AND player_id = $2`, [gameId, playerId]);
  if (release) {
    await db.query(`UPDATE player_game_stats SET manual_override = false WHERE game_id = $1 AND player_id = $2`, [gameId, playerId]);
  } else {
    const sets = STAT_FIELDS.map((f, i) => `${f} = $${i + 3}`).join(", ");
    const vals = STAT_FIELDS.map((f) => Math.trunc(values[f] ?? 0));
    const team = await db.one<{ team_id: number }>(`SELECT sp.team_id FROM season_players sp JOIN games g ON g.season_id = sp.season_id WHERE g.id = $1 AND sp.player_id = $2`, [gameId, playerId]);
    if (!before) {
      await db.query(`INSERT INTO player_game_stats (game_id, player_id, team_id, manual_override, source) VALUES ($1,$2,$3,true,'admin')`, [gameId, playerId, team!.team_id]);
    }
    await db.query(`UPDATE player_game_stats SET ${sets}, fumbles = GREATEST(fumbles, fumbles_lost), manual_override = true, source = 'admin', updated_at = now() WHERE game_id = $1 AND player_id = $2`, [gameId, playerId, ...vals]);
  }
  const after = await db.one(`SELECT * FROM player_game_stats WHERE game_id = $1 AND player_id = $2`, [gameId, playerId]);
  const g = await db.one<{ season_id: number }>(`SELECT season_id FROM games WHERE id = $1`, [gameId]);
  await recomputeScores(db, g!.season_id, [gameId]);
  await audit(db, adminUserId, release ? "release_stat_override" : "correct_player_stats", `game:${gameId}/player:${playerId}`, { reason, before, after });
}

export async function correctDefenseStats(db: Db, adminUserId: string, gameId: number, teamId: number, values: Record<string, number>, reason: string) {
  const before = await db.one(`SELECT * FROM defense_game_stats WHERE game_id = $1 AND team_id = $2`, [gameId, teamId]);
  if (!before) await db.query(`INSERT INTO defense_game_stats (game_id, team_id, manual_override, source) VALUES ($1,$2,true,'admin')`, [gameId, teamId]);
  const sets = DEF_FIELDS.map((f, i) => `${f} = $${i + 3}`).join(", ");
  await db.query(`UPDATE defense_game_stats SET ${sets}, manual_override = true, source = 'admin', updated_at = now() WHERE game_id = $1 AND team_id = $2`, [gameId, teamId, ...DEF_FIELDS.map((f) => values[f] ?? 0)]);
  const after = await db.one(`SELECT * FROM defense_game_stats WHERE game_id = $1 AND team_id = $2`, [gameId, teamId]);
  const g = await db.one<{ season_id: number }>(`SELECT season_id FROM games WHERE id = $1`, [gameId]);
  await recomputeScores(db, g!.season_id, [gameId]);
  await audit(db, adminUserId, "correct_defense_stats", `game:${gameId}/team:${teamId}`, { reason, before, after });
}
