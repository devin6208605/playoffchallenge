import crypto from "node:crypto";
import type { Db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { teamRoundStatus } from "@/lib/game/state";
import { SLOT_POSITION, SLOTS } from "@/lib/scoring/types";
import { createEntry, LineupError, setSlot } from "@/lib/services/lineup";
import { createLeague } from "@/lib/services/leagues";
import { createSeason, loadSeasonContext } from "@/lib/services/season";
import { ensureDefaultScoringConfig } from "@/lib/services/scoringConfigs";
import { syncSeason } from "@/lib/sync/sync";
import { demoKickoffs, generateDemoScript, type DemoScript } from "./generate";

export const BOT_DOMAIN = "bots.demo.invalid";
const BOT_NAMES = ["Gridiron Gary", "Blitz Betty", "Audible Al", "Red Zone Rita", "Two-Minute Tom", "Hail Mary Hank", "Pylon Pat", "Onside Olivia"];

/** Create (or recreate) the fictional demo season with bots, entries and a demo league. */
export async function createDemoSeason(db: Db, opts: { year?: number; seed?: number; bots?: number; slug?: string } = {}) {
  const year = opts.year ?? 2026;
  const slug = opts.slug ?? `demo-${year}`;
  const configId = await ensureDefaultScoringConfig(db);
  const existing = await db.one<{ id: number }>(`SELECT id FROM seasons WHERE slug = $1`, [slug]);
  if (existing) await db.query(`DELETE FROM seasons WHERE id = $1`, [existing.id]);
  const script = generateDemoScript(year, opts.seed ?? 2027);
  const k = demoKickoffs(year);
  const day = (iso: string, offset = 0) => new Date(new Date(iso).getTime() + offset * 86400e3).toISOString().slice(0, 10);
  const season = await createSeason(db, {
    slug, year, name: `Demo Playoffs (fictional teams)`, isDemo: true, provider: "demo", scoringConfigId: configId,
    simNow: new Date(new Date(k[1][0]).getTime() - 30 * 3600e3),
    roundDates: [1, 2, 3, 4].map((r) => ({ starts_on: day(k[r][0], -0.4), ends_on: day(k[r][k[r].length - 1], -0.4) })),
  });
  await db.query(`INSERT INTO demo_scripts (season_id, payload) VALUES ($1, $2)`, [season.id, JSON.stringify(script)]);
  await db.query(`UPDATE seasons SET is_active = true WHERE id = $1`, [season.id]);
  await syncSeason(db, season.id, { trigger: "demo-setup", full: true });

  const botCount = opts.bots ?? 8;
  const entryIds: number[] = [];
  let commissionerId: string | null = null;
  for (let i = 0; i < botCount; i++) {
    const email = `bot${i + 1}@${BOT_DOMAIN}`;
    const u = await db.one<{ id: string }>(
      `INSERT INTO users (email, password_hash, display_name) VALUES ($1,$2,$3)
       ON CONFLICT (lower(email)) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
      [email, await hashPassword(crypto.randomBytes(24).toString("hex")), BOT_NAMES[i % BOT_NAMES.length]],
    );
    const e = await createEntry(db, u!.id, season.id, `${BOT_NAMES[i % BOT_NAMES.length].split(" ")[0]}'s Picks`);
    entryIds.push(e.id);
    commissionerId ??= u!.id;
  }
  if (commissionerId) {
    const league = await createLeague(db, {
      userId: commissionerId, seasonId: season.id, entryId: entryIds[0], name: "Demo League",
      description: "Sample league of demo bots. Join it with your own demo entry to compare.", scoringConfigId: configId,
    });
    for (const id of entryIds.slice(1)) await db.query(`INSERT INTO league_members (league_id, entry_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [league.id, id]);
    await db.query(`UPDATE leagues SET invite_code = 'DEMO2027' WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM leagues WHERE invite_code = 'DEMO2027')`, [league.id]);
  }
  await botAutopilot(db, season.id);
  return season;
}

/** Demo bots fill any empty slot with an eligible player. Real users are never auto-filled. */
export async function botAutopilot(db: Db, seasonId: number, seed = Date.now()) {
  const ctx = await loadSeasonContext(db, seasonId);
  if (ctx.currentRound > 4) return 0;
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const bots = await db.query<{ user_id: string; entry_id: number }>(
    `SELECT u.id AS user_id, e.id AS entry_id FROM users u JOIN entries e ON e.user_id = u.id AND e.season_id = $1 WHERE u.email LIKE $2`,
    [seasonId, `%@${BOT_DOMAIN}`],
  );
  const round = ctx.roundByNumber.get(ctx.currentRound)!;
  const rl = ctx.roundsLite.find((r) => r.id === round.id)!;
  const pool = await db.query<{ player_id: number; position: string; team_id: number; reg_points: number }>(
    `SELECT player_id, position, team_id, reg_points FROM season_players WHERE season_id = $1 AND (injury_status IS NULL OR injury_status <> 'Out')`,
    [seasonId],
  );
  let filled = 0;
  for (const b of bots) {
    const taken = await db.query<{ slot: string; player_id: number }>(`SELECT slot, player_id FROM lineup_selections WHERE entry_id = $1 AND round_id = $2`, [b.entry_id, round.id]);
    for (const slot of SLOTS) {
      if (taken.some((t) => t.slot === slot)) continue;
      const options = pool
        .filter((p) => p.position === SLOT_POSITION[slot] && !taken.some((t) => t.player_id === p.player_id))
        .filter((p) => {
          const st = teamRoundStatus(ctx.teamsLite.find((t) => t.id === p.team_id)!, rl, ctx.gamesLite, ctx.now);
          return (st.kind === "game" || st.kind === "bye") && !st.locked;
        })
        .sort((a, z) => Number(z.reg_points) - Number(a.reg_points))
        .slice(0, 6);
      if (!options.length) continue;
      const choice = options[Math.floor(rand() * options.length)];
      try {
        await setSlot(db, { userId: b.user_id, seasonId, slot, playerId: choice.player_id });
        taken.push({ slot, player_id: choice.player_id });
        filled++;
      } catch (e) {
        if (!(e instanceof LineupError)) throw e;
      }
    }
  }
  return filled;
}

export type ClockStep = "15m" | "1h" | "next_kickoff" | "round_end" | "reset";

/** Move the demo clock, then sync and let bots react. */
export async function advanceDemoClock(db: Db, seasonId: number, step: ClockStep, adminUserId: string | null) {
  const ctx = await loadSeasonContext(db, seasonId);
  if (!ctx.season.is_demo) throw new Error("Only demo seasons have a simulated clock");
  const script = (await db.one<{ payload: DemoScript }>(`SELECT payload FROM demo_scripts WHERE season_id = $1`, [seasonId]))!.payload;
  const now = ctx.now.getTime();
  const kickoffs = script.games.map((g) => new Date(g.kickoffAt).getTime()).sort((a, b) => a - b);
  const dur = script.gameMinutes * 60e3;
  let next = now;
  if (step === "15m") next = now + 15 * 60e3;
  else if (step === "1h") next = now + 3600e3;
  else if (step === "next_kickoff") next = kickoffs.find((k) => k > now) ?? now + 3600e3;
  else if (step === "round_end") {
    const r = Math.min(ctx.currentRound, 4);
    const end = Math.max(...script.games.filter((g) => g.roundNumber === r).map((g) => new Date(g.kickoffAt).getTime())) + dur + 60e3;
    next = Math.max(end, now + 60e3);
  } else if (step === "reset") next = kickoffs[0] - 30 * 3600e3;
  const before = ctx.season.sim_now;
  await db.query(`UPDATE seasons SET sim_now = $2 WHERE id = $1`, [seasonId, new Date(next)]);
  if (step === "reset") {
    await db.tx(async (tx) => {
      await tx.query(`SET LOCAL app.admin_override = 'on'`);
      await tx.query(`DELETE FROM lineup_selections WHERE season_id = $1 AND round_id IN (SELECT id FROM rounds WHERE season_id = $1 AND number > 1)`, [seasonId]);
      await tx.query(`UPDATE lineup_selections SET locked_at = NULL WHERE season_id = $1`, [seasonId]);
      await tx.query(`DELETE FROM games WHERE season_id = $1`, [seasonId]);
      await tx.query(`DELETE FROM entry_rounds WHERE round_id IN (SELECT id FROM rounds WHERE season_id = $1)`, [seasonId]);
      await tx.query(`DELETE FROM sync_state WHERE season_id = $1 AND key LIKE 'stats:%'`, [seasonId]);
    });
  }
  await db.query(
    `INSERT INTO admin_audit (admin_user_id, action, target, before, after) VALUES ($1,'demo_clock',$2,$3,$4)`,
    [adminUserId, `season:${seasonId}`, JSON.stringify({ sim_now: before }), JSON.stringify({ sim_now: new Date(next), step })],
  );
  const result = await syncSeason(db, seasonId, { trigger: "demo-clock" });
  await botAutopilot(db, seasonId);
  return { simNow: new Date(next), sync: result };
}
