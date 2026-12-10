import type { GameStatus } from "@/lib/game/types";
import type { DefenseStatLine, PlayerStatLine, Position } from "@/lib/scoring/types";

/**
 * Provider-neutral data shapes. Every provider maps its API into these;
 * nothing downstream (sync, scoring, UI) knows which provider produced them.
 * All ids are the provider's stable external ids (never names).
 */
export interface ProviderTeam {
  externalId: string; abbr: string; location: string; name: string;
  conference: "AFC" | "NFC"; seed: number; color: string; altColor: string; logoUrl: string | null;
}

export interface ProviderPlayer {
  externalId: string; fullName: string; firstName: string | null; lastName: string | null;
  position: Position; headshotUrl: string | null; jersey: string | null;
  injuryStatus: string | null; teamExternalId: string;
}

export interface ProviderGame {
  externalId: string; roundNumber: number;
  homeTeamExternalId: string; awayTeamExternalId: string; neutral: boolean;
  kickoffAt: string | null; status: GameStatus;
  homeScore: number | null; awayScore: number | null;
  period: number | null; clock: string | null; statusDetail: string | null;
}

export type StoredStatLine = PlayerStatLine & { passAtt: number; passCmp: number; rushAtt: number; targets: number; fumbles: number };

export interface ProviderPlayerStats {
  playerExternalId: string; fullName: string; teamExternalId: string;
  positionHint: Position | null; headshotUrl: string | null;
  stats: StoredStatLine;
}

export interface ProviderDefenseStats { teamExternalId: string; stats: DefenseStatLine }

export interface ProviderGameStats {
  game: Omit<ProviderGame, "roundNumber"> & { roundNumber: number | null };
  players: ProviderPlayerStats[];
  defenses: ProviderDefenseStats[];
  warnings: string[];
}

export interface RegularSeasonGameRef { externalId: string; final: boolean; teamExternalIds: string[] }

export interface NflDataProvider {
  readonly name: string;
  /** The 14 seeded playoff teams (7 per conference). */
  getPlayoffTeams(): Promise<ProviderTeam[]>;
  /** All known postseason games (rounds 1-4). Later rounds appear once matchups are set. */
  getPostseasonGames(): Promise<ProviderGame[]>;
  /** Fantasy-eligible players (QB/RB/WR/TE/K) on a team, with injury designations. */
  getRoster(teamExternalId: string): Promise<ProviderPlayer[]>;
  /** Box score for one game (live or final). */
  getGameStats(gameExternalId: string): Promise<ProviderGameStats>;
  /** Optional: regular-season games for a week, used to build season PPR totals. */
  regularSeasonWeeks?: number;
  getRegularSeasonGames?(week: number): Promise<RegularSeasonGameRef[]>;
}

export class ProviderError extends Error {
  constructor(message: string, public retriable = true) {
    super(message);
  }
}
