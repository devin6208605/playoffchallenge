import crypto from "node:crypto";
import type { Db } from "@/lib/db";
import { firstKickoff } from "@/lib/game/state";
import { LineupError } from "./lineup";
import { loadSeasonContext } from "./season";

export interface League {
  id: number; season_id: number; name: string; description: string | null; commissioner_id: string;
  invite_code: string; scoring_config_id: number; created_at: Date;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

export function generateInviteCode(len = 8): string {
  const bytes = crypto.randomBytes(len);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

async function competitionStarted(db: Db, seasonId: number): Promise<boolean> {
  const ctx = await loadSeasonContext(db, seasonId);
  const first = firstKickoff(1, ctx.gamesLite);
  return ctx.games.some((g) => g.status !== "scheduled" && g.status !== "postponed") || (first != null && ctx.now >= first);
}

export async function createLeague(
  db: Db,
  input: { userId: string; seasonId: number; entryId: number; name: string; description?: string; scoringConfigId: number },
): Promise<League> {
  const name = input.name.trim().slice(0, 60);
  if (name.length < 3) throw new LineupError("League name must be at least 3 characters.", "invalid");
  return db.tx(async (tx) => {
    const entry = await tx.one<{ id: number }>(`SELECT id FROM entries WHERE id = $1 AND user_id = $2 AND season_id = $3`, [input.entryId, input.userId, input.seasonId]);
    if (!entry) throw new LineupError("Create your entry for this season first.", "forbidden", 403);
    let league: League | null = null;
    for (let i = 0; i < 5 && !league; i++) {
      league = await tx.one<League>(
        `INSERT INTO leagues (season_id, name, description, commissioner_id, invite_code, scoring_config_id)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (invite_code) DO NOTHING RETURNING *`,
        [input.seasonId, name, input.description?.trim().slice(0, 500) || null, input.userId, generateInviteCode(), input.scoringConfigId],
      );
    }
    if (!league) throw new Error("Could not allocate an invite code");
    await tx.query(`INSERT INTO league_members (league_id, entry_id) VALUES ($1,$2)`, [league.id, entry.id]);
    return league;
  });
}

export async function getLeagueByCode(db: Db, code: string): Promise<League | null> {
  return db.one<League>(`SELECT * FROM leagues WHERE invite_code = $1`, [code.trim().toUpperCase()]);
}

export async function getLeague(db: Db, id: number): Promise<League | null> {
  return db.one<League>(`SELECT * FROM leagues WHERE id = $1`, [id]);
}

export async function joinLeague(db: Db, userId: string, code: string): Promise<League> {
  const league = await getLeagueByCode(db, code);
  if (!league) throw new LineupError("No league found with that invite code.", "not_found", 404);
  const entry = await db.one<{ id: number }>(`SELECT id FROM entries WHERE user_id = $1 AND season_id = $2`, [userId, league.season_id]);
  if (!entry) throw new LineupError("Create your entry for this season before joining.", "forbidden", 403);
  await db.query(`INSERT INTO league_members (league_id, entry_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [league.id, entry.id]);
  return league;
}

export async function leaveLeague(db: Db, userId: string, leagueId: number) {
  const league = await getLeague(db, leagueId);
  if (!league) throw new LineupError("League not found.", "not_found", 404);
  if (league.commissioner_id === userId) throw new LineupError("The commissioner cannot leave their own league.", "invalid");
  await db.query(
    `DELETE FROM league_members WHERE league_id = $1 AND entry_id IN (SELECT id FROM entries WHERE user_id = $2)`,
    [leagueId, userId],
  );
}

export async function removeMember(db: Db, actingUserId: string, leagueId: number, entryId: number, isAdmin = false) {
  const league = await getLeague(db, leagueId);
  if (!league) throw new LineupError("League not found.", "not_found", 404);
  if (league.commissioner_id !== actingUserId && !isAdmin) throw new LineupError("Only the commissioner can remove members.", "forbidden", 403);
  if (!isAdmin && (await competitionStarted(db, league.season_id))) {
    throw new LineupError("Membership is frozen once the playoffs have started.", "not_editable");
  }
  const owner = await db.one<{ user_id: string }>(`SELECT user_id FROM entries WHERE id = $1`, [entryId]);
  if (owner?.user_id === league.commissioner_id) throw new LineupError("The commissioner cannot be removed.", "invalid");
  await db.query(`DELETE FROM league_members WHERE league_id = $1 AND entry_id = $2`, [leagueId, entryId]);
}

export async function updateLeague(
  db: Db, actingUserId: string, leagueId: number,
  patch: { name?: string; description?: string | null; scoringConfigId?: number; regenerateCode?: boolean },
  admin?: { userId: string; reason: string },
) {
  const league = await getLeague(db, leagueId);
  if (!league) throw new LineupError("League not found.", "not_found", 404);
  if (league.commissioner_id !== actingUserId && !admin) throw new LineupError("Only the commissioner can edit this league.", "forbidden", 403);
  const started = await competitionStarted(db, league.season_id);
  if (patch.scoringConfigId != null && patch.scoringConfigId !== league.scoring_config_id && started && !admin) {
    throw new LineupError("Scoring rules are locked once the playoffs begin. Ask an administrator for a documented correction.", "not_editable");
  }
  const name = patch.name?.trim().slice(0, 60);
  if (name != null && name.length < 3) throw new LineupError("League name must be at least 3 characters.", "invalid");
  const after = await db.one<League>(
    `UPDATE leagues SET name = COALESCE($2, name),
       description = CASE WHEN $3::boolean THEN $4 ELSE description END,
       scoring_config_id = COALESCE($5, scoring_config_id),
       invite_code = CASE WHEN $6::boolean THEN $7 ELSE invite_code END
     WHERE id = $1 RETURNING *`,
    [leagueId, name ?? null, patch.description !== undefined, patch.description?.trim().slice(0, 500) || null,
     patch.scoringConfigId ?? null, !!patch.regenerateCode, generateInviteCode()],
  );
  if (admin) {
    await db.query(
      `INSERT INTO admin_audit (admin_user_id, action, target, reason, before, after) VALUES ($1,'update_league',$2,$3,$4,$5)`,
      [admin.userId, `league:${leagueId}`, admin.reason, JSON.stringify(league), JSON.stringify(after)],
    );
  }
  return after!;
}

export async function leaguesForUser(db: Db, userId: string, seasonId?: number) {
  return db.query<League & { member_count: number; season_name: string; is_demo: boolean }>(
    `SELECT l.*, s.name AS season_name, s.is_demo,
            (SELECT count(*)::int FROM league_members m2 WHERE m2.league_id = l.id) AS member_count
     FROM leagues l
     JOIN league_members m ON m.league_id = l.id
     JOIN entries e ON e.id = m.entry_id AND e.user_id = $1
     JOIN seasons s ON s.id = l.season_id
     ${seasonId ? "WHERE l.season_id = $2" : ""}
     ORDER BY s.is_demo, s.year DESC, l.name`,
    seasonId ? [userId, seasonId] : [userId],
  );
}

export async function leagueMembers(db: Db, leagueId: number) {
  return db.query<{ entry_id: number; entry_name: string; user_id: string; display_name: string; joined_at: Date }>(
    `SELECT e.id AS entry_id, e.name AS entry_name, u.id AS user_id, u.display_name, m.joined_at
     FROM league_members m JOIN entries e ON e.id = m.entry_id JOIN users u ON u.id = e.user_id
     WHERE m.league_id = $1 ORDER BY m.joined_at`,
    [leagueId],
  );
}

export async function isLeagueMember(db: Db, leagueId: number, userId: string) {
  const r = await db.one(
    `SELECT 1 FROM league_members m JOIN entries e ON e.id = m.entry_id WHERE m.league_id = $1 AND e.user_id = $2`,
    [leagueId, userId],
  );
  return !!r;
}
