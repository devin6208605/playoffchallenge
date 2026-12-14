/**
 * ESPN public site API provider (free, no key, unofficial — see docs/DESIGN.md §2).
 *   standings:  /apis/v2/sports/football/nfl/standings?season=YYYY        (playoff seeds)
 *   teams:      /apis/site/v2/sports/football/nfl/teams                   (colors, logos)
 *   schedule:   /apis/site/v2/sports/football/nfl/scoreboard?seasontype=3&dates=YYYY&week=N
 *   roster:     /apis/site/v2/sports/football/nfl/teams/{id}/roster       (positions, injuries)
 *   box score:  /apis/site/v2/sports/football/nfl/summary?event={id}
 * Postseason weeks: 1 Wild Card, 2 Divisional, 3 Conference, 4 Pro Bowl (ignored), 5 Super Bowl.
 */
import type { GameStatus } from "@/lib/game/types";
import { emptyDefenseLine, type Position } from "@/lib/scoring/types";
import { fetchJson } from "./http";
import type {
  NflDataProvider, ProviderGame, ProviderGameStats, ProviderPlayer, ProviderPlayerStats, ProviderTeam,
  RegularSeasonGameRef, StoredStatLine,
} from "./types";

const BASE = process.env.ESPN_BASE_URL ?? "https://site.api.espn.com";
const WEEK_TO_ROUND: Record<number, number> = { 1: 1, 2: 2, 3: 3, 5: 4 };

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

export function mapEspnStatus(t: J): GameStatus {
  const name: string = t?.name ?? "";
  if (/POSTPONED/.test(name)) return "postponed";
  if (/CANCELED|CANCELLED|FORFEIT/.test(name)) return "canceled";
  if (t?.state === "post" || t?.completed) return "final";
  if (t?.state === "in") return "in_progress";
  return "scheduled";
}

export function mapEspnPosition(abbr: string | undefined): Position | null {
  switch (abbr) {
    case "QB": return "QB";
    case "RB": case "FB": case "HB": return "RB";
    case "WR": return "WR";
    case "TE": return "TE";
    case "PK": case "K": return "K";
    default: return null;
  }
}

function emptyStored(): StoredStatLine {
  return {
    passAtt: 0, passCmp: 0, passYds: 0, passTd: 0, passInt: 0, rushAtt: 0, rushYds: 0, rushTd: 0,
    targets: 0, rec: 0, recYds: 0, recTd: 0, twoPtPass: 0, twoPtRush: 0, twoPtRec: 0,
    fumbles: 0, fumblesLost: 0, returnTd: 0, xpMade: 0, xpAtt: 0,
    fgMade0to39: 0, fgMade40to49: 0, fgMade50plus: 0, fgAtt: 0,
  };
}

