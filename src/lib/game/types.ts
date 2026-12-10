export type GameStatus = "scheduled" | "in_progress" | "final" | "postponed" | "canceled";

export interface GameLite {
  id: number;
  roundNumber: number;
  homeTeamId: number;
  awayTeamId: number;
  kickoffAt: Date | null;
  status: GameStatus;
  homeScore: number | null;
  awayScore: number | null;
}

export interface TeamLite {
  id: number;
  conference: "AFC" | "NFC";
  seed: number | null;
}

export interface RoundLite {
  id: number;
  number: number;
  byeLockAt: Date | null;
}
