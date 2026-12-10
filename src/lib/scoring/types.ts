export type Position = "QB" | "RB" | "WR" | "TE" | "K" | "DEF";
export const SLOTS = ["QB", "RB1", "RB2", "WR1", "WR2", "TE", "K", "DEF"] as const;
export type Slot = (typeof SLOTS)[number];

export const SLOT_POSITION: Record<Slot, Position> = {
  QB: "QB", RB1: "RB", RB2: "RB", WR1: "WR", WR2: "WR", TE: "TE", K: "K", DEF: "DEF",
};

/** Raw individual statistics for one player in one game. All counts are integers. */
export interface PlayerStatLine {
  passYds: number; passTd: number; passInt: number;
  rushYds: number; rushTd: number;
  rec: number; recYds: number; recTd: number;
  twoPtPass: number; twoPtRush: number; twoPtRec: number;
  fumblesLost: number; returnTd: number;
  xpMade: number; xpAtt: number;
  fgMade0to39: number; fgMade40to49: number; fgMade50plus: number; fgAtt: number;
}

/** Raw team defense / special teams statistics for one game. */
export interface DefenseStatLine {
  sacks: number; interceptions: number; fumbleRecoveries: number;
  defTd: number; stTd: number; safeties: number; blockedKicks: number;
  pointsAllowedTotal: number;
  /** Opponent points that came from its own defensive / special-teams return scores. */
  pointsAllowedNonDefensive: number;
}

export interface BreakdownItem { label: string; stat: number; points: number }

export interface ScoreResult { base: number; breakdown: BreakdownItem[] }

export function emptyStatLine(): PlayerStatLine {
  return {
    passYds: 0, passTd: 0, passInt: 0, rushYds: 0, rushTd: 0, rec: 0, recYds: 0, recTd: 0,
    twoPtPass: 0, twoPtRush: 0, twoPtRec: 0, fumblesLost: 0, returnTd: 0,
    xpMade: 0, xpAtt: 0, fgMade0to39: 0, fgMade40to49: 0, fgMade50plus: 0, fgAtt: 0,
  };
}

export function emptyDefenseLine(): DefenseStatLine {
  return {
    sacks: 0, interceptions: 0, fumbleRecoveries: 0, defTd: 0, stTd: 0, safeties: 0,
    blockedKicks: 0, pointsAllowedTotal: 0, pointsAllowedNonDefensive: 0,
  };
}
