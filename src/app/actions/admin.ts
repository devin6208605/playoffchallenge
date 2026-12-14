"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { createPasswordReset } from "@/lib/auth/users";
import { getDb } from "@/lib/db";
import { advanceDemoClock, createDemoSeason, type ClockStep } from "@/lib/demo/season";
import { parseScoringConfig } from "@/lib/scoring/config";
import { audit, correctDefenseStats, correctPlayerStats, CSV_FORMATS, DEF_FIELDS, importCsv, STAT_FIELDS, type CsvKind } from "@/lib/services/admin";
import { recomputeMultipliers } from "@/lib/services/lineup";
import { recomputeScores } from "@/lib/services/scores";
import { createSeason } from "@/lib/services/season";
import { ensureDefaultScoringConfig } from "@/lib/services/scoringConfigs";
import { syncSeason } from "@/lib/sync/sync";
import { appUrl } from "@/lib/util/email";
import type { FormState } from "./auth";

const done = (ok: string): FormState => {
  revalidatePath("/admin", "layout");
  return { ok };
};
const fail = (e: unknown): FormState => ({ error: e instanceof Error ? e.message : String(e) });

export async function createSeasonAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const db = getDb();
  try {
    const year = Number(fd.get("year"));
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return { error: "Enter a valid NFL season year (e.g. 2026 for the 2026–27 playoffs)." };
    const provider = fd.get("provider") === "manual" ? "manual" : "espn";
    const configId = await ensureDefaultScoringConfig(db);
    const s = await createSeason(db, {
      slug: `nfl-${year}${provider === "manual" ? "-manual" : ""}`, year, name: String(fd.get("name") || `${year}–${String(year + 1).slice(2)} Playoffs`),
      isDemo: false, provider, scoringConfigId: configId,
    });
    await audit(db, admin.id, "create_season", `season:${s.id}`, { after: s });
    return done(`Created season "${s.name}". Set it active, then run a full sync once the playoff field is set.`);
  } catch (e) {
    return fail(e);
  }
}

export async function setActiveSeasonAction(fd: FormData) {
  const admin = await requireAdmin();
  const db = getDb();
  const id = Number(fd.get("seasonId"));
  await db.tx(async (tx) => {
    const s = await tx.one<{ is_demo: boolean }>(`SELECT is_demo FROM seasons WHERE id = $1`, [id]);
    if (!s) return;
    if (!s.is_demo) await tx.query(`UPDATE seasons SET is_active = false WHERE NOT is_demo AND id <> $1`, [id]);
    await tx.query(`UPDATE seasons SET is_active = NOT is_active WHERE id = $1`, [id]);
  });
  await audit(db, admin.id, "toggle_active_season", `season:${id}`);
  revalidatePath("/", "layout");
}

export async function updateRoundAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const db = getDb();
  const id = Number(fd.get("roundId"));
  const before = await db.one(`SELECT * FROM rounds WHERE id = $1`, [id]);
  const byeLock = String(fd.get("bye_lock_at") ?? "").trim();
  try {
    await db.query(`UPDATE rounds SET name = $2, short_name = $3, starts_on = $4, ends_on = $5, bye_lock_at = $6 WHERE id = $1`, [
      id, String(fd.get("name")), String(fd.get("short_name")), fd.get("starts_on") || null, fd.get("ends_on") || null, byeLock ? new Date(byeLock) : null,
    ]);
  } catch (e) {
    return fail(e);
  }
  await audit(db, admin.id, "update_round", `round:${id}`, { before, after: await db.one(`SELECT * FROM rounds WHERE id = $1`, [id]) });
  return done("Round saved.");
}

export async function syncAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const id = Number(fd.get("seasonId"));
  const r = await syncSeason(getDb(), id, { trigger: `admin:${admin.email}`, full: fd.get("full") === "1" });
  if (r.status === "error") return { error: `Sync failed: ${r.message}` };
  if (r.status === "skipped") return done(`Sync skipped: ${r.message}`);
  const d = r.details as Record<string, unknown>;
  const parts = [
    d.teams != null && `${d.teams} teams`,
    d.players != null && `${d.players} players`,
    `${d.games ?? 0} games`,
    `${d.statsGames ?? 0} box scores`,
    d.regularSeasonWeeksDone && `regular-season weeks loaded ${d.regularSeasonWeeksDone}`,
    Array.isArray(d.warnings) && d.warnings.length && `${d.warnings.length} warning(s), e.g. "${d.warnings[0]}"`,
  ].filter(Boolean);
  const more = typeof d.regularSeasonWeeksDone === "string" && !/^(\d+)\/\1$/.test(d.regularSeasonWeeksDone) && fd.get("full") === "1"
    ? " Click Full sync again to load more completed weeks (weeks not yet played load after they finish)." : "";
  return done(`Sync complete: ${parts.join(" · ")}.${more}`);
}

