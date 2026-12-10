import type { Db } from "@/lib/db";
import type { GameLite, GameStatus, RoundLite, TeamLite } from "@/lib/game/types";
import { currentRoundNumber, eliminations } from "@/lib/game/state";

export interface Season {
  id: number; slug: string; year: number; name: string; is_demo: boolean; is_active: boolean;
  provider: "espn" | "demo" | "manual"; sim_now: Date | null; scoring_config_id: number;
}
export interface Round { id: number; season_id: number; number: number; name: string; short_name: string; starts_on: string | null; ends_on: string | null; bye_lock_at: Date | null }
export interface Team {
  id: number; season_id: number; external_id: string; abbr: string; location: string; name: string;
  conference: "AFC" | "NFC"; seed: number | null; color: string; alt_color: string; logo_url: string | null;
}
export interface Game {
  id: number; season_id: number; round_id: number; external_id: string; home_team_id: number; away_team_id: number;
  neutral_site: boolean; kickoff_at: Date | null; status: GameStatus; home_score: number | null; away_score: number | null;
  period: number | null; clock: string | null; status_detail: string | null; final_at: Date | null; last_synced_at: Date | null;
}

export interface SeasonContext {
  season: Season;
  rounds: Round[];
  teams: Team[];
  games: Game[];
  now: Date;
  roundByNumber: Map<number, Round>;
  roundById: Map<number, Round>;
  teamById: Map<number, Team>;
  gamesLite: GameLite[];
  teamsLite: TeamLite[];
  roundsLite: RoundLite[];
  /** 1..4, or 5 when the season is over */
  currentRound: number;
  eliminated: Map<number, number>;
}

export function seasonNow(season: Pick<Season, "sim_now">): Date {
  return season.sim_now ? new Date(season.sim_now) : new Date();
}

export async function getSeason(db: Db, id: number): Promise<Season | null> {
  return db.one<Season>(`SELECT * FROM seasons WHERE id = $1`, [id]);
}

export async function listSeasons(db: Db): Promise<Season[]> {
  return db.query<Season>(`SELECT * FROM seasons ORDER BY is_demo, year DESC, id DESC`);
}

export async function defaultSeason(db: Db): Promise<Season | null> {
  return (
    (await db.one<Season>(`SELECT * FROM seasons WHERE is_active AND NOT is_demo LIMIT 1`)) ??
    (await db.one<Season>(`SELECT * FROM seasons ORDER BY is_active DESC, is_demo, year DESC LIMIT 1`))
  );
}

export async function loadSeasonContext(db: Db, seasonId: number): Promise<SeasonContext> {
  const season = await getSeason(db, seasonId);
  if (!season) throw new Error(`Season ${seasonId} not found`);
  const [rounds, teams, games] = await Promise.all([
    db.query<Round>(`SELECT * FROM rounds WHERE season_id = $1 ORDER BY number`, [seasonId]),
    db.query<Team>(`SELECT * FROM teams WHERE season_id = $1 ORDER BY conference, seed NULLS LAST, abbr`, [seasonId]),
    db.query<Game>(`SELECT * FROM games WHERE season_id = $1 ORDER BY kickoff_at NULLS LAST, id`, [seasonId]),
  ]);
  return buildContext(season, rounds, teams, games);
}

export function buildContext(season: Season, rounds: Round[], teams: Team[], games: Game[]): SeasonContext {
  const roundById = new Map(rounds.map((r) => [r.id, r]));
  const gamesLite: GameLite[] = games.map((g) => ({
    id: g.id,
    roundNumber: roundById.get(g.round_id)!.number,
    homeTeamId: g.home_team_id,
    awayTeamId: g.away_team_id,
    kickoffAt: g.kickoff_at ? new Date(g.kickoff_at) : null,
    status: g.status,
    homeScore: g.home_score,
    awayScore: g.away_score,
  }));
  return {
    season,
    rounds,
    teams,
    games,
    now: seasonNow(season),
    roundByNumber: new Map(rounds.map((r) => [r.number, r])),
    roundById,
    teamById: new Map(teams.map((t) => [t.id, t])),
    gamesLite,
    teamsLite: teams.map((t) => ({ id: t.id, conference: t.conference, seed: t.seed })),
    roundsLite: rounds.map((r) => ({ id: r.id, number: r.number, byeLockAt: r.bye_lock_at ? new Date(r.bye_lock_at) : null })),
    currentRound: currentRoundNumber(gamesLite),
    eliminated: eliminations(gamesLite),
  };
}

export const DEFAULT_ROUNDS = [
  { number: 1, name: "Wild Card", short_name: "Wild Card" },
  { number: 2, name: "Divisional", short_name: "Divisional" },
  { number: 3, name: "Conference Championships", short_name: "Conference" },
  { number: 4, name: "Super Bowl", short_name: "Super Bowl" },
];

export async function createSeason(
  db: Db,
  input: { slug: string; year: number; name: string; isDemo: boolean; provider: Season["provider"]; simNow?: Date | null; scoringConfigId: number; roundDates?: { starts_on: string; ends_on: string }[] },
): Promise<Season> {
  return db.tx(async (tx) => {
    const s = await tx.one<Season>(
      `INSERT INTO seasons (slug, year, name, is_demo, provider, sim_now, scoring_config_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [input.slug, input.year, input.name, input.isDemo, input.provider, input.simNow ?? null, input.scoringConfigId],
    );
    for (const r of DEFAULT_ROUNDS) {
      const d = input.roundDates?.[r.number - 1];
      await tx.query(
        `INSERT INTO rounds (season_id, number, name, short_name, starts_on, ends_on) VALUES ($1,$2,$3,$4,$5,$6)`,
        [s!.id, r.number, r.name, r.short_name, d?.starts_on ?? null, d?.ends_on ?? null],
      );
    }
    return s!;
  });
}
