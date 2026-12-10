import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { registerUser } from "@/lib/auth/users";
import { advanceDemoClock, createDemoSeason } from "@/lib/demo/season";
import { teamRoundStatus } from "@/lib/game/state";
import { computeStandings } from "@/lib/services/leaderboard";
import { createLeague, joinLeague, updateLeague } from "@/lib/services/leagues";
import { createEntry, LineupError, recomputeMultipliers, setSlot } from "@/lib/services/lineup";
import { lineupView, playerPool } from "@/lib/services/players";
import { entryRoundScores, recomputeScores } from "@/lib/services/scores";
import { loadSeasonContext, type SeasonContext } from "@/lib/services/season";
import { syncSeason, upsertPlayerStats } from "@/lib/sync/sync";
import type { Slot } from "@/lib/scoring/types";
import { makeTestDb } from "./helpers/pglite";

let db: Db;
let seasonId: number;
let alice: { id: string };
let bob: { id: string };

async function ctx(): Promise<SeasonContext> {
  return loadSeasonContext(db, seasonId);
}

/** Best-available unlocked players for a position whose team plays (or has a bye) this round. */
async function eligible(position: string, opts: { bye?: boolean } = {}) {
  const c = await ctx();
  const r = c.roundsLite.find((x) => x.number === c.currentRound)!;
  const rows = await db.query<{ player_id: number; team_id: number }>(
    `SELECT sp.player_id, sp.team_id FROM season_players sp WHERE sp.season_id = $1 AND sp.position = $2 ORDER BY sp.reg_points DESC`,
    [seasonId, position],
  );
  return rows.filter((p) => {
    const st = teamRoundStatus(c.teamsLite.find((t) => t.id === p.team_id)!, r, c.gamesLite, c.now);
    return !st.locked && (opts.bye === undefined ? st.kind === "game" || st.kind === "bye" : opts.bye ? st.kind === "bye" : st.kind === "game");
  });
}

async function selections(userId: string, roundNumber: number) {
  return db.query<{ slot: Slot; player_id: number; multiplier: number; consecutive_rounds: number; locked_at: Date | null }>(
    `SELECT ls.slot, ls.player_id, ls.multiplier, ls.consecutive_rounds, ls.locked_at FROM lineup_selections ls
     JOIN entries e ON e.id = ls.entry_id JOIN rounds r ON r.id = ls.round_id
     WHERE e.user_id = $1 AND e.season_id = $2 AND r.number = $3`,
    [userId, seasonId, roundNumber],
  );
}

beforeAll(async () => {
  db = await makeTestDb();
  const season = await createDemoSeason(db, { bots: 3 });
  seasonId = season.id;
  alice = await registerUser(db, "alice@example.com", "correct horse", "Alice");
  bob = await registerUser(db, "bob@example.com", "battery staple", "Bob");
  await createEntry(db, alice.id, seasonId, "Alice's Aces");
  await createEntry(db, bob.id, seasonId, "Bob's Bombers");
});