export async function recalcAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const db = getDb();
  const id = Number(fd.get("seasonId"));
  const reason = String(fd.get("reason") ?? "").trim() || "manual recalculation";
  const n = await recomputeScores(db, id);
  const m = await recomputeMultipliers(db, id, admin.id, reason);
  await audit(db, admin.id, "recalculate_scores", `season:${id}`, { reason, after: { scoreRows: n, multiplierFixes: m } });
  return done(`Recalculated ${n} player-round scores; ${m} multiplier corrections.`);
}

export async function demoSeasonAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  try {
    const s = await createDemoSeason(getDb(), { bots: Number(fd.get("bots") ?? 8) });
    await audit(getDb(), admin.id, "create_demo_season", `season:${s.id}`);
    return done(`Demo season (re)created: ${s.name}.`);
  } catch (e) {
    return fail(e);
  }
}

export async function demoClockAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  try {
    const r = await advanceDemoClock(getDb(), Number(fd.get("seasonId")), String(fd.get("step")) as ClockStep, admin.id);
    revalidatePath("/", "layout");
    return { ok: `Demo clock now ${r.simNow.toISOString()} · sync ${r.sync.status}` };
  } catch (e) {
    return fail(e);
  }
}

export async function csvImportAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const kind = String(fd.get("kind")) as CsvKind;
  if (!(kind in CSV_FORMATS)) return { error: "Unknown import type" };
  const file = fd.get("file");
  const text = file instanceof File && file.size > 0 ? await file.text() : String(fd.get("text") ?? "");
  if (!text.trim()) return { error: "Paste CSV text or choose a file." };
  if (text.length > 2_000_000) return { error: "File too large (2 MB max)." };
  try {
    const r = await importCsv(getDb(), Number(fd.get("seasonId")), kind, text, admin.id);
    return r.errors.length ? { error: `Imported ${r.rows} rows with ${r.errors.length} problem(s): ${r.errors.slice(0, 5).join("; ")}` } : done(`Imported ${r.rows} ${kind} rows.`);
  } catch (e) {
    return fail(e);
  }
}

export async function correctStatsAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const reason = String(fd.get("reason") ?? "").trim();
  if (reason.length < 3) return { error: "Give a reason for the correction (it is logged)." };
  const gameId = Number(fd.get("gameId"));
  try {
    if (fd.get("teamId")) {
      const values = Object.fromEntries(DEF_FIELDS.map((f) => [f, Number(fd.get(f) ?? 0)]));
      await correctDefenseStats(getDb(), admin.id, gameId, Number(fd.get("teamId")), values, reason);
    } else {
      const values = Object.fromEntries(STAT_FIELDS.map((f) => [f, Number(fd.get(f) ?? 0)]));
      await correctPlayerStats(getDb(), admin.id, gameId, Number(fd.get("playerId")), values, reason, fd.get("release") === "on");
    }
  } catch (e) {
    return fail(e);
  }
  return done("Correction saved, scores recalculated, and logged.");
}

export async function userAdminAction(fd: FormData) {
  const admin = await requireAdmin();
  const db = getDb();
  const id = String(fd.get("userId"));
  const op = String(fd.get("op"));
  if (id === admin.id && op !== "reset") return;
  const before = await db.one(`SELECT id, email, is_admin, disabled FROM users WHERE id = $1`, [id]);
  if (op === "admin") await db.query(`UPDATE users SET is_admin = NOT is_admin WHERE id = $1`, [id]);
  if (op === "disable") {
    await db.query(`UPDATE users SET disabled = NOT disabled WHERE id = $1`, [id]);
    await db.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
  }
  await audit(db, admin.id, `user:${op}`, `user:${id}`, { before, after: await db.one(`SELECT id, email, is_admin, disabled FROM users WHERE id = $1`, [id]) });
  revalidatePath("/admin/users");
}

export async function resetLinkAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const email = String(fd.get("email"));
  const r = await createPasswordReset(getDb(), email);
  if (!r) return { error: "No such user." };
  await audit(getDb(), admin.id, "generate_reset_link", `user:${r.userId}`);
  return { ok: `Reset link (valid 1 hour, share privately): ${appUrl()}/reset/${r.token}` };
}

export async function createScoringConfigAction(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const name = String(fd.get("name") ?? "").trim();
  if (name.length < 3) return { error: "Name the configuration." };
  try {
    const cfg = parseScoringConfig(JSON.parse(String(fd.get("config") ?? "")));
    await getDb().query(`INSERT INTO scoring_configs (name, config, created_by) VALUES ($1,$2,$3)`, [name, JSON.stringify(cfg), admin.id]);
    await audit(getDb(), admin.id, "create_scoring_config", name, { after: cfg });
  } catch (e) {
    return { error: `Invalid configuration: ${e instanceof Error ? e.message.slice(0, 300) : e}` };
  }
  return done("Scoring configuration created. Leagues can now select it (before kickoff).");
}
