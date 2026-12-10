import type { Db } from "@/lib/db";
import { DEFAULT_PPR, parseScoringConfig, type ScoringConfig } from "@/lib/scoring/config";

export interface ScoringConfigRow { id: number; name: string; config: ScoringConfig; is_system: boolean }

export async function ensureDefaultScoringConfig(db: Db): Promise<number> {
  const existing = await db.one<{ id: number }>(`SELECT id FROM scoring_configs WHERE is_system AND name = 'Full PPR (default)'`);
  if (existing) return existing.id;
  const row = await db.one<{ id: number }>(
    `INSERT INTO scoring_configs (name, config, is_system) VALUES ('Full PPR (default)', $1, true) RETURNING id`,
    [JSON.stringify(DEFAULT_PPR)],
  );
  return row!.id;
}

export async function getScoringConfig(db: Db, id: number): Promise<ScoringConfigRow> {
  const row = await db.one<ScoringConfigRow>(`SELECT id, name, config, is_system FROM scoring_configs WHERE id = $1`, [id]);
  if (!row) throw new Error(`Scoring config ${id} not found`);
  return { ...row, config: parseScoringConfig(row.config) };
}

export async function listScoringConfigs(db: Db): Promise<ScoringConfigRow[]> {
  return db.query<ScoringConfigRow>(`SELECT id, name, config, is_system FROM scoring_configs ORDER BY is_system DESC, id`);
}

/** All scoring configs that need computed scores for a season (default + any league configs). */
export async function configsInUse(db: Db, seasonId: number): Promise<number[]> {
  const rows = await db.query<{ id: number }>(
    `SELECT scoring_config_id AS id FROM seasons WHERE id = $1
     UNION SELECT DISTINCT scoring_config_id FROM leagues WHERE season_id = $1`,
    [seasonId],
  );
  return rows.map((r) => r.id);
}
