import type { Db } from "@/lib/db";
import { canAdd, teamRoundStatus } from "@/lib/game/state";
import { multiplierFor } from "@/lib/scoring/multiplier";
import { SLOT_POSITION, SLOTS, type Slot } from "@/lib/scoring/types";
import { getScoringConfig } from "./scoringConfigs";
import { loadSeasonContext, type SeasonContext } from "./season";

export class LineupError extends Error {
  constructor(
    message: string,
    public code: "forbidden" | "locked" | "invalid" | "confirm_required" | "not_editable" | "not_found",
    public status = 400,
    public data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface SelectionRow {
  id: number; entry_id: number; season_id: number; round_id: number; slot: Slot; player_id: number;
  consecutive_rounds: number; multiplier: number; selected_at: Date; source: string; locked_at: Date | null;
}

async function maxMultiplier(db: Db, ctx: SeasonContext): Promise<number> {
  return (await getScoringConfig(db, ctx.season.scoring_config_id)).config.maxMultiplier;
}

/**
 * Bring stored lineups in line with the season clock:
 *  1. carry the previous round's lineup into the current round (once per entry), and
 *  2. stamp `locked_at` on selections whose game has kicked off.
 * Idempotent and safe to call concurrently (claims are made with INSERT … ON CONFLICT DO NOTHING).
 */
export async function ensureRoundState(db: Db, ctx: SeasonContext): Promise<void> {
  const r = ctx.currentRound;
  if (r >= 2 && r <= 4) await carryOver(db, ctx, r);
  await lockStartedSelections(db, ctx);
}

export async function carryOver(db: Db, ctx: SeasonContext, roundNumber: number): Promise<number> {
  const cur = ctx.roundByNumber.get(roundNumber);
  const prev = ctx.roundByNumber.get(roundNumber - 1);
  if (!cur || !prev) return 0;
  const maxMult = await maxMultiplier(db, ctx);
  const eliminatedTeams = [...ctx.eliminated.entries()].filter(([, rnd]) => rnd < roundNumber).map(([t]) => t);
  return db.tx(async (tx) => {
    const claimed = await tx.query<{ entry_id: number }>(
      `INSERT INTO entry_rounds (entry_id, round_id)
       SELECT e.id, $2 FROM entries e WHERE e.season_id = $1
       ON CONFLICT DO NOTHING RETURNING entry_id`,
      [ctx.season.id, cur.id],
    );
    if (claimed.length === 0) return 0;
    const ids = claimed.map((c) => c.entry_id);
    const inserted = await tx.query<{ entry_id: number; slot: string; player_id: number }>(
      `INSERT INTO lineup_selections (entry_id, season_id, round_id, slot, player_id, consecutive_rounds, multiplier, source)
       SELECT ls.entry_id, ls.season_id, $2, ls.slot, ls.player_id,
              LEAST(ls.consecutive_rounds + 1, 4), LEAST(ls.consecutive_rounds + 1, $5), 'carryover'
       FROM lineup_selections ls
       JOIN season_players sp ON sp.season_id = ls.season_id AND sp.player_id = ls.player_id
       WHERE ls.round_id = $1 AND ls.entry_id = ANY($3::int[]) AND NOT (sp.team_id = ANY($4::int[]))
       ON CONFLICT DO NOTHING
       RETURNING entry_id, slot, player_id`,
      [prev.id, cur.id, ids, eliminatedTeams, maxMult],
    );
    for (const row of inserted) {
      await tx.query(
        `INSERT INTO lineup_events (entry_id, round_id, slot, action, player_id) VALUES ($1,$2,$3,'carryover',$4)`,
        [row.entry_id, cur.id, row.slot, row.player_id],
      );
    }
    return inserted.length;
  });
}

export async function lockStartedSelections(db: Db, ctx: SeasonContext): Promise<number> {
  const rows = await db.query<{ id: number; round_id: number; team_id: number }>(
    `SELECT ls.id, ls.round_id, sp.team_id FROM lineup_selections ls
     JOIN season_players sp ON sp.season_id = ls.season_id AND sp.player_id = ls.player_id
     WHERE ls.season_id = $1 AND ls.locked_at IS NULL`,
    [ctx.season.id],
  );
  let n = 0;
  for (const row of rows) {
    const round = ctx.roundById.get(row.round_id);
    if (!round || round.number > ctx.currentRound) continue;
    const team = ctx.teamsLite.find((t) => t.id === row.team_id);
    const rl = ctx.roundsLite.find((r) => r.id === row.round_id)!;
    if (!team) continue;
    const st = teamRoundStatus(team, rl, ctx.gamesLite, ctx.now);
    const roundOver = round.number < ctx.currentRound;
    if (st.locked || roundOver) {
      const at = st.lockAt && st.lockAt.getTime() <= ctx.now.getTime() ? st.lockAt : ctx.now;
      await db.query(`UPDATE lineup_selections SET locked_at = $2 WHERE id = $1 AND locked_at IS NULL`, [row.id, at]);
      n++;
    }
  }
  return n;
}

export async function getEntryForUser(db: Db, userId: string, seasonId: number) {
  return db.one<{ id: number; name: string; user_id: string; season_id: number }>(
    `SELECT id, name, user_id, season_id FROM entries WHERE user_id = $1 AND season_id = $2`,
    [userId, seasonId],
  );
}

export async function createEntry(db: Db, userId: string, seasonId: number, name: string) {
  const clean = name.trim().slice(0, 40);
  if (clean.length < 2) throw new LineupError("Entry name must be at least 2 characters.", "invalid");
  const ctx = await loadSeasonContext(db, seasonId);
  if (ctx.currentRound > 4) throw new LineupError("This season is over.", "not_editable");
  return db.tx(async (tx) => {
    const e = await tx.one<{ id: number }>(
      `INSERT INTO entries (user_id, season_id, name) VALUES ($1,$2,$3)
       ON CONFLICT (user_id, season_id) DO UPDATE SET name = entries.name RETURNING id`,
      [userId, seasonId, clean],
    );
    // A late entry has nothing to carry over into the current round.
    const cur = ctx.roundByNumber.get(Math.min(ctx.currentRound, 4));
    if (cur && ctx.currentRound >= 2) {
      await tx.query(`INSERT INTO entry_rounds (entry_id, round_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [e!.id, cur.id]);
    }
    return e!;
  });
}

interface SetSlotInput {
  userId: string;
  seasonId: number;
  slot: Slot;
  playerId: number | null;
  /** The user has confirmed losing an existing multiplier above 1x. */
  confirm?: boolean;
  /** Admin acting on someone else's entry (logged by caller). */
  asAdmin?: boolean;
  entryId?: number;
}

/**
 * Add, replace, move or clear the player in one slot of the current round.
 * Every rule is enforced here: ownership, round editability, locks, position, eligibility,
 * duplicates, and the multiplier (computed from the previous round's snapshot).
 */
export async function setSlot(db: Db, input: SetSlotInput): Promise<{ changed: boolean; multiplier?: number }> {
  if (!SLOTS.includes(input.slot)) throw new LineupError("Unknown roster slot.", "invalid");
  const ctx = await loadSeasonContext(db, input.seasonId);
  await ensureRoundState(db, ctx);
  const r = ctx.currentRound;
  if (r > 4) throw new LineupError("The season is over; lineups can no longer change.", "not_editable");
  const round = ctx.roundByNumber.get(r)!;
  const roundLite = ctx.roundsLite.find((x) => x.number === r)!;
  const prevRound = ctx.roundByNumber.get(r - 1);
  const maxMult = await maxMultiplier(db, ctx);

  const teamStatus = (teamId: number) => {
    const team = ctx.teamsLite.find((t) => t.id === teamId);
    if (!team) throw new LineupError("Team not in this season.", "invalid");
    return teamRoundStatus(team, roundLite, ctx.gamesLite, ctx.now);
  };

  return db.tx(async (tx) => {
    const entry = await tx.one<{ id: number; user_id: string }>(
      input.asAdmin && input.entryId
        ? `SELECT id, user_id FROM entries WHERE id = $1 AND season_id = $2 FOR UPDATE`
        : `SELECT id, user_id FROM entries WHERE user_id = $1 AND season_id = $2 FOR UPDATE`,
      [input.asAdmin && input.entryId ? input.entryId : input.userId, input.seasonId],
    );
    if (!entry) throw new LineupError("Create an entry for this season first.", "forbidden", 403);

    const lineup = await tx.query<SelectionRow & { team_id: number }>(
      `SELECT ls.*, sp.team_id FROM lineup_selections ls
       JOIN season_players sp ON sp.season_id = ls.season_id AND sp.player_id = ls.player_id
       WHERE ls.entry_id = $1 AND ls.round_id = $2`,
      [entry.id, round.id],
    );
    const existing = lineup.find((s) => s.slot === input.slot) ?? null;
    const isLocked = (s: SelectionRow & { team_id: number }) => s.locked_at != null || teamStatus(s.team_id).locked;

    if (existing && isLocked(existing)) {
      throw new LineupError("This roster spot is locked because the player's game has started.", "locked", 409);
    }

    const log = (slot: string, action: string, playerId: number | null) =>
      tx.query(
        `INSERT INTO lineup_events (entry_id, round_id, slot, action, player_id, actor_user_id) VALUES ($1,$2,$3,$4,$5,$6)`,
        [entry.id, round.id, slot, input.asAdmin ? "admin" : action, playerId, input.userId],
      );

    // Clear the slot
    if (input.playerId == null) {
      if (!existing) return { changed: false };
      if (existing.multiplier > 1 && !input.confirm) {
        throw confirmError(existing.multiplier);
      }
      await tx.query(`DELETE FROM lineup_selections WHERE id = $1`, [existing.id]);
      await log(input.slot, "remove", existing.player_id);
      return { changed: true };
    }

    if (existing?.player_id === input.playerId) return { changed: false, multiplier: existing.multiplier };

    const sp = await tx.one<{ team_id: number; position: string }>(
      `SELECT team_id, position FROM season_players WHERE season_id = $1 AND player_id = $2`,
      [input.seasonId, input.playerId],
    );
    if (!sp) throw new LineupError("That player is not in this season's player pool.", "not_found", 404);
    if (sp.position !== SLOT_POSITION[input.slot]) {
      throw new LineupError(`A ${sp.position} cannot be placed in the ${input.slot} slot.`, "invalid");
    }

    // Moving a player between equivalent slots (RB1↔RB2, WR1↔WR2) keeps their streak.
    const elsewhere = lineup.find((s) => s.player_id === input.playerId);
    if (elsewhere) {
      if (isLocked(elsewhere)) throw new LineupError("That player is locked in another slot.", "locked", 409);
      const moving = [elsewhere, ...(existing ? [existing] : [])];
      await tx.query(`DELETE FROM lineup_selections WHERE id = ANY($1::int[])`, [moving.map((m) => m.id)]);
      await insertSel(tx, entry.id, input.seasonId, round.id, input.slot, elsewhere.player_id, elsewhere.consecutive_rounds, elsewhere.multiplier, elsewhere.source);
      if (existing) {
        await insertSel(tx, entry.id, input.seasonId, round.id, elsewhere.slot, existing.player_id, existing.consecutive_rounds, existing.multiplier, existing.source);
      }
      await log(input.slot, "add", elsewhere.player_id);
      return { changed: true, multiplier: elsewhere.multiplier };
    }

    const check = canAdd(teamStatus(sp.team_id));
    if (!check.ok) throw new LineupError(check.reason, check.reason.includes("started") ? "locked" : "invalid", 409);

    if (existing && existing.multiplier > 1 && !input.confirm) throw confirmError(existing.multiplier);

    let consecutive = 1;
    if (prevRound) {
      const prev = await tx.one<{ consecutive_rounds: number }>(
        `SELECT consecutive_rounds FROM lineup_selections WHERE entry_id = $1 AND round_id = $2 AND player_id = $3`,
        [entry.id, prevRound.id, input.playerId],
      );
      if (prev) consecutive = Math.min(prev.consecutive_rounds + 1, 4);
    }
    const multiplier = multiplierFor(consecutive, maxMult);

    if (existing) {
      await tx.query(`DELETE FROM lineup_selections WHERE id = $1`, [existing.id]);
      await log(input.slot, "remove", existing.player_id);
    }
    await insertSel(tx, entry.id, input.seasonId, round.id, input.slot, input.playerId, consecutive, multiplier, input.asAdmin ? "admin" : "user");
    await log(input.slot, "add", input.playerId);
    await tx.query(`INSERT INTO entry_rounds (entry_id, round_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [entry.id, round.id]);
    return { changed: true, multiplier };
  });
}

function confirmError(multiplier: number) {
  return new LineupError(
    `Replacing this player will cause you to lose their existing ${multiplier}x multiplier. Your replacement player will begin at 1x. Are you sure you want to continue?`,
    "confirm_required",
    409,
    { multiplier },
  );
}

async function insertSel(
  db: Db, entryId: number, seasonId: number, roundId: number, slot: string, playerId: number,
  consecutive: number, multiplier: number, source: string,
) {
  await db.query(
    `INSERT INTO lineup_selections (entry_id, season_id, round_id, slot, player_id, consecutive_rounds, multiplier, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [entryId, seasonId, roundId, slot, playerId, consecutive, multiplier, source],
  );
}

/**
 * Admin: recompute streaks/multipliers for every entry of a season from the stored snapshots,
 * in round order. Used after an administrative lineup correction.
 */
export async function recomputeMultipliers(db: Db, seasonId: number, adminUserId: string | null, reason: string) {
  const ctx = await loadSeasonContext(db, seasonId);
  const maxMult = await maxMultiplier(db, ctx);
  return db.tx(async (tx) => {
    await tx.query(`SET LOCAL app.admin_override = 'on'`);
    const sels = await tx.query<SelectionRow>(`SELECT * FROM lineup_selections WHERE season_id = $1`, [seasonId]);
    const byEntry = new Map<number, SelectionRow[]>();
    for (const s of sels) byEntry.set(s.entry_id, [...(byEntry.get(s.entry_id) ?? []), s]);
    let changed = 0;
    for (const list of byEntry.values()) {
      const prevStreak = new Map<number, number>(); // playerId -> consecutive in previous round
      for (const round of ctx.rounds) {
        const cur = list.filter((s) => s.round_id === round.id);
        const next = new Map<number, number>();
        for (const s of cur) {
          const c = Math.min((prevStreak.get(s.player_id) ?? 0) + 1, 4);
          next.set(s.player_id, c);
          const m = multiplierFor(c, maxMult);
          if (c !== s.consecutive_rounds || m !== s.multiplier) {
            await tx.query(`UPDATE lineup_selections SET consecutive_rounds = $2, multiplier = $3 WHERE id = $1`, [s.id, c, m]);
            changed++;
          }
        }
        prevStreak.clear();
        for (const [k, v] of next) prevStreak.set(k, v);
      }
    }
    await tx.query(
      `INSERT INTO admin_audit (admin_user_id, action, target, reason, after) VALUES ($1,'recompute_multipliers',$2,$3,$4)`,
      [adminUserId, `season:${seasonId}`, reason, JSON.stringify({ changed })],
    );
    return changed;
  });
}
