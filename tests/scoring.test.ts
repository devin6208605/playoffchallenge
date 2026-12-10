import { describe, expect, it } from "vitest";
import { DEFAULT_PPR, parseScoringConfig } from "@/lib/scoring/config";
import { applyMultiplier, scoreDefense, scorePlayer } from "@/lib/scoring/score";
import { computeStreaks, multiplierFor } from "@/lib/scoring/multiplier";
import { emptyDefenseLine, emptyStatLine, type PlayerStatLine } from "@/lib/scoring/types";
import { rankBy } from "@/lib/scoring/rank";

const line = (p: Partial<PlayerStatLine>) => ({ ...emptyStatLine(), ...p });

describe("full PPR scoring", () => {
  it("8 rec / 100 yd / 1 TD = 24 base, 48/72/96 at 2x/3x/4x (test 17, 18)", () => {
    const { base } = scorePlayer(line({ rec: 8, recYds: 100, recTd: 1 }), DEFAULT_PPR);
    expect(base).toBe(24);
    expect([1, 2, 3, 4].map((m) => applyMultiplier(base, m))).toEqual([24, 48, 72, 96]);
  });

  it("awards exactly one point per reception", () => {
    for (const rec of [0, 1, 5, 13]) {
      expect(scorePlayer(line({ rec }), DEFAULT_PPR).base).toBe(rec);
    }
  });

  it("applies PPR and offensive scoring regardless of position (test 19)", () => {
    // A QB catching a pass, an RB throwing a TD, a TE rushing: same stat → same points.
    const trick = line({ rec: 1, recYds: 12, passYds: 20, passTd: 1, rushYds: 9 });
    expect(scorePlayer(trick, DEFAULT_PPR).base).toBe(1 + 1.2 + 0.8 + 4 + 0.9);
  });

  it("uses fractional yardage scoring (test 10)", () => {
    const qb = line({ passYds: 275, passTd: 2, passInt: 1, rushYds: 30 });
    // 11 + 8 - 2 + 3 = 20
    expect(scorePlayer(qb, DEFAULT_PPR).base).toBe(20);
    expect(scorePlayer(line({ passYds: 251, rushYds: 7 }), DEFAULT_PPR).base).toBe(10.74);
    expect(scorePlayer(line({ recYds: 3 }), DEFAULT_PPR).base).toBe(0.3);
  });

  it("multiplies negative points (test 11)", () => {
    const { base } = scorePlayer(line({ passInt: 3, fumblesLost: 1, passYds: 50 }), DEFAULT_PPR);
    expect(base).toBe(-6);
    expect(applyMultiplier(base, 3)).toBe(-18);
    expect(applyMultiplier(-0.5, 4)).toBe(-2);
  });

  it("scores two-point conversions and return TDs", () => {
    expect(scorePlayer(line({ twoPtPass: 1, twoPtRec: 1, twoPtRush: 1 }), DEFAULT_PPR).base).toBe(6);
    expect(scorePlayer(line({ returnTd: 1 }), DEFAULT_PPR).base).toBe(6);
  });

  it("scores kickers (test 12)", () => {
    const k = line({ xpMade: 3, xpAtt: 4, fgMade0to39: 1, fgMade40to49: 1, fgMade50plus: 2, fgAtt: 5 });
    // 3 PAT + 2×3 + 2×5 + miss 0 = 19
    expect(scorePlayer(k, DEFAULT_PPR).base).toBe(19);
  });

  it("scores defense with points-allowed tiers (test 12)", () => {
    const d = { ...emptyDefenseLine(), sacks: 4, interceptions: 2, fumbleRecoveries: 1, defTd: 1, stTd: 1, safeties: 1, blockedKicks: 1, pointsAllowedTotal: 0 };
    expect(scoreDefense(d, DEFAULT_PPR).base).toBe(4 + 4 + 2 + 6 + 6 + 2 + 2 + 10);
    const tiers: [number, number][] = [[0, 10], [1, 7], [6, 7], [7, 4], [13, 4], [14, 1], [20, 1], [21, 0], [27, 0], [28, -1], [34, -1], [35, -4], [52, -4]];
    for (const [pa, pts] of tiers) {
      expect(scoreDefense({ ...emptyDefenseLine(), pointsAllowedTotal: pa }, DEFAULT_PPR).base).toBe(pts);
    }
  });

  it("does not charge a defense for points its own offense gave up on a pick-six", () => {
    const d = { ...emptyDefenseLine(), pointsAllowedTotal: 17, pointsAllowedNonDefensive: 7 };
    expect(scoreDefense(d, DEFAULT_PPR).base).toBe(4); // 10 allowed → 7-13 tier
    const strict = { ...DEFAULT_PPR, dst: { ...DEFAULT_PPR.dst, paExcludesNonDefensiveScores: false } };
    expect(scoreDefense(d, strict).base).toBe(1); // 17 allowed → 14-20 tier
  });

  it("validates custom configs", () => {
    expect(() => parseScoringConfig(DEFAULT_PPR)).not.toThrow();
    const bad = structuredClone(DEFAULT_PPR);
    bad.dst.pointsAllowed = [{ max: 10, points: 1 }, { max: 5, points: 2 }, { max: null, points: 0 }];
    expect(() => parseScoringConfig(bad)).toThrow();
  });
});

