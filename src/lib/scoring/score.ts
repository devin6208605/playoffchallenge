import type { ScoringConfig } from "./config";
import type { BreakdownItem, DefenseStatLine, PlayerStatLine, ScoreResult } from "./types";

/** Round to 2 decimals without binary float artifacts (e.g. 0.04 * 275 = 11.000000000000002). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function add(items: BreakdownItem[], label: string, stat: number, perUnit: number) {
  if (!stat) return;
  items.push({ label, stat, points: round2(stat * perUnit) });
}

/**
 * Base fantasy points for an individual player (any offensive position or kicker).
 * Offensive stats count regardless of the player's fantasy position (a WR's passing TD scores).
 */
export function scorePlayer(s: PlayerStatLine, cfg: ScoringConfig): ScoreResult {
  const o = cfg.offense;
  const k = cfg.kicker;
  const items: BreakdownItem[] = [];
  add(items, "Passing yards", s.passYds, o.passYds);
  add(items, "Passing TD", s.passTd, o.passTd);
  add(items, "Interceptions", s.passInt, o.passInt);
  add(items, "Rushing yards", s.rushYds, o.rushYds);
  add(items, "Rushing TD", s.rushTd, o.rushTd);
  add(items, "Receptions", s.rec, o.rec);
  add(items, "Receiving yards", s.recYds, o.recYds);
  add(items, "Receiving TD", s.recTd, o.recTd);
  add(items, "2-pt conversions", s.twoPtPass + s.twoPtRush + s.twoPtRec, o.twoPt);
  add(items, "Fumbles lost", s.fumblesLost, o.fumbleLost);
  add(items, "Return TD", s.returnTd, o.returnTd);
  add(items, "PAT made", s.xpMade, k.xpMade);
  add(items, "PAT missed", Math.max(0, s.xpAtt - s.xpMade), k.xpMissed);
  add(items, "FG made 0–49", s.fgMade0to39 + s.fgMade40to49, k.fg0to49);
  add(items, "FG made 50+", s.fgMade50plus, k.fg50plus);
  const fgMade = s.fgMade0to39 + s.fgMade40to49 + s.fgMade50plus;
  add(items, "FG missed", Math.max(0, s.fgAtt - fgMade), k.fgMissed);
  return { base: round2(items.reduce((t, i) => t + i.points, 0)), breakdown: items.filter((i) => i.points !== 0 || i.stat !== 0) };
}

export function pointsAllowedFor(d: DefenseStatLine, cfg: ScoringConfig): number {
  return cfg.dst.paExcludesNonDefensiveScores
    ? Math.max(0, d.pointsAllowedTotal - d.pointsAllowedNonDefensive)
    : d.pointsAllowedTotal;
}

export function pointsAllowedTier(pa: number, cfg: ScoringConfig): number {
  for (const t of cfg.dst.pointsAllowed) if (t.max === null || pa <= t.max) return t.points;
  return 0;
}

/** Base fantasy points for a team defense / special teams unit. */
export function scoreDefense(d: DefenseStatLine, cfg: ScoringConfig): ScoreResult {
  const c = cfg.dst;
  const items: BreakdownItem[] = [];
  add(items, "Sacks", d.sacks, c.sack);
  add(items, "Interceptions", d.interceptions, c.interception);
  add(items, "Fumble recoveries", d.fumbleRecoveries, c.fumbleRecovery);
  add(items, "Defensive TD", d.defTd, c.defTd);
  add(items, "Special teams TD", d.stTd, c.stTd);
  add(items, "Safeties", d.safeties, c.safety);
  add(items, "Blocked kicks", d.blockedKicks, c.blockedKick);
  const pa = pointsAllowedFor(d, cfg);
  items.push({ label: "Points allowed", stat: pa, points: pointsAllowedTier(pa, cfg) });
  return { base: round2(items.reduce((t, i) => t + i.points, 0)), breakdown: items };
}

/** Awarded points = base × multiplier (negative bases are multiplied too). */
export function applyMultiplier(base: number, multiplier: number): number {
  return round2(base * multiplier);
}
