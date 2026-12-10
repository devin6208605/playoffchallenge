/**
 * Fictional demo season generator. Produces a complete, deterministic playoff "script":
 * 14 fictional teams, players at every position, regular-season totals, and every playoff
 * game (with reseeding) including box-score stats. The DemoProvider reveals it against a
 * simulated clock, so the rest of the app treats it exactly like live data.
 * All names are invented; no real teams or players are used.
 */
import { reseededPairings, superBowlPairing, wildCardPairings, type SeededTeam } from "@/lib/game/bracket";
import { emptyDefenseLine, type Position } from "@/lib/scoring/types";
import type { ProviderDefenseStats, ProviderPlayer, ProviderPlayerStats, ProviderTeam, StoredStatLine } from "@/lib/providers/types";

export interface DemoPlayer extends ProviderPlayer { talent: number; regGames: number; regStats: StoredStatLine }
export interface DemoGame {
  externalId: string; roundNumber: number; homeTeamExternalId: string; awayTeamExternalId: string; neutral: boolean;
  kickoffAt: string; homeScore: number; awayScore: number;
  players: ProviderPlayerStats[]; defenses: ProviderDefenseStats[];
}
export interface DemoScript { version: 1; seed: number; gameMinutes: number; teams: ProviderTeam[]; players: DemoPlayer[]; games: DemoGame[] }

export const DEMO_TEAMS: Omit<ProviderTeam, "logoUrl">[] = [
  { externalId: "demo-bay", abbr: "BAY", location: "Bayport", name: "Mariners", conference: "AFC", seed: 1, color: "0b4f6c", altColor: "f2c14e" },
  { externalId: "demo-frg", abbr: "FRG", location: "Iron City", name: "Forge", conference: "AFC", seed: 2, color: "8c2f39", altColor: "d9d9d9" },
  { externalId: "demo-rwd", abbr: "RWD", location: "Redwood", name: "Timber", conference: "AFC", seed: 3, color: "2d6a4f", altColor: "e9c46a" },
  { externalId: "demo-cap", abbr: "CAP", location: "Capital", name: "Sentinels", conference: "AFC", seed: 4, color: "1d3557", altColor: "e63946" },
  { externalId: "demo-lak", abbr: "LAK", location: "Lakeshore", name: "Gales", conference: "AFC", seed: 5, color: "00838f", altColor: "ffffff" },
  { externalId: "demo-msa", abbr: "MSA", location: "Mesa", name: "Scorpions", conference: "AFC", seed: 6, color: "c1440e", altColor: "1b1b1b" },
  { externalId: "demo-nrt", abbr: "NRT", location: "Northfield", name: "Huskies", conference: "AFC", seed: 7, color: "4a4e69", altColor: "c9ada7" },
  { externalId: "demo-sum", abbr: "SUM", location: "Summit", name: "Peaks", conference: "NFC", seed: 1, color: "3a0ca3", altColor: "f8f9fa" },
  { externalId: "demo-dlt", abbr: "DLT", location: "Delta", name: "Gators", conference: "NFC", seed: 2, color: "386641", altColor: "f2e8cf" },
  { externalId: "demo-pra", abbr: "PRA", location: "Prairie", name: "Comets", conference: "NFC", seed: 3, color: "bc6c25", altColor: "283618" },
  { externalId: "demo-cst", abbr: "CST", location: "Coastline", name: "Sharks", conference: "NFC", seed: 4, color: "0077b6", altColor: "caf0f8" },
  { externalId: "demo-grn", abbr: "GRN", location: "Granite", name: "Miners", conference: "NFC", seed: 5, color: "495057", altColor: "ffd166" },
  { externalId: "demo-blu", abbr: "BLU", location: "Bluegrass", name: "Thunder", conference: "NFC", seed: 6, color: "1e40af", altColor: "fde047" },
  { externalId: "demo-cyn", abbr: "CYN", location: "Canyon", name: "Coyotes", conference: "NFC", seed: 7, color: "9c6644", altColor: "ede0d4" },
];

