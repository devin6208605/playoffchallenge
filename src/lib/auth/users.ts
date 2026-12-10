import type { Db } from "@/lib/db";
import { hashPassword, randomToken, sha256, validatePassword, verifyPassword } from "./password";

export interface User {
  id: string; email: string; display_name: string; is_admin: boolean; disabled: boolean; time_zone_pref: "local" | "eastern"; created_at: Date;
}
const USER_COLS = `id, email, display_name, is_admin, disabled, time_zone_pref, created_at`;
export const SESSION_DAYS = 30;

export class AuthError extends Error {}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function registerUser(db: Db, email: string, password: string, displayName: string): Promise<User> {
  email = email.trim().toLowerCase();
  displayName = displayName.trim().slice(0, 40);
  if (!EMAIL_RE.test(email)) throw new AuthError("Enter a valid email address.");
  if (displayName.length < 2) throw new AuthError("Display name must be at least 2 characters.");
  const pwErr = validatePassword(password);
  if (pwErr) throw new AuthError(pwErr);
  const hash = await hashPassword(password);
  // The first account created becomes an administrator (bootstrap); later ones are regular users.
  const u = await db.one<User>(
    `INSERT INTO users (email, password_hash, display_name, is_admin)
     VALUES ($1, $2, $3, NOT EXISTS (SELECT 1 FROM users WHERE email NOT LIKE '%.invalid'))
     ON CONFLICT DO NOTHING RETURNING ${USER_COLS}`,
    [email, hash, displayName],
  );
  if (!u) throw new AuthError("An account with that email already exists.");
  return u;
}

export async function authenticate(db: Db, email: string, password: string): Promise<User> {
  const row = await db.one<User & { password_hash: string }>(
    `SELECT ${USER_COLS}, password_hash FROM users WHERE lower(email) = lower($1)`,
    [email.trim()],
  );
  // Always run a hash comparison to keep timing similar for unknown emails.
  const ok = row ? await verifyPassword(password, row.password_hash) : (await hashPassword(password), false);
  if (!row || !ok) throw new AuthError("Incorrect email or password.");
  if (row.disabled) throw new AuthError("This account has been disabled.");
  const { password_hash: _ignored, ...user } = row;
  return user;
}

export async function createSession(db: Db, userId: string): Promise<{ token: string; expires: Date }> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400e3);
  await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)`, [sha256(token), userId, expires]);
  return { token, expires };
}

export async function userForSession(db: Db, token: string | undefined): Promise<User | null> {
  if (!token) return null;
  return db.one<User>(
    `SELECT ${USER_COLS.split(", ").map((c) => "u." + c).join(", ")} FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND NOT u.disabled`,
    [sha256(token)],
  );
}

export async function destroySession(db: Db, token: string | undefined) {
  if (token) await db.query(`DELETE FROM sessions WHERE token_hash = $1`, [sha256(token)]);
}

export async function createPasswordReset(db: Db, email: string): Promise<{ token: string; userId: string } | null> {
  const u = await db.one<{ id: string }>(`SELECT id FROM users WHERE lower(email) = lower($1) AND NOT disabled`, [email.trim()]);
  if (!u) return null;
  const token = randomToken();
  await db.query(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2, now() + interval '1 hour')`, [sha256(token), u.id]);
  return { token, userId: u.id };
}

export async function resetPassword(db: Db, token: string, newPassword: string) {
  const err = validatePassword(newPassword);
  if (err) throw new AuthError(err);
  const hash = await hashPassword(newPassword);
  await db.tx(async (tx) => {
    const r = await tx.one<{ user_id: string }>(
      `UPDATE password_resets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
      [sha256(token)],
    );
    if (!r) throw new AuthError("This reset link is invalid or has expired.");
    await tx.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [r.user_id, hash]);
    await tx.query(`DELETE FROM sessions WHERE user_id = $1`, [r.user_id]);
  });
}

export async function changePassword(db: Db, userId: string, current: string, next: string) {
  const row = await db.one<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1`, [userId]);
  if (!row || !(await verifyPassword(current, row.password_hash))) throw new AuthError("Current password is incorrect.");
  const err = validatePassword(next);
  if (err) throw new AuthError(err);
  await db.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, await hashPassword(next)]);
}