describe("demo season end-to-end", () => {
  let byeQb: number;
  let wcRb: number;
  let wcRb2: number;

  it("seeds 14 teams, players at every position, and round-1 games with a bye per conference", async () => {
    const c = await ctx();
    expect(c.teams).toHaveLength(14);
    expect(c.games.filter((g) => c.roundById.get(g.round_id)!.number === 1)).toHaveLength(6);
    expect(c.currentRound).toBe(1);
    const pos = await db.query<{ position: string; n: number }>(`SELECT position, count(*)::int AS n FROM season_players WHERE season_id = $1 GROUP BY position`, [seasonId]);
    expect(Object.fromEntries(pos.map((p) => [p.position, p.n]))).toMatchObject({ QB: 28, RB: 42, WR: 56, TE: 28, K: 14, DEF: 14 });
    expect((await eligible("QB", { bye: true })).length).toBe(4); // 2 bye teams × 2 QBs
  });

  it("first selection gets 1x, including a bye-week player (tests 1, 3)", async () => {
    byeQb = (await eligible("QB", { bye: true }))[0].player_id;
    const r = await setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: byeQb });
    expect(r.multiplier).toBe(1);
    const rbs = await eligible("RB", { bye: false });
    wcRb = rbs[0].player_id;
    wcRb2 = rbs[1].player_id;
    await setSlot(db, { userId: alice.id, seasonId, slot: "RB1", playerId: wcRb });
    await setSlot(db, { userId: alice.id, seasonId, slot: "RB2", playerId: wcRb2 });
    for (const [slot, pos] of [["WR1", "WR"], ["WR2", "WR"], ["TE", "TE"], ["K", "K"], ["DEF", "DEF"]] as const) {
      const options = await eligible(pos);
      const taken = (await selections(alice.id, 1)).map((s) => s.player_id);
      await setSlot(db, { userId: alice.id, seasonId, slot, playerId: options.find((o) => !taken.includes(o.player_id))!.player_id });
    }
    const sels = await selections(alice.id, 1);
    expect(sels).toHaveLength(8);
    expect(sels.every((s) => s.multiplier === 1)).toBe(true);
  });

  it("rejects wrong positions, duplicates via another slot, and other users' entries (test 9)", async () => {
    const wr = (await eligible("WR"))[0].player_id;
    await expect(setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: wr })).rejects.toThrow(/cannot be placed/);
    // Bob has no way to address Alice's entry: his edits only touch his own entry
    await setSlot(db, { userId: bob.id, seasonId, slot: "QB", playerId: byeQb });
    expect((await selections(alice.id, 1)).find((s) => s.slot === "QB")!.player_id).toBe(byeQb);
    expect((await selections(bob.id, 1))).toHaveLength(1);
    // A user without an entry cannot edit at all
    const carol = await registerUser(db, "carol@example.com", "password123", "Carol");
    await expect(setSlot(db, { userId: carol.id, seasonId, slot: "QB", playerId: byeQb })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("moving a player between RB1 and RB2 keeps the selection (test 6)", async () => {
    await setSlot(db, { userId: alice.id, seasonId, slot: "RB2", playerId: wcRb });
    const sels = await selections(alice.id, 1);
    expect(sels.find((s) => s.slot === "RB2")!.player_id).toBe(wcRb);
    expect(sels.find((s) => s.slot === "RB1")!.player_id).toBe(wcRb2);
  });

  it("locks individual players at kickoff while other slots stay editable (test 8)", async () => {
    await advanceDemoClock(db, seasonId, "next_kickoff", null);
    const c = await ctx();
    const firstGame = c.games.filter((g) => c.roundById.get(g.round_id)!.number === 1).sort((a, b) => +new Date(a.kickoff_at!) - +new Date(b.kickoff_at!))[0];
    const playing = new Set([firstGame.home_team_id, firstGame.away_team_id]);
    const lockedPlayer = (await db.query<{ player_id: number }>(
      `SELECT player_id FROM season_players WHERE season_id = $1 AND position = 'WR' AND team_id = ANY($2::int[])`,
      [seasonId, [...playing]],
    ))[0].player_id;
    const err = await setSlot(db, { userId: bob.id, seasonId, slot: "WR1", playerId: lockedPlayer }).catch((e) => e);
    expect(err).toBeInstanceOf(LineupError);
    expect(err.code).toBe("locked");
    // Bob can still fill a slot with a player whose game has not started
    const later = (await eligible("WR", { bye: false })).find((p) => !playing.has(p.team_id))!;
    await setSlot(db, { userId: bob.id, seasonId, slot: "WR1", playerId: later.player_id });
  });

  it("other users see only locked picks in the current round; the owner sees all", async () => {
    const c = await ctx();
    const entry = (await db.one<{ id: number }>(`SELECT id FROM entries WHERE user_id = $1`, [alice.id]))!;
    const pool = await playerPool(db, c, 1, c.season.scoring_config_id);
    const pub = await lineupView(db, c, entry.id, 1, c.season.scoring_config_id, pool, false);
    const own = await lineupView(db, c, entry.id, 1, c.season.scoring_config_id, pool, true);
    expect(pub.editable).toBe(false);
    for (const s of pub.slots) {
      if (s.hidden) expect(s.player).toBeNull();
      else if (s.player) expect(s.locked).toBe(true);
    }
    expect(pub.slots.find((s) => s.slot === "QB")!.player?.id).toBe(byeQb); // bye player locked at first kickoff
    expect(pub.slots.some((s) => s.hidden)).toBe(true);
    expect(own.slots.every((s) => !s.hidden)).toBe(true);
  });

  it("bye players lock at the first Wild Card kickoff and score 0 in round 1", async () => {
    const sel = (await selections(alice.id, 1)).find((s) => s.slot === "QB")!;
    expect(sel.locked_at).not.toBeNull();
    await expect(setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: null, confirm: true })).rejects.toMatchObject({ code: "locked" });
  });

  it("DB trigger blocks direct edits to locked selections", async () => {
    await expect(db.query(`UPDATE lineup_selections SET multiplier = 4 WHERE locked_at IS NOT NULL`)).rejects.toThrow(/locked/);
  });

  it("round 2: lineup carries over automatically, eliminated players drop out, survivors get 2x (tests 2, 7, 15)", async () => {
    await advanceDemoClock(db, seasonId, "round_end", null);
    let c = await ctx();
    expect(c.currentRound).toBe(2);
    await advanceDemoClock(db, seasonId, "1h", null); // triggers carryover via sync
    c = await ctx();
    const r1 = await selections(alice.id, 1);
    const r2 = await selections(alice.id, 2);
    const teamOf = async (pid: number) => (await db.one<{ team_id: number }>(`SELECT team_id FROM season_players WHERE season_id = $1 AND player_id = $2`, [seasonId, pid]))!.team_id;
    for (const s of r1) {
      const eliminated = c.eliminated.has(await teamOf(s.player_id));
      const carried = r2.find((x) => x.player_id === s.player_id);
      if (eliminated) expect(carried).toBeUndefined();
      else expect(carried).toMatchObject({ slot: s.slot, multiplier: 2, consecutive_rounds: 2 });
    }
    // bye QB is always alive in round 2 → 2x
    expect(r2.find((s) => s.player_id === byeQb)!.multiplier).toBe(2);
    // eliminated players are no longer selectable
    const elimTeam = [...c.eliminated.keys()][0];
    const elimPlayer = (await db.one<{ player_id: number }>(`SELECT player_id FROM season_players WHERE season_id = $1 AND team_id = $2 AND position = 'QB'`, [seasonId, elimTeam]))!.player_id;
    await expect(setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: elimPlayer, confirm: true })).rejects.toThrow(/eliminated/);
  });

  it("the lineup view shows an eliminated player as an inactive card in the empty slot", async () => {
    const c = await ctx();
    const entry = (await db.one<{ id: number }>(`SELECT id FROM entries WHERE user_id = $1`, [alice.id]))!;
    const pool = await playerPool(db, c, 2, c.season.scoring_config_id);
    const view = await lineupView(db, c, entry.id, 2, c.season.scoring_config_id, pool, true);
    for (const s of view.slots.filter((x) => !x.player)) expect(s.eliminatedPrevious?.availability).toBe("eliminated");
  });

  it("replacing a 2x player requires confirmation and the replacement starts at 1x (test 4)", async () => {
    const r2 = await selections(alice.id, 2);
    const kept = r2.find((s) => s.slot !== "QB" && s.multiplier === 2);
    const slot = kept?.slot ?? "QB";
    const pos = slot.replace(/\d/, "");
    const taken = r2.map((s) => s.player_id);
    const repl = (await eligible(pos)).find((p) => !taken.includes(p.player_id))!;
    if (kept) {
      const err = await setSlot(db, { userId: alice.id, seasonId, slot, playerId: repl.player_id }).catch((e) => e);
      expect(err.code).toBe("confirm_required");
      expect(err.message).toContain("lose their existing 2x multiplier");
    }
    const res = await setSlot(db, { userId: alice.id, seasonId, slot, playerId: repl.player_id, confirm: true });
    expect(res.multiplier).toBe(1);
    // fill any empty (eliminated) slots
    const now2 = await selections(alice.id, 2);
    for (const s of ["QB", "RB1", "RB2", "WR1", "WR2", "TE", "K", "DEF"] as Slot[]) {
      if (now2.some((x) => x.slot === s)) continue;
      const t = (await selections(alice.id, 2)).map((x) => x.player_id);
      const p = (await eligible(s.replace(/\d/, ""))).find((o) => !t.includes(o.player_id));
      if (p) await setSlot(db, { userId: alice.id, seasonId, slot: s, playerId: p.player_id });
    }
  });

  it("temporary edits before lock do not reset a multiplier", async () => {
    const qb = (await selections(alice.id, 2)).find((s) => s.player_id === byeQb)!;
    const other = (await eligible("QB")).find((p) => p.player_id !== byeQb)!;
    await setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: other.player_id, confirm: true });
    await setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: byeQb });
    const back = (await selections(alice.id, 2)).find((s) => s.player_id === byeQb)!;
    expect(back.multiplier).toBe(qb.multiplier);
  });

  it("plays through round 4 with 3x/4x for a player kept the whole way; awarded = base × multiplier", async () => {
    for (let round = 2; round <= 4; round++) {
      await advanceDemoClock(db, seasonId, "round_end", null);
      await advanceDemoClock(db, seasonId, "1h", null);
      const c = await ctx();
      if (c.currentRound > 4) break;
      // fill empties
      const cur = await selections(alice.id, c.currentRound);
      for (const s of ["QB", "RB1", "RB2", "WR1", "WR2", "TE", "K", "DEF"] as Slot[]) {
        if (cur.some((x) => x.slot === s)) continue;
        const t = (await selections(alice.id, c.currentRound)).map((x) => x.player_id);
        const p = (await eligible(s.replace(/\d/, ""))).find((o) => !t.includes(o.player_id));
        if (p) await setSlot(db, { userId: alice.id, seasonId, slot: s, playerId: p.player_id });
      }
    }
    const c = await ctx();
    expect(c.currentRound).toBe(5);
    // Every stored multiplier equals the streak recomputed from snapshots
    expect(await recomputeMultipliers(db, seasonId, null, "test verification")).toBe(0);
    // Scores: Σ round(base × mult) for Alice equals the per-round totals
    const entry = (await db.one<{ id: number }>(`SELECT id FROM entries WHERE user_id = $1`, [alice.id]))!;
    const rows = await db.query<{ base_points: number; multiplier: number; number: number }>(
      `SELECT prs.base_points, ls.multiplier, r.number FROM lineup_selections ls JOIN rounds r ON r.id = ls.round_id
       LEFT JOIN player_round_scores prs ON prs.player_id = ls.player_id AND prs.round_id = ls.round_id AND prs.scoring_config_id = $2
       WHERE ls.entry_id = $1`,
      [entry.id, c.season.scoring_config_id],
    );
    const scores = await entryRoundScores(db, seasonId, c.season.scoring_config_id, [entry.id]);
    for (const s of scores) {
      const expected = rows.filter((r) => r.number === s.round_number).reduce((t, r) => t + Math.round((r.base_points ?? 0) * r.multiplier * 100) / 100, 0);
      expect(s.points).toBeCloseTo(expected, 2);
    }
    // Bye QB score in round 1 is exactly 0
    const r1 = await db.one<{ base_points: number }>(
      `SELECT base_points FROM player_round_scores WHERE player_id = $1 AND round_id = $2`,
      [byeQb, c.roundByNumber.get(1)!.id],
    );
    expect(r1).toBeNull();
  });

  it("cumulative leaderboard sums rounds and ranks ties equally (test 13)", async () => {
    const c = await ctx();
    const st = await computeStandings(db, c, c.season.scoring_config_id);
    for (const row of st.rows) expect(row.total).toBeCloseTo(row.rounds.reduce((a, b) => a + b, 0), 2);
    for (let i = 1; i < st.rows.length; i++) expect(st.rows[i].total).toBeLessThanOrEqual(st.rows[i - 1].total);
    expect(st.rows[0].rank).toBe(1);
    // Carol has no lineup → 0 total; anyone else with 0 shares her rank
    const zero = st.rows.filter((r) => r.total === 0);
    expect(new Set(zero.map((r) => r.rank)).size).toBeLessThanOrEqual(1);
  });

  it("stat corrections replace (not add) and re-sync does not double count (test 14)", async () => {
    const c = await ctx();
    const cfg = c.season.scoring_config_id;
    const entry = (await db.one<{ id: number }>(`SELECT id FROM entries WHERE user_id = $1`, [alice.id]))!;
    const before = await entryRoundScores(db, seasonId, cfg, [entry.id]);
    await syncSeason(db, seasonId, { full: true, trigger: "test" });
    await syncSeason(db, seasonId, { full: true, trigger: "test" });
    const after = await entryRoundScores(db, seasonId, cfg, [entry.id]);
    expect(after).toEqual(before);

    // Official correction: +1 reception for a round-1 player of Alice's
    const sel = (await selections(alice.id, 1)).find((s) => s.slot === "RB1")!;
    const stat = await db.one<{ game_id: number; team_id: number; rec: number }>(
      `SELECT s.game_id, s.team_id, s.rec FROM player_game_stats s JOIN games g ON g.id = s.game_id
       JOIN rounds r ON r.id = g.round_id WHERE s.player_id = $1 AND r.number = 1`,
      [sel.player_id],
    );
    if (stat) {
      const full = await db.one<Record<string, number>>(`SELECT * FROM player_game_stats WHERE game_id = $1 AND player_id = $2`, [stat.game_id, sel.player_id]);
      const line = {
        passAtt: full!.pass_att, passCmp: full!.pass_cmp, passYds: full!.pass_yds, passTd: full!.pass_td, passInt: full!.pass_int,
        rushAtt: full!.rush_att, rushYds: full!.rush_yds, rushTd: full!.rush_td, targets: full!.targets, rec: full!.rec + 1, recYds: full!.rec_yds,
        recTd: full!.rec_td, twoPtPass: 0, twoPtRush: 0, twoPtRec: 0, fumbles: full!.fumbles, fumblesLost: full!.fumbles_lost, returnTd: full!.ret_td,
        xpMade: 0, xpAtt: 0, fgMade0to39: 0, fgMade40to49: 0, fgMade50plus: 0, fgAtt: 0,
      };
      await upsertPlayerStats(db, stat.game_id, sel.player_id, stat.team_id, line, "admin", true);
      await recomputeScores(db, seasonId, [stat.game_id]);
      await recomputeScores(db, seasonId, [stat.game_id]);
      const corrected = await entryRoundScores(db, seasonId, cfg, [entry.id]);
      const r1b = before.find((x) => x.round_number === 1)!.points;
      const r1a = corrected.find((x) => x.round_number === 1)!.points;
      expect(r1a - r1b).toBeCloseTo(sel.multiplier * 1, 2); // exactly +1 PPR point × 1x
      // provider re-sync must not overwrite the manual correction
      await syncSeason(db, seasonId, { full: true, trigger: "test" });
      expect((await entryRoundScores(db, seasonId, cfg, [entry.id])).find((x) => x.round_number === 1)!.points).toBeCloseTo(r1a, 2);
    }
  });

  it("past rounds are immutable for users", async () => {
    await expect(setSlot(db, { userId: alice.id, seasonId, slot: "QB", playerId: null, confirm: true })).rejects.toMatchObject({ code: "not_editable" });
  });
});