const FIRST = ["Marcus","Tyler","Jalen","Devon","Caleb","Andre","Malik","Trey","Brandon","Isaiah","Darius","Cole","Xavier","Jordan","Elijah","Quentin","Rashad","Bryce","Mason","Terrell","Grant","Nico","Dante","Omar","Reggie","Silas","Corey","Luke","Evan","Kendall","Jamal","Tristan","Hunter","Miles","Desmond","Felix","Graham","Lamont","Reid","Sterling"];
const LAST = ["Hollins","Barrett","Whitfield","Okafor","Prescott","Delaney","Fairbanks","Kingsley","Mercer","Ashby","Calloway","Durant","Ellison","Fontaine","Galloway","Hargrove","Ivers","Jettison","Kincaid","Lockhart","Maddox","Northcutt","Oduya","Pembrook","Quarles","Radcliffe","Stallings","Thibodeaux","Underwood","Vance","Westbrook","Yarbrough","Zeller","Brightwater","Coldwell","Dunmore","Easton","Finch","Garrity","Holloway","Ingram","Jessup","Kessler","Langford","Moreau","Nash","Orton","Pryor","Rourke","Sutter"];

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function emptyStored(): StoredStatLine {
  return {
    passAtt: 0, passCmp: 0, passYds: 0, passTd: 0, passInt: 0, rushAtt: 0, rushYds: 0, rushTd: 0, targets: 0, rec: 0, recYds: 0, recTd: 0,
    twoPtPass: 0, twoPtRush: 0, twoPtRec: 0, fumbles: 0, fumblesLost: 0, returnTd: 0, xpMade: 0, xpAtt: 0,
    fgMade0to39: 0, fgMade40to49: 0, fgMade50plus: 0, fgAtt: 0,
  };
}

/** UTC kickoffs. Wild Card weekend Sat–Mon, Divisional Sat–Sun, Conference Sun, Super Bowl two weeks later. */
export function demoKickoffs(year: number): Record<number, string[]> {
  const y = year + 1;
  return {
    1: [`${y}-01-09T21:30:00Z`, `${y}-01-10T01:00:00Z`, `${y}-01-10T18:00:00Z`, `${y}-01-10T21:30:00Z`, `${y}-01-11T01:15:00Z`, `${y}-01-12T01:15:00Z`],
    2: [`${y}-01-16T21:30:00Z`, `${y}-01-17T01:15:00Z`, `${y}-01-17T20:00:00Z`, `${y}-01-17T23:30:00Z`],
    3: [`${y}-01-24T20:00:00Z`, `${y}-01-24T23:30:00Z`],
    4: [`${y}-02-07T23:30:00Z`],
  };
}

