/** Standard competition ranking: ties share a rank, next rank skips (1,1,3). */
export function rankBy<T>(items: T[], score: (t: T) => number): Map<T, number> {
  const sorted = [...items].sort((a, b) => score(b) - score(a));
  const ranks = new Map<T, number>();
  let lastScore: number | null = null;
  let lastRank = 0;
  sorted.forEach((item, i) => {
    const s = Math.round(score(item) * 100);
    if (lastScore === null || s !== lastScore) {
      lastRank = i + 1;
      lastScore = s;
    }
    ranks.set(item, lastRank);
  });
  return ranks;
}
