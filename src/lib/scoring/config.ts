import { z } from "zod";

/** A points-allowed tier: applies when pointsAllowed <= max (max null = no upper bound). */
const tier = z.object({ max: z.number().int().nullable(), points: z.number() });

export const scoringConfigSchema = z.object({
  offense: z.object({
    passYds: z.number(),
    passTd: z.number(),
    passInt: z.number(),
    rushYds: z.number(),
    rushTd: z.number(),
    rec: z.number(),
    recYds: z.number(),
    recTd: z.number(),
    twoPt: z.number(),
    fumbleLost: z.number(),
    returnTd: z.number(),
  }),
  kicker: z.object({
    xpMade: z.number(),
    xpMissed: z.number(),
    fg0to49: z.number(),
    fg50plus: z.number(),
    fgMissed: z.number(),
  }),
  dst: z.object({
    sack: z.number(),
    interception: z.number(),
    fumbleRecovery: z.number(),
    defTd: z.number(),
    stTd: z.number(),
    safety: z.number(),
    blockedKick: z.number(),
    paExcludesNonDefensiveScores: z.boolean(),
    pointsAllowed: z.array(tier).min(1),
  }),
  maxMultiplier: z.number().int().min(1).max(4),
});

export type ScoringConfig = z.infer<typeof scoringConfigSchema>;

/** Default: full PPR. One point per reception, before multipliers. */
export const DEFAULT_PPR: ScoringConfig = {
  offense: {
    passYds: 0.04,
    passTd: 4,
    passInt: -2,
    rushYds: 0.1,
    rushTd: 6,
    rec: 1,
    recYds: 0.1,
    recTd: 6,
    twoPt: 2,
    fumbleLost: -2,
    returnTd: 6,
  },
  kicker: { xpMade: 1, xpMissed: 0, fg0to49: 3, fg50plus: 5, fgMissed: 0 },
  dst: {
    sack: 1,
    interception: 2,
    fumbleRecovery: 2,
    defTd: 6,
    stTd: 6,
    safety: 2,
    blockedKick: 2,
    paExcludesNonDefensiveScores: true,
    pointsAllowed: [
      { max: 0, points: 10 },
      { max: 6, points: 7 },
      { max: 13, points: 4 },
      { max: 20, points: 1 },
      { max: 27, points: 0 },
      { max: 34, points: -1 },
      { max: null, points: -4 },
    ],
  },
  maxMultiplier: 4,
};

export function parseScoringConfig(raw: unknown): ScoringConfig {
  const cfg = scoringConfigSchema.parse(raw);
  const tiers = cfg.dst.pointsAllowed;
  for (let i = 1; i < tiers.length; i++) {
    const prev = tiers[i - 1].max;
    const cur = tiers[i].max;
    if (prev === null || (cur !== null && cur <= prev)) {
      throw new Error("pointsAllowed tiers must be in ascending order with only the last tier open-ended");
    }
  }
  if (tiers[tiers.length - 1].max !== null) throw new Error("last pointsAllowed tier must have max = null");
  return cfg;
}
