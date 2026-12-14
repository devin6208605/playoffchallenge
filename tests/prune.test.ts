import { describe, expect, it } from "vitest";
import { registerUser } from "@/lib/auth/users";
import { createDemoSeason } from "@/lib/demo/season";
import { createEntry, setSlot } from "@/lib/services/lineup";
import { pruneTeams } from "@/lib/sync/sync";
import { makeTestDb } from "./helpers/pglite";

describe("playoff field changes before Wild Card weekend", () => {
  it("removes a team that dropped out, with its players and unlocked picks; ignores incomplete data", async () => {
    const db = await makeTestDb();
    const season = await createDemoSeason(db, { bots: 0 });
    const teams = await db.query<{ id: number; external_id: string; abbr: string; seed: number }>(
      `SELECT id, external_id, abbr, seed FROM teams WHERE season_id = $1 ORDER BY conference, seed`, [season.id]);
    // A bye team has no playoff game yet, like every team before the schedule is set
    const dropped = teams.find((t) => t.seed === 1)!;
    const qb = (await db.one<{ player_id: number }>(
      `SELECT player_id FROM season_players WHERE season_id = $1 AND team_id = $2 AND position = 'QB'`, [season.id, dropped.id]))!.player_id;
    const user = await registerUser(db, "fan@example.com", "long password", "Fan");
    await createEntry(db, user.id, season.id, "Fan's Picks");
    await setSlot(db, { userId: user.id, seasonId: season.id, slot: "QB", playerId: qb });

    const keep = teams.filter((t) => t.id !== dropped.id).map((t) => t.external_id);
    // Incomplete field (13 teams) → nothing removed
    expect(await pruneTeams(db, season.id, keep)).toEqual([]);
    // Complete field with a replacement team → the dropped team goes
    expect(await pruneTeams(db, season.id, [...keep, "NEW-TEAM"])).toEqual([dropped.abbr]);

    expect(await db.one(`SELECT 1 FROM teams WHERE id = $1`, [dropped.id])).toBeNull();
    expect(await db.one(`SELECT 1 FROM season_players WHERE season_id = $1 AND player_id = $2`, [season.id, qb])).toBeNull();
    expect(await db.query(`SELECT 1 FROM lineup_selections WHERE player_id = $1`, [qb])).toHaveLength(0);
    // Teams with games are never removed
    const playing = teams.find((t) => t.seed === 2)!;
    expect(await pruneTeams(db, season.id, [...keep.filter((x) => x !== playing.external_id), "NEW-TEAM", "NEW-TEAM-2"])).toEqual([]);
  });
});