export function generateDemoScript(year = 2026, seed = 2027): DemoScript {
  const rand = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const usedNames = new Set<string>();
  const name = () => {
    for (;;) {
      const f = pick(FIRST);
      const l = pick(LAST);
      if (!usedNames.has(f + l)) {
        usedNames.add(f + l);
        return [f, l] as const;
      }
    }
  };

  const teams: ProviderTeam[] = DEMO_TEAMS.map((t) => ({ ...t, logoUrl: null }));
  const players: DemoPlayer[] = [];
  const depth: [Position, number][] = [["QB", 2], ["RB", 3], ["WR", 4], ["TE", 2], ["K", 1]];
  let pid = 1;
  for (const t of teams) {
    const teamBoost = (8 - t.seed) * 0.03;
    for (const [pos, n] of depth) {
      for (let i = 0; i < n; i++) {
        const [first, last] = name();
        const talent = Math.max(0.1, (i === 0 ? 1 : i === 1 ? 0.55 : 0.3) + teamBoost + (rand() - 0.5) * 0.3);
        const games = between(13, 17);
        const reg = emptyStored();
        // season totals scaled from per-game expectations
        if (pos === "QB" && i === 0) Object.assign(reg, { passAtt: 34 * games, passCmp: 22 * games, passYds: Math.round(245 * talent * games), passTd: Math.round(1.8 * talent * games), passInt: Math.round(0.7 * games), rushAtt: 4 * games, rushYds: Math.round(18 * talent * games), rushTd: Math.round(0.2 * games) });
        if (pos === "RB") Object.assign(reg, { rushAtt: Math.round(15 * talent * games), rushYds: Math.round(70 * talent * games), rushTd: Math.round(0.6 * talent * games), targets: Math.round(4 * talent * games), rec: Math.round(3 * talent * games), recYds: Math.round(22 * talent * games), recTd: Math.round(0.1 * games), fumbles: 1, fumblesLost: between(0, 1) });
        if (pos === "WR") Object.assign(reg, { targets: Math.round(8 * talent * games), rec: Math.round(5.5 * talent * games), recYds: Math.round(72 * talent * games), recTd: Math.round(0.5 * talent * games) });
        if (pos === "TE") Object.assign(reg, { targets: Math.round(6 * talent * games), rec: Math.round(4.2 * talent * games), recYds: Math.round(45 * talent * games), recTd: Math.round(0.35 * talent * games) });
        if (pos === "K") Object.assign(reg, { xpAtt: 3 * games, xpMade: 3 * games - 1, fgAtt: 2 * games, fgMade0to39: games, fgMade40to49: Math.round(0.6 * games), fgMade50plus: Math.round(0.3 * games) });
        players.push({
          externalId: `demo-p${pid++}`, fullName: `${first} ${last}`, firstName: first, lastName: last, position: pos,
          headshotUrl: null, jersey: String(between(1, 89)),
          injuryStatus: rand() < 0.08 ? pick(["Questionable", "Questionable", "Doubtful", "Out"]) : null,
          teamExternalId: t.externalId, talent, regGames: games, regStats: reg,
        });
      }
    }
  }

  const kick = demoKickoffs(year);
  const byId = new Map(teams.map((t, i) => [t.externalId, i + 1]));
  const seeded: SeededTeam[] = teams.map((t, i) => ({ id: i + 1, seed: t.seed, conference: t.conference }));
  const extOf = (id: number) => teams[id - 1].externalId;
  const games: DemoGame[] = [];

  const simulate = (round: number, homeId: number, awayId: number, neutral: boolean, kickoffAt: string, gi: number): DemoGame => {
    const sides = [extOf(homeId), extOf(awayId)];
    const lines = new Map<string, ProviderPlayerStats>();
    const line = (p: DemoPlayer) => {
      let l = lines.get(p.externalId);
      if (!l) {
        l = { playerExternalId: p.externalId, fullName: p.fullName, teamExternalId: p.teamExternalId, positionHint: p.position, headshotUrl: null, stats: emptyStored() };
        lines.set(p.externalId, l);
      }
      return l.stats;
    };
    const scores: number[] = [0, 0];
    const dst = [emptyDefenseLine(), emptyDefenseLine()];
    sides.forEach((ext, side) => {
      const roster = players.filter((p) => p.teamExternalId === ext && p.injuryStatus !== "Out");
      const of = (pos: Position) => roster.filter((p) => p.position === pos);
      const qb = of("QB")[0];
      const rbs = of("RB"), wrs = of("WR"), tes = of("TE"), k = of("K")[0];
      const seedEdge = (8 - teams[(side === 0 ? homeId : awayId) - 1].seed) * 0.04 + (side === 0 && !neutral ? 0.05 : 0);
      const form = 0.75 + rand() * 0.6 + seedEdge;
      // passing game
      const q = line(qb);
      q.passAtt = between(26, 42); q.passCmp = Math.round(q.passAtt * (0.55 + rand() * 0.2));
      q.passInt = rand() < 0.45 ? between(1, 2) : 0;
      const targets = [...wrs, ...wrs.slice(0, 2), ...tes, ...rbs.slice(0, 2)];
      let passYds = 0;
      for (let c = 0; c < q.passCmp; c++) {
        const r = pick(targets);
        const yd = Math.max(-2, Math.round((4 + rand() * 14) * form * (0.7 + r.talent * 0.4)));
        const s = line(r);
        s.rec++; s.targets++; s.recYds += yd; passYds += yd;
      }
      q.passYds = passYds;
      const passTds = Math.max(0, Math.round(rand() * 3.2 * form - 0.4));
      for (let i = 0; i < passTds; i++) {
        const r = pick(targets);
        line(r).recTd++;
        if (line(r).rec === 0) { line(r).rec = 1; line(r).recYds += between(3, 25); q.passYds += line(r).recYds; }
      }
      q.passTd = passTds;
      // rushing
      const rush = [rbs[0], rbs[0], rbs[0], rbs[1], rbs[1], rbs[2], qb];
      const carries = between(20, 32);
      for (let c = 0; c < carries; c++) {
        const r = pick(rush);
        const s = line(r);
        s.rushAtt++; s.rushYds += Math.round((rand() * 9 - 1.5) * form);
      }
      const rushTds = Math.max(0, Math.round(rand() * 2.2 * form - 0.5));
      for (let i = 0; i < rushTds; i++) line(pick(rush)).rushTd++;
      if (rand() < 0.35) { const r = pick(rbs); line(r).fumbles++; line(r).fumblesLost++; }
      // kicking
      const tds = passTds + rushTds;
      const ks = line(k);
      ks.xpAtt = tds; ks.xpMade = tds - (tds > 0 && rand() < 0.08 ? 1 : 0);
      const fga = between(0, 4);
      ks.fgAtt = fga;
      let fgPts = 0;
      for (let i = 0; i < fga; i++) {
        const dist = between(22, 57);
        if (rand() < (dist >= 50 ? 0.62 : 0.88)) {
          fgPts += 3;
          if (dist >= 50) ks.fgMade50plus++;
          else if (dist >= 40) ks.fgMade40to49++;
          else ks.fgMade0to39++;
        }
      }
      scores[side] = tds * 6 + ks.xpMade + fgPts;
    });
    // defense: what each side's defense did to the other offense
    sides.forEach((ext, side) => {
      const opp = 1 - side;
      const oppLines = [...lines.values()].filter((l) => l.teamExternalId === sides[opp]);
      const d = dst[side];
      d.sacks = between(0, 6);
      d.interceptions = oppLines.reduce((t, l) => t + l.stats.passInt, 0);
      d.fumbleRecoveries = oppLines.reduce((t, l) => t + l.stats.fumblesLost, 0);
      if (rand() < 0.1) { d.defTd = 1; scores[side] += 7; dst[opp].pointsAllowedNonDefensive += 7; }
      if (rand() < 0.04) { d.stTd = 1; scores[side] += 7; dst[opp].pointsAllowedNonDefensive += 7; }
      if (rand() < 0.04) { d.safeties = 1; scores[side] += 2; dst[opp].pointsAllowedNonDefensive += 2; }
      if (rand() < 0.06) d.blockedKicks = 1;
    });
    if (scores[0] === scores[1]) {
      // overtime field goal for the better seed
      const side = teams[homeId - 1].seed <= teams[awayId - 1].seed ? 0 : 1;
      const k = players.find((p) => p.teamExternalId === sides[side] && p.position === "K")!;
      line(k).fgAtt++; line(k).fgMade0to39++;
      scores[side] += 3;
    }
    dst[0].pointsAllowedTotal = scores[1];
    dst[1].pointsAllowedTotal = scores[0];
    return {
      externalId: `demo-g${round}${gi}`, roundNumber: round, homeTeamExternalId: sides[0], awayTeamExternalId: sides[1], neutral, kickoffAt,
      homeScore: scores[0], awayScore: scores[1],
      players: [...lines.values()],
      defenses: [{ teamExternalId: sides[0], stats: dst[0] }, { teamExternalId: sides[1], stats: dst[1] }],
    };
  };

  const winners = (round: number) =>
    games.filter((g) => g.roundNumber === round).map((g) => byId.get(g.homeScore > g.awayScore ? g.homeTeamExternalId : g.awayTeamExternalId)!);

  // Interleave conferences across the kickoff slots, like a real schedule
  const order = (ps: { homeTeamId: number; awayTeamId: number; neutral: boolean }[]) => {
    const afc = ps.filter((p) => seeded[p.homeTeamId - 1].conference === "AFC");
    const nfc = ps.filter((p) => seeded[p.homeTeamId - 1].conference === "NFC");
    const out = [];
    for (let i = 0; i < Math.max(afc.length, nfc.length); i++) {
      if (nfc[i]) out.push(nfc[i]);
      if (afc[i]) out.push(afc[i]);
    }
    return out;
  };

  order(wildCardPairings(seeded)).forEach((p, i) => games.push(simulate(1, p.homeTeamId, p.awayTeamId, false, kick[1][i], i)));
  const alive2 = seeded.filter((t) => t.seed === 1 || winners(1).includes(t.id));
  order(reseededPairings(2, alive2)).forEach((p, i) => games.push(simulate(2, p.homeTeamId, p.awayTeamId, false, kick[2][i], i)));
  const alive3 = seeded.filter((t) => winners(2).includes(t.id));
  order(reseededPairings(3, alive3)).forEach((p, i) => games.push(simulate(3, p.homeTeamId, p.awayTeamId, false, kick[3][i], i)));
  const sb = superBowlPairing(seeded.filter((t) => winners(3).includes(t.id)))!;
  games.push(simulate(4, sb.homeTeamId, sb.awayTeamId, true, kick[4][0], 0));

  return { version: 1, seed, gameMinutes: 200, teams, players, games };
}
