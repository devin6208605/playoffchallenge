import { describe, expect, it } from "vitest";
import { canAdd, currentRoundNumber, eliminations, teamRoundStatus } from "@/lib/game/state";
import { reseededPairings, wildCardPairings, type SeededTeam } from "@/lib/game/bracket";
import type { GameLite, RoundLite, TeamLite } from "@/lib/game/types";

const t = (id: number, seed: number, conference: "AFC" | "NFC" = "AFC"): TeamLite => ({ id, seed, conference });
const kick = new Date("2027-01-09T21:30:00Z");
const g = (p: Partial<GameLite>): GameLite => ({
  id: 1, roundNumber: 1, homeTeamId: 2, awayTeamId: 7, kickoffAt: kick, status: "scheduled", homeScore: null, awayScore: null, ...p,
});
const r1: RoundLite = { id: 1, number: 1, byeLockAt: null };
const r2: RoundLite = { id: 2, number: 2, byeLockAt: null };

describe("locking (test 8)", () => {
  const games = [g({})];
  it("unlocked before kickoff, locked at kickoff", () => {
    expect(teamRoundStatus(t(2, 2), r1, games, new Date(kick.getTime() - 1)).locked).toBe(false);
    expect(teamRoundStatus(t(2, 2), r1, games, kick).locked).toBe(true);
  });
  it("locks as soon as the game is in progress even if the clock says otherwise", () => {
    const s = teamRoundStatus(t(2, 2), r1, [g({ status: "in_progress" })], new Date(kick.getTime() - 3600e3));
    expect(s.locked).toBe(true);
    expect(canAdd(s).ok).toBe(false);
  });
  it("bye teams lock at the first Wild Card kickoff, or a configured time", () => {
    const early = g({ id: 2, kickoffAt: new Date("2027-01-09T18:00:00Z"), homeTeamId: 3, awayTeamId: 6 });
    const s = teamRoundStatus(t(1, 1), r1, [g({}), early], new Date("2027-01-09T18:00:00Z"));
    expect(s.kind).toBe("bye");
    expect(s.locked).toBe(true);
    const custom = { ...r1, byeLockAt: new Date("2027-01-10T00:00:00Z") };
    expect(teamRoundStatus(t(1, 1), custom, [g({}), early], new Date("2027-01-09T19:00:00Z")).locked).toBe(false);
  });
});

describe("postponed / rescheduled games (test 16)", () => {
  it("a postponed game with no kickoff is unlocked; rescheduling moves the lock", () => {
    const past = new Date(kick.getTime() + 3600e3);
    expect(teamRoundStatus(t(2, 2), r1, [g({ status: "postponed", kickoffAt: null })], past).locked).toBe(false);
    expect(teamRoundStatus(t(2, 2), r1, [g({ status: "postponed", kickoffAt: kick })], past).locked).toBe(false);
    const later = new Date("2027-01-11T01:00:00Z");
    const resched = [g({ status: "scheduled", kickoffAt: later })];
    expect(teamRoundStatus(t(2, 2), r1, resched, past).locked).toBe(false);
    expect(teamRoundStatus(t(2, 2), r1, resched, later).locked).toBe(true);
  });
  it("a round with a postponed game is not complete", () => {
    const games = [g({ status: "final", homeScore: 20, awayScore: 10 }), g({ id: 2, homeTeamId: 3, awayTeamId: 6, status: "postponed" })];
    expect(currentRoundNumber(games)).toBe(1);
  });
});

describe("eliminations (test 7)", () => {
  it("the loser of a final game is unavailable in later rounds", () => {
    const games = [g({ status: "final", homeScore: 17, awayScore: 24 })];
    expect(eliminations(games).get(2)).toBe(1);
    const s = teamRoundStatus(t(2, 2), r2, games, kick);
    expect(s.kind).toBe("eliminated");
    expect(canAdd(s)).toEqual({ ok: false, reason: expect.stringContaining("eliminated") });
    // the winner (7) has no round-2 game yet → not addable until matchups exist
    expect(teamRoundStatus(t(7, 7), r2, games, kick).kind).toBe("not_playing");
  });
  it("current round advances only when every game is final", () => {
    expect(currentRoundNumber([g({ status: "final", homeScore: 1, awayScore: 0 })])).toBe(2);
  });
});

describe("reseeding", () => {
  const field: SeededTeam[] = [1, 2, 3, 4, 5, 6, 7].map((s) => ({ id: s, seed: s, conference: "AFC" as const }));
  it("wild card is 2v7, 3v6, 4v5", () => {
    expect(wildCardPairings(field).map((p) => [p.homeTeamId, p.awayTeamId])).toEqual([[2, 7], [3, 6], [4, 5]]);
  });
  it("the 1 seed hosts the lowest remaining seed", () => {
    const alive = field.filter((f) => [1, 2, 6, 7].includes(f.seed));
    expect(reseededPairings(2, alive).map((p) => [p.homeTeamId, p.awayTeamId])).toEqual([[1, 7], [2, 6]]);
  });
});
