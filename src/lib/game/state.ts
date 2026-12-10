import type { GameLite, RoundLite, TeamLite } from "./types";

export function winnerOf(g: GameLite): number | null {
  if (g.status !== "final" || g.homeScore == null || g.awayScore == null) return null;
  if (g.homeScore === g.awayScore) return null; // playoff games cannot end tied; treat as undecided
  return g.homeScore > g.awayScore ? g.homeTeamId : g.awayTeamId;
}

export function loserOf(g: GameLite): number | null {
  const w = winnerOf(g);
  if (w == null) return null;
  return w === g.homeTeamId ? g.awayTeamId : g.homeTeamId;
}

/** teamId -> round number in which the team was eliminated (lost a final game). */
export function eliminations(games: GameLite[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const g of games) {
    const l = loserOf(g);
    if (l != null) out.set(l, g.roundNumber);
  }
  return out;
}

export function isRoundComplete(roundNumber: number, games: GameLite[]): boolean {
  const rg = games.filter((g) => g.roundNumber === roundNumber);
  return rg.length > 0 && rg.every((g) => g.status === "final" || g.status === "canceled");
}

/** First round that is not complete (1..4). Returns 5 when the Super Bowl is final. */
export function currentRoundNumber(games: GameLite[]): number {
  for (let r = 1; r <= 4; r++) if (!isRoundComplete(r, games)) return r;
  return 5;
}

/** Teams with a round-1 bye: seeded #1 (no round-1 game) and still in the field. */
export function isByeTeam(team: TeamLite, roundNumber: number, games: GameLite[]): boolean {
  if (roundNumber !== 1 || team.seed == null) return false;
  const roundGames = games.filter((g) => g.roundNumber === 1);
  return !roundGames.some((g) => g.homeTeamId === team.id || g.awayTeamId === team.id) && team.seed === 1;
}

export function teamGame(teamId: number, roundNumber: number, games: GameLite[]): GameLite | null {
  return games.find((g) => g.roundNumber === roundNumber && (g.homeTeamId === teamId || g.awayTeamId === teamId)) ?? null;
}

export function firstKickoff(roundNumber: number, games: GameLite[]): Date | null {
  const ks = games
    .filter((g) => g.roundNumber === roundNumber && g.kickoffAt)
    .map((g) => g.kickoffAt!.getTime());
  return ks.length ? new Date(Math.min(...ks)) : null;
}

export interface TeamRoundStatus {
  kind: "game" | "bye" | "eliminated" | "not_playing";
  game: GameLite | null;
  lockAt: Date | null;
  locked: boolean;
}

/**
 * Where a team stands for a given round, at time `now`.
 *  - game: has a game this round; locks at kickoff, or immediately once in progress / final.
 *    A postponed game with no kickoff stays unlocked until rescheduled.
 *  - bye: round-1 bye; locks at round.byeLockAt or the first Wild Card kickoff.
 *  - eliminated: lost a final game in an earlier round.
 *  - not_playing: no game known for this round yet (e.g. matchups pending).
 */
export function teamRoundStatus(
  team: TeamLite,
  round: RoundLite,
  games: GameLite[],
  now: Date,
): TeamRoundStatus {
  const elim = eliminations(games).get(team.id);
  if (elim != null && elim < round.number) return { kind: "eliminated", game: null, lockAt: null, locked: true };
  const g = teamGame(team.id, round.number, games);
  if (g) {
    if (g.status === "in_progress" || g.status === "final") return { kind: "game", game: g, lockAt: g.kickoffAt, locked: true };
    if (g.status === "canceled") return { kind: "game", game: g, lockAt: g.kickoffAt, locked: true };
    const lockAt = g.kickoffAt;
    const locked = lockAt != null && now.getTime() >= lockAt.getTime() && g.status !== "postponed";
    return { kind: "game", game: g, lockAt, locked };
  }
  if (isByeTeam(team, round.number, games)) {
    const lockAt = round.byeLockAt ?? firstKickoff(1, games);
    return { kind: "bye", game: null, lockAt, locked: lockAt != null && now.getTime() >= lockAt.getTime() };
  }
  return { kind: "not_playing", game: null, lockAt: null, locked: false };
}

/** Can a player of this team be newly added to a lineup for this round right now? */
export function canAdd(status: TeamRoundStatus): { ok: true } | { ok: false; reason: string } {
  switch (status.kind) {
    case "eliminated":
      return { ok: false, reason: "This player's team has been eliminated." };
    case "not_playing":
      return { ok: false, reason: "This player's team has no game scheduled in this round." };
    default:
      return status.locked ? { ok: false, reason: "This player's game has already started (locked)." } : { ok: true };
  }
}