const int = (v: unknown) => {
  const n = parseInt(String(v ?? "0"), 10);
  return Number.isFinite(n) ? n : 0;
};
const pair = (v: unknown): [number, number] => {
  const [a, b] = String(v ?? "0/0").split(/[\/-]/);
  return [int(a), int(b)];
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

const DEF_TD = /interception return|fumble return|opp fumble recovery|fumble recovery \(opponent\)/i;
const ST_TD = /kickoff return|punt return|blocked punt|blocked field goal|missed field goal return|blocked pat/i;

/** Parse an ESPN `summary` document into provider-neutral stats. Pure — unit tested with fixtures. */
export function parseEspnSummary(doc: J): ProviderGameStats {
  const warnings: string[] = [];
  const comp = doc.header?.competitions?.[0] ?? {};
  const competitors: J[] = comp.competitors ?? [];
  const home = competitors.find((c) => c.homeAway === "home");
  const away = competitors.find((c) => c.homeAway === "away");
  const status = mapEspnStatus(comp.status?.type);
  const game = {
    externalId: String(doc.header?.id ?? comp.id),
    roundNumber: null,
    homeTeamExternalId: String(home?.team?.id ?? home?.id),
    awayTeamExternalId: String(away?.team?.id ?? away?.id),
    neutral: !!comp.neutralSite,
    kickoffAt: espnKickoff(comp.date, comp, status),
    status,
    homeScore: home?.score != null && status !== "scheduled" ? int(home.score) : null,
    awayScore: away?.score != null && status !== "scheduled" ? int(away.score) : null,
    period: comp.status?.period ?? null,
    clock: comp.status?.displayClock ?? null,
    statusDetail: comp.status?.type?.shortDetail ?? null,
  };

  const players = new Map<string, ProviderPlayerStats>();
  const nameIndex = new Map<string, Map<string, string>>(); // teamId -> normName -> athleteId
  const hints = new Map<string, { pass: number; rush: number; rec: number; kick: number }>();

  for (const teamBlock of doc.boxscore?.players ?? []) {
    const teamId = String(teamBlock.team?.id);
    const names = new Map<string, string>();
    nameIndex.set(teamId, names);
    for (const cat of teamBlock.statistics ?? []) {
      const keys: string[] = cat.keys ?? [];
      const idx = (k: string) => keys.indexOf(k);
      for (const a of cat.athletes ?? []) {
        const ath = a.athlete ?? {};
        const id = String(ath.id);
        const v = (k: string) => (idx(k) >= 0 ? a.stats?.[idx(k)] : undefined);
        let p = players.get(id);
        if (!p) {
          p = { playerExternalId: id, fullName: ath.displayName ?? "", teamExternalId: teamId, positionHint: null, headshotUrl: ath.headshot?.href ?? null, stats: emptyStored() };
          players.set(id, p);
          names.set(norm(ath.displayName ?? ""), id);
          if (ath.firstName && ath.lastName) names.set(norm(`${ath.firstName[0]}${ath.lastName}`), id);
          hints.set(id, { pass: 0, rush: 0, rec: 0, kick: 0 });
        }
        const s = p.stats;
        const h = hints.get(id)!;
        switch (cat.name) {
          case "passing": {
            const [cmp, att] = pair(v("completions/passingAttempts"));
            s.passCmp = cmp; s.passAtt = att; s.passYds = int(v("passingYards")); s.passTd = int(v("passingTouchdowns")); s.passInt = int(v("interceptions"));
            h.pass = att;
            break;
          }
          case "rushing":
            s.rushAtt = int(v("rushingAttempts")); s.rushYds = int(v("rushingYards")); s.rushTd = int(v("rushingTouchdowns"));
            h.rush = s.rushAtt;
            break;
          case "receiving":
            s.rec = int(v("receptions")); s.recYds = int(v("receivingYards")); s.recTd = int(v("receivingTouchdowns")); s.targets = int(v("receivingTargets"));
            h.rec = s.targets || s.rec;
            break;
          case "fumbles":
            s.fumbles = int(v("fumbles")); s.fumblesLost = int(v("fumblesLost"));
            break;
          case "kickReturns":
            s.returnTd += int(v("kickReturnTouchdowns"));
            break;
          case "puntReturns":
            s.returnTd += int(v("puntReturnTouchdowns"));
            break;
          case "kicking": {
            const [fgm, fga] = pair(v("fieldGoalsMade/fieldGoalAttempts"));
            const [xpm, xpa] = pair(v("extraPointsMade/extraPointAttempts"));
            s.fgAtt = fga; s.xpMade = xpm; s.xpAtt = xpa;
            (s as StoredStatLine & { _fgMade?: number })._fgMade = fgm;
            h.kick = fga + xpa || 1;
            break;
          }
        }
      }
    }
  }
  for (const p of players.values()) {
    const h = hints.get(p.playerExternalId)!;
    p.positionHint = h.kick ? "K" : h.pass >= 5 ? "QB" : h.rush > h.rec ? "RB" : h.rec > 0 ? "WR" : null;
  }

  const findPlayer = (teamId: string, name: string): ProviderPlayerStats | null => {
    const id = nameIndex.get(teamId)?.get(norm(name));
    return id ? players.get(id) ?? null : null;
  };

  // Scoring plays: FG distances, 2-pt conversions, DEF/ST touchdowns, safeties, play points.
  const plays: J[] = doc.scoringPlays ?? [];
  const homeId = game.homeTeamExternalId;
  const def: Record<string, ReturnType<typeof emptyDefenseLine>> = {
    [homeId]: emptyDefenseLine(),
    [game.awayTeamExternalId]: emptyDefenseLine(),
  };
  const fgByKicker = new Map<string, number[]>();
  let prevHome = 0;
  let prevAway = 0;
  for (const sp of plays) {
    const teamId = String(sp.team?.id);
    const type: string = sp.type?.text ?? "";
    const text: string = sp.text ?? "";
    const h = int(sp.homeScore);
    const a = int(sp.awayScore);
    const pts = teamId === homeId ? h - prevHome : a - prevAway;
    prevHome = h;
    prevAway = a;
    const mine = def[teamId];
    if (!mine) continue;

    if (/field goal good/i.test(type) || /\d+ Yd Field Goal/i.test(text)) {
      const m = text.match(/^(.+?) (\d+) Yd Field Goal/i);
      if (m) {
        const k = findPlayer(teamId, m[1]);
        if (k) fgByKicker.set(k.playerExternalId, [...(fgByKicker.get(k.playerExternalId) ?? []), int(m[2])]);
        else warnings.push(`Unmatched kicker "${m[1]}" in: ${text}`);
      }
    }
    const tp = text.match(/\(([^()]+?) Pass to ([^()]+?) for Two-Point Conversion\)/i);
    if (tp) {
      const passer = findPlayer(teamId, tp[1]);
      const receiver = findPlayer(teamId, tp[2]);
      if (passer) passer.stats.twoPtPass++;
      if (receiver) receiver.stats.twoPtRec++;
      if (!passer || !receiver) warnings.push(`Unmatched 2-pt pass players in: ${text}`);
    }
    const tr = text.match(/\(([^()]+?) (?:Run|Rush) for Two-Point Conversion\)/i);
    if (tr) {
      const rusher = findPlayer(teamId, tr[1]);
      if (rusher) rusher.stats.twoPtRush++;
      else warnings.push(`Unmatched 2-pt rusher in: ${text}`);
    }
    if (/safety/i.test(type)) {
      mine.safeties++;
      def[teamId === homeId ? game.awayTeamExternalId : homeId].pointsAllowedNonDefensive += pts;
    } else if (DEF_TD.test(type)) {
      mine.defTd++;
      def[teamId === homeId ? game.awayTeamExternalId : homeId].pointsAllowedNonDefensive += pts;
    } else if (ST_TD.test(type)) {
      mine.stTd++;
      def[teamId === homeId ? game.awayTeamExternalId : homeId].pointsAllowedNonDefensive += pts;
    }
  }

  // Field-goal distance buckets; reconcile with the box score's made count.
  for (const p of players.values()) {
    const s = p.stats as StoredStatLine & { _fgMade?: number };
    const made = s._fgMade ?? 0;
    delete s._fgMade;
    if (!made) continue;
    const dists = fgByKicker.get(p.playerExternalId) ?? [];
    for (const d of dists.slice(0, made)) {
      if (d >= 50) s.fgMade50plus++;
      else if (d >= 40) s.fgMade40to49++;
      else s.fgMade0to39++;
    }
    if (dists.length < made) {
      s.fgMade0to39 += made - dists.length;
      warnings.push(`${p.fullName}: ${made - dists.length} made FG without distance; counted as 0-39 yd`);
    }
  }

  // Team-level stats: what the opponent's offense gave up.
  const teamStats = new Map<string, Map<string, string>>();
  for (const t of doc.boxscore?.teams ?? []) {
    teamStats.set(String(t.team?.id), new Map((t.statistics ?? []).map((s: J) => [s.name, String(s.displayValue)])));
  }
  const defenses = [homeId, game.awayTeamExternalId].map((teamId) => {
    const oppId = teamId === homeId ? game.awayTeamExternalId : homeId;
    const opp = teamStats.get(oppId) ?? new Map<string, string>();
    const d = def[teamId];
    d.sacks = pair(opp.get("sacksYardsLost"))[0];
    d.interceptions = int(opp.get("interceptions"));
    d.fumbleRecoveries = int(opp.get("fumblesLost"));
    const oppScore = teamId === homeId ? game.awayScore : game.homeScore;
    d.pointsAllowedTotal = oppScore ?? 0;
    return { teamExternalId: teamId, stats: d };
  });

  // Blocked kicks: opponent punt / FG / PAT plays marked blocked.
  for (const drive of doc.drives?.previous ?? []) {
    const kickingTeam = String(drive.team?.id ?? "");
    const blocker = kickingTeam === homeId ? game.awayTeamExternalId : kickingTeam === game.awayTeamExternalId ? homeId : null;
    if (!blocker) continue;
    for (const p of drive.plays ?? []) {
      if (/^blocked/i.test(p.type?.text ?? "")) def[blocker].blockedKicks++;
    }
  }

  return { game, players: [...players.values()], defenses, warnings };
}

/**
 * Kickoff time, or null while ESPN has only a placeholder. Before the NFL sets the time, ESPN lists the game at
 * midnight Eastern with `timeValid: false`. Using that would lock players hours early, so a scheduled game with
 * no valid time has no kickoff (it shows "TBD" and does not lock) until a later sync brings the real time.
 */
export function espnKickoff(date: string | undefined | null, comp: { timeValid?: boolean } | undefined, status: string): string | null {
  if (!date) return null;
  if (comp?.timeValid === false && status === "scheduled") return null;
  return new Date(date).toISOString();
}

export class EspnProvider implements NflDataProvider {
  readonly name = "espn";
  readonly regularSeasonWeeks = 18;
  constructor(private year: number) {}

  async getPlayoffTeams(): Promise<ProviderTeam[]> {
    const [standings, teams] = await Promise.all([
      fetchJson<J>(`${BASE}/apis/v2/sports/football/nfl/standings?season=${this.year}`),
      fetchJson<J>(`${BASE}/apis/site/v2/sports/football/nfl/teams`, { cacheMs: 3600e3 }),
    ]);
    const meta = new Map<string, J>((teams.sports?.[0]?.leagues?.[0]?.teams ?? []).map((t: J) => [String(t.team.id), t.team]));
    const out: ProviderTeam[] = [];
    for (const conf of standings.children ?? []) {
      const conference = /national|nfc/i.test(conf.name + conf.abbreviation) ? "NFC" : "AFC";
      for (const e of conf.standings?.entries ?? []) {
        const seed = int(e.stats?.find((s: J) => s.name === "playoffSeed")?.value);
        if (seed < 1 || seed > 7) continue;
        const m = meta.get(String(e.team.id)) ?? e.team;
        out.push({
          externalId: String(e.team.id), abbr: m.abbreviation, location: m.location, name: m.name, conference, seed,
          color: m.color ?? "1f2937", altColor: m.alternateColor ?? "9ca3af", logoUrl: m.logos?.[0]?.href ?? null,
        });
      }
    }
    return out;
  }

  async getPostseasonGames(): Promise<ProviderGame[]> {
    const out: ProviderGame[] = [];
    for (const [week, round] of Object.entries(WEEK_TO_ROUND)) {
      const sb = await fetchJson<J>(`${BASE}/apis/site/v2/sports/football/nfl/scoreboard?seasontype=3&dates=${this.year}&week=${week}`);
      for (const e of sb.events ?? []) {
        const c = e.competitions?.[0];
        const home = c?.competitors?.find((x: J) => x.homeAway === "home");
        const away = c?.competitors?.find((x: J) => x.homeAway === "away");
        if (!home || !away || /pro bowl/i.test(e.name ?? "")) continue;
        const status = mapEspnStatus(c.status?.type);
        out.push({
          externalId: String(e.id), roundNumber: round,
          homeTeamExternalId: String(home.team.id), awayTeamExternalId: String(away.team.id),
          neutral: !!c.neutralSite, kickoffAt: espnKickoff(e.date ?? c.date, c, status), status,
          homeScore: status === "scheduled" ? null : int(home.score), awayScore: status === "scheduled" ? null : int(away.score),
          period: c.status?.period ?? null, clock: c.status?.displayClock ?? null, statusDetail: c.status?.type?.shortDetail ?? null,
        });
      }
    }
    return out;
  }

  async getRoster(teamExternalId: string): Promise<ProviderPlayer[]> {
    const doc = await fetchJson<J>(`${BASE}/apis/site/v2/sports/football/nfl/teams/${teamExternalId}/roster`, { cacheMs: 600e3 });
    const out: ProviderPlayer[] = [];
    for (const group of doc.athletes ?? []) {
      if (/practice|suspended/i.test(group.position ?? "")) continue;
      const out_ = /injured|out/i.test(group.position ?? "");
      for (const a of group.items ?? []) {
        const position = mapEspnPosition(a.position?.abbreviation);
        if (!position) continue;
        const injury = a.injuries?.[0]?.status ?? (out_ ? "IR" : null);
        out.push({
          externalId: String(a.id), fullName: a.fullName ?? a.displayName, firstName: a.firstName ?? null, lastName: a.lastName ?? null,
          position, headshotUrl: a.headshot?.href ?? null, jersey: a.jersey ?? null,
          injuryStatus: normaliseInjury(injury), teamExternalId,
        });
      }
    }
    return out;
  }

  async getGameStats(gameExternalId: string): Promise<ProviderGameStats> {
    const doc = await fetchJson<J>(`${BASE}/apis/site/v2/sports/football/nfl/summary?event=${gameExternalId}`, { cacheMs: 15_000 });
    return parseEspnSummary(doc);
  }

  async getRegularSeasonGames(week: number): Promise<RegularSeasonGameRef[]> {
    const sb = await fetchJson<J>(`${BASE}/apis/site/v2/sports/football/nfl/scoreboard?seasontype=2&dates=${this.year}&week=${week}`, { cacheMs: 3600e3 });
    return (sb.events ?? []).map((e: J) => ({
      externalId: String(e.id),
      final: mapEspnStatus(e.competitions?.[0]?.status?.type) === "final",
      teamExternalIds: (e.competitions?.[0]?.competitors ?? []).map((c: J) => String(c.team.id)),
    }));
  }
}

export function normaliseInjury(s: string | null | undefined): string | null {
  if (!s) return null;
  if (/question/i.test(s)) return "Questionable";
  if (/doubt/i.test(s)) return "Doubtful";
  if (/injured reserve|^ir$/i.test(s)) return "IR";
  if (/out|suspend|pup/i.test(s)) return "Out";
  if (/active/i.test(s)) return null;
  return s;
}
