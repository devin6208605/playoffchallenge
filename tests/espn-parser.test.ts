import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { espnKickoff, parseEspnSummary } from "@/lib/providers/espn";
import { DEFAULT_PPR } from "@/lib/scoring/config";
import { scoreDefense, scorePlayer } from "@/lib/scoring/score";

const load = (id: string) => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/espn", `summary-${id}.json`), "utf8"));
const byName = (r: ReturnType<typeof parseEspnSummary>, name: string) => r.players.find((p) => p.fullName === name)!;

describe("ESPN summary parser (real 2025 postseason box scores)", () => {
  it("LAR @ CAR: offensive lines, receptions, kicker FG buckets", () => {
    const r = parseEspnSummary(load("401772979"));
    expect(r.game.status).toBe("final");
    expect([r.game.awayScore, r.game.homeScore]).toEqual([34, 31]);
    const stafford = byName(r, "Matthew Stafford").stats;
    expect([stafford.passYds, stafford.passTd, stafford.passInt]).toEqual([304, 3, 1]);
    const puka = byName(r, "Puka Nacua").stats;
    expect([puka.rec, puka.recYds, puka.recTd, puka.rushTd]).toEqual([10, 111, 1, 1]);
    expect(scorePlayer(puka, DEFAULT_PPR).base).toBeCloseTo(10 + 11.1 + 6 + 6 + puka.rushYds * 0.1, 5);
    const mevis = byName(r, "Harrison Mevis").stats;
    expect([mevis.fgMade40to49, mevis.fgMade0to39, mevis.fgMade50plus, mevis.xpMade]).toEqual([2, 0, 0, 4]);
    expect(scorePlayer(mevis, DEFAULT_PPR).base).toBe(10);
    // CAR blocked a LAR punt
    const car = r.defenses.find((d) => d.teamExternalId === r.game.homeTeamExternalId)!;
    expect(car.stats.blockedKicks).toBe(1);
    expect(r.warnings).toEqual([]);
  });

  it("HOU @ PIT: defensive TDs count for HOU and are excluded from PIT's points allowed", () => {
    const r = parseEspnSummary(load("401772976"));
    const hou = r.defenses.find((d) => d.teamExternalId === r.game.awayTeamExternalId)!.stats;
    const pit = r.defenses.find((d) => d.teamExternalId === r.game.homeTeamExternalId)!.stats;
    expect(hou.defTd).toBe(2);
    expect(hou.pointsAllowedTotal).toBe(6);
    expect(pit.pointsAllowedTotal).toBe(30);
    expect(pit.pointsAllowedNonDefensive).toBe(13); // 7 (TD+PAT) + 6 (PAT failed)
    expect(scoreDefense(pit, DEFAULT_PPR).breakdown.find((b) => b.label === "Points allowed")!.stat).toBe(17);
    expect(hou.sacks).toBeGreaterThan(0);
  });

  it("GB @ CHI: two-point pass credits both passer and receiver", () => {
    const r = parseEspnSummary(load("401772981"));
    expect(byName(r, "Caleb Williams").stats.twoPtPass).toBe(1);
    expect(byName(r, "Colston Loveland").stats.twoPtRec).toBe(1);
  });

  it("SF @ SEA: kickoff return TD → returner return TD and SEA special-teams TD", () => {
    const r = parseEspnSummary(load("401772984"));
    expect(byName(r, "Rashid Shaheed").stats.returnTd).toBe(1);
    const sea = r.defenses.find((d) => d.teamExternalId === r.game.homeTeamExternalId)!.stats;
    expect(sea.stTd).toBe(1);
  });

  it("Super Bowl: failed two-point attempt scores nothing; pick-six counted", () => {
    const r = parseEspnSummary(load("401772988"));
    expect(r.players.every((p) => p.stats.twoPtPass + p.stats.twoPtRec + p.stats.twoPtRush === 0)).toBe(true);
    const defTds = r.defenses.map((d) => d.stats.defTd).reduce((a, b) => a + b, 0);
    expect(defTds).toBe(1);
  });
});

describe("ESPN placeholder kickoff times", () => {
  it("treats a scheduled game whose time is not set yet (timeValid false) as TBD", () => {
    expect(espnKickoff("2027-01-16T05:00Z", { timeValid: false }, "scheduled")).toBeNull();
    expect(espnKickoff("2027-01-16T21:30Z", { timeValid: true }, "scheduled")).toBe("2027-01-16T21:30:00.000Z");
    expect(espnKickoff("2027-01-16T21:30Z", {}, "scheduled")).toBe("2027-01-16T21:30:00.000Z");
    // once a game is under way the recorded time is kept regardless of the flag
    expect(espnKickoff("2027-01-16T21:30Z", { timeValid: false }, "in_progress")).toBe("2027-01-16T21:30:00.000Z");
  });
});
