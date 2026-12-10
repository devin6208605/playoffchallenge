import type { DemoGame, DemoScript } from "@/lib/demo/generate";
import { emptyDefenseLine } from "@/lib/scoring/types";
import type { NflDataProvider, ProviderGame, ProviderGameStats, ProviderPlayer, ProviderTeam, StoredStatLine } from "./types";

/**
 * Replays a pre-generated demo script against a simulated clock.
 * - A game is scheduled before kickoff, in progress for `gameMinutes`, then final.
 * - While in progress, stats and scores are revealed proportionally (rounded down).
 * - A round's games become visible only after the previous round is final (as in reality,
 *   reseeded matchups are not known in advance).
 */
export class DemoProvider implements NflDataProvider {
  readonly name = "demo";
  constructor(private script: DemoScript, private now: Date) {}

  private fraction(g: DemoGame): number {
    const start = new Date(g.kickoffAt).getTime();
    const t = this.now.getTime();
    if (t < start) return 0;
    return Math.min(1, (t - start) / (this.script.gameMinutes * 60e3));
  }

  private roundVisible(round: number): boolean {
    if (round === 1) return true;
    return this.script.games.filter((g) => g.roundNumber === round - 1).every((g) => this.fraction(g) >= 1);
  }

  private toGame(g: DemoGame): ProviderGame {
    const f = this.fraction(g);
    const status = f === 0 ? "scheduled" : f < 1 ? "in_progress" : "final";
    const quarter = Math.min(4, Math.floor(f * 4) + 1);
    return {
      externalId: g.externalId, roundNumber: g.roundNumber, homeTeamExternalId: g.homeTeamExternalId, awayTeamExternalId: g.awayTeamExternalId,
      neutral: g.neutral, kickoffAt: g.kickoffAt, status,
      homeScore: status === "scheduled" ? null : Math.floor(g.homeScore * f),
      awayScore: status === "scheduled" ? null : Math.floor(g.awayScore * f),
      period: status === "in_progress" ? quarter : null,
      clock: status === "in_progress" ? `${Math.max(0, Math.floor(15 - ((f * 4) % 1) * 15))}:00` : null,
      statusDetail: status === "final" ? "Final" : status === "in_progress" ? `Q${quarter}` : null,
    };
  }

  async getPlayoffTeams(): Promise<ProviderTeam[]> {
    return this.script.teams;
  }

  async getPostseasonGames(): Promise<ProviderGame[]> {
    return this.script.games.filter((g) => this.roundVisible(g.roundNumber)).map((g) => this.toGame(g));
  }

  async getRoster(teamExternalId: string): Promise<ProviderPlayer[]> {
    return this.script.players.filter((p) => p.teamExternalId === teamExternalId);
  }

  async getGameStats(gameExternalId: string): Promise<ProviderGameStats> {
    const g = this.script.games.find((x) => x.externalId === gameExternalId);
    if (!g || !this.roundVisible(g.roundNumber)) throw new Error(`Unknown demo game ${gameExternalId}`);
    const f = this.fraction(g);
    const scale = (s: StoredStatLine): StoredStatLine =>
      Object.fromEntries(Object.entries(s).map(([k, v]) => [k, Math.floor((v as number) * f)])) as unknown as StoredStatLine;
    const game = this.toGame(g);
    return {
      game,
      players: f === 0 ? [] : g.players.map((p) => ({ ...p, stats: f >= 1 ? p.stats : scale(p.stats) })),
      defenses: f === 0 ? [] : g.defenses.map((d) => ({
        teamExternalId: d.teamExternalId,
        stats: f >= 1 ? d.stats : {
          ...emptyDefenseLine(),
          sacks: Math.floor(d.stats.sacks * f), interceptions: Math.floor(d.stats.interceptions * f),
          fumbleRecoveries: Math.floor(d.stats.fumbleRecoveries * f), defTd: Math.floor(d.stats.defTd * f), stTd: Math.floor(d.stats.stTd * f),
          safeties: Math.floor(d.stats.safeties * f), blockedKicks: Math.floor(d.stats.blockedKicks * f),
          pointsAllowedTotal: (d.teamExternalId === g.homeTeamExternalId ? game.awayScore : game.homeScore) ?? 0,
          pointsAllowedNonDefensive: Math.floor(d.stats.pointsAllowedNonDefensive * f),
        },
      })),
      warnings: [],
    };
  }
}
