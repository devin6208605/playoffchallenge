import type { Db } from "@/lib/db";
import { num } from "@/lib/db";
import type { BreakdownItem } from "@/lib/scoring/types";
import { teamView, type TeamView } from "./players";
import type { SeasonContext } from "./season";

export interface PlayerDetail {
  id: number; name: string; position: string; headshotUrl: string | null; jersey: string | null; injury: string | null;
  team: TeamView;
  regular: { games: number; points: number; ppg: number; stats: Record<string, number> };
  games: {
    gameId: number; roundNumber: number; roundName: string; opponent: TeamView; isHome: boolean; kickoffAt: string | null; status: string;
    teamScore: number | null; oppScore: number | null; stats: Record<string, number> | null; base: number | null; breakdown: BreakdownItem[];
  }[];
}

const OFF_KEYS = ["pass_cmp","pass_att","pass_yds","pass_td","pass_int","rush_att","rush_yds","rush_td","targets","rec","rec_yds","rec_td","two_pt_pass","two_pt_rush","two_pt_rec","fumbles_lost","ret_td","xp_made","xp_att","fg_made_0_39","fg_made_40_49","fg_made_50_plus","fg_att"];
const DEF_KEYS = ["sacks","interceptions","fumble_recoveries","def_td","st_td","safeties","blocked_kicks","points_allowed_total","points_allowed_nondef"];

export async function playerDetail(db: Db, ctx: SeasonContext, playerId: number, configId: number): Promise<PlayerDetail | null> {
  const p = await db.one<{ id: number; full_name: string; position: string; headshot_url: string | null; jersey: string | null; injury_status: string | null; team_id: number; reg_games: number; reg_points: number; reg_stats: Record<string, number> }>(
    `SELECT p.id, p.full_name, sp.position, p.headshot_url, sp.jersey, sp.injury_status, sp.team_id, sp.reg_games, sp.reg_points, sp.reg_stats
     FROM players p JOIN season_players sp ON sp.player_id = p.id AND sp.season_id = $2 WHERE p.id = $1`,
    [playerId, ctx.season.id],
  );
  if (!p) return null;
  const team = ctx.teamById.get(p.team_id)!;
  const isDef = p.position === "DEF";
  const games = ctx.games.filter((g) => g.home_team_id === p.team_id || g.away_team_id === p.team_id);
  const out: PlayerDetail["games"] = [];
  for (const g of games) {
    const round = ctx.roundById.get(g.round_id)!;
    const isHome = g.home_team_id === p.team_id;
    const statRow = isDef
      ? await db.one<Record<string, number>>(`SELECT * FROM defense_game_stats WHERE game_id = $1 AND team_id = $2`, [g.id, p.team_id])
      : await db.one<Record<string, number>>(`SELECT * FROM player_game_stats WHERE game_id = $1 AND player_id = $2`, [g.id, p.id]);
    const score = await db.one<{ base_points: number; breakdown: BreakdownItem[] }>(
      `SELECT base_points, breakdown FROM player_round_scores WHERE scoring_config_id = $1 AND round_id = $2 AND player_id = $3`,
      [configId, g.round_id, p.id],
    );
    const keys = isDef ? DEF_KEYS : OFF_KEYS;
    out.push({
      gameId: g.id, roundNumber: round.number, roundName: round.name,
      opponent: teamView(ctx.teamById.get(isHome ? g.away_team_id : g.home_team_id)!), isHome,
      kickoffAt: g.kickoff_at ? new Date(g.kickoff_at).toISOString() : null, status: g.status,
      teamScore: isHome ? g.home_score : g.away_score, oppScore: isHome ? g.away_score : g.home_score,
      stats: statRow ? Object.fromEntries(keys.map((k) => [k, num(statRow[k])])) : null,
      base: score ? num(score.base_points) : g.status === "final" || g.status === "in_progress" ? 0 : null,
      breakdown: score?.breakdown ?? [],
    });
  }
  out.sort((a, b) => a.roundNumber - b.roundNumber);
  const regGames = p.reg_games ?? 0;
  return {
    id: p.id, name: p.full_name, position: p.position, headshotUrl: p.headshot_url, jersey: p.jersey, injury: p.injury_status,
    team: teamView(team),
    regular: { games: regGames, points: num(p.reg_points), ppg: regGames ? Math.round((num(p.reg_points) / regGames) * 10) / 10 : 0, stats: p.reg_stats ?? {} },
    games: out,
  };
}