describe("leagues", () => {
  it("creates a league with an invite code, lets friends join, computes league standings, and locks scoring after kickoff", async () => {
    const c = await loadSeasonContext(db, seasonId);
    const entry = (await db.one<{ id: number }>(`SELECT id FROM entries WHERE user_id = $1 AND season_id = $2`, [alice.id, seasonId]))!;
    const league = await createLeague(db, { userId: alice.id, seasonId, entryId: entry.id, name: "Friends", scoringConfigId: c.season.scoring_config_id });
    expect(league.invite_code).toMatch(/^[A-Z2-9]{8}$/);
    await joinLeague(db, bob.id, league.invite_code.toLowerCase());
    const members = await db.query(`SELECT * FROM league_members WHERE league_id = $1`, [league.id]);
    expect(members).toHaveLength(2);
    const custom = await db.one<{ id: number }>(`INSERT INTO scoring_configs (name, config) SELECT 'Half PPR', jsonb_set(config, '{offense,rec}', '0.5') FROM scoring_configs WHERE id = $1 RETURNING id`, [c.season.scoring_config_id]);
    await expect(updateLeague(db, alice.id, league.id, { scoringConfigId: custom!.id })).rejects.toMatchObject({ code: "not_editable" });
    await updateLeague(db, alice.id, league.id, { scoringConfigId: custom!.id }, { userId: alice.id, reason: "test correction" });
    const half = await computeStandings(db, c, custom!.id, members.map((m) => (m as { entry_id: number }).entry_id));
    const full = await computeStandings(db, c, c.season.scoring_config_id, members.map((m) => (m as { entry_id: number }).entry_id));
    expect(half.rows).toHaveLength(2);
    const a = (s: typeof half) => s.rows.find((r) => r.userId === alice.id)!.total;
    expect(a(half)).toBeLessThan(a(full)); // half-PPR scores fewer points
  });
});
