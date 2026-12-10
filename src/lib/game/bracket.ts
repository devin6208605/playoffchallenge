/**
 * NFL postseason pairing rules with reseeding.
 * Wild Card: 2v7, 3v6, 4v5 per conference (1 seed bye), higher seed hosts.
 * Divisional: 1 seed hosts the lowest remaining seed; other two play (higher hosts).
 * Conference: the two remaining teams, higher seed hosts.
 * Super Bowl: AFC champion vs NFC champion (neutral site).
 */
export interface SeededTeam { id: number; seed: number; conference: "AFC" | "NFC" }
export interface Pairing { homeTeamId: number; awayTeamId: number; neutral: boolean }

export function wildCardPairings(teams: SeededTeam[]): Pairing[] {
  const out: Pairing[] = [];
  for (const conf of ["AFC", "NFC"] as const) {
    const bySeed = new Map(teams.filter((t) => t.conference === conf).map((t) => [t.seed, t]));
    for (const [h, a] of [[2, 7], [3, 6], [4, 5]]) {
      const home = bySeed.get(h);
      const away = bySeed.get(a);
      if (home && away) out.push({ homeTeamId: home.id, awayTeamId: away.id, neutral: false });
    }
  }
  return out;
}

/** Pairings for the next round from the teams still alive (per conference reseeding). */
export function reseededPairings(round: 2 | 3, alive: SeededTeam[]): Pairing[] {
  const out: Pairing[] = [];
  for (const conf of ["AFC", "NFC"] as const) {
    const ts = alive.filter((t) => t.conference === conf).sort((a, b) => a.seed - b.seed);
    if (round === 2 && ts.length === 4) {
      out.push({ homeTeamId: ts[0].id, awayTeamId: ts[3].id, neutral: false });
      out.push({ homeTeamId: ts[1].id, awayTeamId: ts[2].id, neutral: false });
    } else if (round === 3 && ts.length === 2) {
      out.push({ homeTeamId: ts[0].id, awayTeamId: ts[1].id, neutral: false });
    }
  }
  return out;
}

export function superBowlPairing(alive: SeededTeam[]): Pairing | null {
  const afc = alive.find((t) => t.conference === "AFC");
  const nfc = alive.find((t) => t.conference === "NFC");
  return afc && nfc ? { homeTeamId: afc.id, awayTeamId: nfc.id, neutral: true } : null;
}
