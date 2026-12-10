import type { Slot } from "./types";

export interface SnapshotSelection { slot: Slot; playerId: number }

/**
 * Consecutive-round streak for a player being placed in round r, given the
 * finalized snapshot of round r-1. Slot is ignored (RB1↔RB2 keeps the streak).
 */
export function nextStreak(prevRound: { playerId: number; consecutive: number }[] | null, playerId: number): number {
  if (!prevRound) return 1;
  const prev = prevRound.find((s) => s.playerId === playerId);
  return prev ? prev.consecutive + 1 : 1;
}

export function multiplierFor(consecutive: number, maxMultiplier = 4): number {
  return Math.max(1, Math.min(consecutive, maxMultiplier));
}

/**
 * Recompute streaks for every round from lineup snapshots, ordered by round number.
 * Returns a map: roundNumber -> playerId -> { consecutive, multiplier }.
 * This is the single source of truth used for verification and admin recalculation.
 */
export function computeStreaks(
  snapshots: Map<number, SnapshotSelection[]>,
  maxMultiplier = 4,
): Map<number, Map<number, { consecutive: number; multiplier: number }>> {
  const out = new Map<number, Map<number, { consecutive: number; multiplier: number }>>();
  const rounds = [...snapshots.keys()].sort((a, b) => a - b);
  for (const r of rounds) {
    const prev = out.get(r - 1);
    const cur = new Map<number, { consecutive: number; multiplier: number }>();
    for (const sel of snapshots.get(r) ?? []) {
      const consecutive = (prev?.get(sel.playerId)?.consecutive ?? 0) + 1;
      cur.set(sel.playerId, { consecutive, multiplier: multiplierFor(consecutive, maxMultiplier) });
    }
    out.set(r, cur);
  }
  return out;
}