describe("consecutive-round multipliers", () => {
  const snaps = (rounds: Record<number, number[]>) =>
    new Map(Object.entries(rounds).map(([r, ids]) => [Number(r), ids.map((playerId, i) => ({ slot: (["QB", "RB1", "RB2"] as const)[i % 3], playerId }))]));

  it("first selection is 1x (test 1); consecutive rounds 2x/3x/4x (test 2); capped at 4", () => {
    const s = computeStreaks(snaps({ 1: [10], 2: [10], 3: [10], 4: [10] }));
    expect([1, 2, 3, 4].map((r) => s.get(r)!.get(10)!.multiplier)).toEqual([1, 2, 3, 4]);
    expect(multiplierFor(7)).toBe(4);
  });

  it("replacement starts at 1x and then grows (test 4)", () => {
    // Allen R1,R2 → Jackson R3,R4
    const s = computeStreaks(snaps({ 1: [1], 2: [1], 3: [2], 4: [2] }));
    expect(s.get(2)!.get(1)!.multiplier).toBe(2);
    expect(s.get(3)!.get(2)!.multiplier).toBe(1);
    expect(s.get(4)!.get(2)!.multiplier).toBe(2);
  });

  it("player returning after a missed round resets to 1x (test 5)", () => {
    const s = computeStreaks(snaps({ 1: [1], 2: [], 3: [1] }));
    expect(s.get(3)!.get(1)!.multiplier).toBe(1);
  });

  it("moving between equivalent slots keeps the streak (test 6)", () => {
    const s = computeStreaks(
      new Map([
        [1, [{ slot: "RB1" as const, playerId: 5 }]],
        [2, [{ slot: "RB2" as const, playerId: 5 }]],
      ]),
    );
    expect(s.get(2)!.get(5)!.multiplier).toBe(2);
  });

  it("bye week: 0 points in R1 but the streak counts (test 3) — 0 + 50 + 75 + 120 = 245", () => {
    const s = computeStreaks(snaps({ 1: [9], 2: [9], 3: [9], 4: [9] }));
    const base = [0, 25, 25, 30];
    const total = base.reduce((t, b, i) => t + applyMultiplier(b, s.get(i + 1)!.get(9)!.multiplier), 0);
    expect(total).toBe(245);
  });

  it("Mahomes example: 20/25/30/22 → 248", () => {
    const s = computeStreaks(snaps({ 1: [7], 2: [7], 3: [7], 4: [7] }));
    const base = [20, 25, 30, 22];
    expect(base.reduce((t, b, i) => t + applyMultiplier(b, s.get(i + 1)!.get(7)!.multiplier), 0)).toBe(248);
  });
});

describe("ranking", () => {
  it("ties share a rank", () => {
    const xs = [{ n: "a", p: 10 }, { n: "b", p: 30 }, { n: "c", p: 10 }, { n: "d", p: 5 }];
    const r = rankBy(xs, (x) => x.p);
    expect(xs.map((x) => r.get(x))).toEqual([2, 1, 2, 4]);
  });
});
