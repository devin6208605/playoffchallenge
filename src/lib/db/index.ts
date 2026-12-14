import { Pool, types, type PoolClient } from "pg";

/** Minimal database interface shared by node-postgres (runtime) and PGlite (tests). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}

// numeric → JS number (points are numeric(9,2)); int8 → number (counts).
types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
// DATE stays a plain 'YYYY-MM-DD' string (no timezone shifting).
types.setTypeParser(1082, (v) => v);

function wrapClient(client: PoolClient): Db {
  const db: Db = {
    async query(sql, params) {
      return (await client.query(sql, params as unknown[])).rows;
    },
    async one(sql, params) {
      return ((await db.query(sql, params))[0] ?? null) as never;
    },
    async tx(fn) {
      return fn(db); // already inside a transaction
    },
  };
  return db;
}

export function pgDb(pool: Pool): Db {
  const db: Db = {
    async query(sql, params) {
      return (await pool.query(sql, params as unknown[])).rows;
    },
    async one(sql, params) {
      return ((await db.query(sql, params))[0] ?? null) as never;
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrapClient(client));
        await client.query("COMMIT");
        return result;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
  return db;
}

const g = globalThis as unknown as { __pcDb?: Db; __pcPool?: Pool };

/** Override the database (tests). */
export function setDb(db: Db) {
  g.__pcDb = db;
}

/**
 * Hosted Postgres (Supabase, Neon, …) needs TLS. node-postgres lets `sslmode` in the URL
 * override the `ssl` option (and treats `require` as full certificate verification, which
 * fails against Supabase's own CA), so TLS options are set here and `sslmode` is removed.
 * `DATABASE_SSL=verify` turns on certificate verification; `DATABASE_SSL=off` disables TLS.
 */
export function connectionOptions(url: string): { connectionString: string; ssl: false | { rejectUnauthorized: boolean } } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { connectionString: url, ssl: false };
  }
  const mode = (parsed.searchParams.get("sslmode") ?? "").toLowerCase();
  const local = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(parsed.hostname);
  const setting = (process.env.DATABASE_SSL ?? "").toLowerCase();
  const wantSsl = setting === "off" ? false : setting === "verify" || setting === "on" ? true : mode ? mode !== "disable" : !local;
  parsed.searchParams.delete("sslmode");
  parsed.searchParams.delete("channel_binding");
  return { connectionString: parsed.toString(), ssl: wantSsl ? { rejectUnauthorized: setting === "verify" } : false };
}

export function getDb(): Db {
  if (g.__pcDb) return g.__pcDb;
  // Vercel storage integrations (Neon, Supabase) set POSTGRES_URL as well as / instead of DATABASE_URL.
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL is not set. See .env.example.");
  const { connectionString, ssl } = connectionOptions(url);
  g.__pcPool = new Pool({ connectionString, max: Number(process.env.DATABASE_POOL_MAX ?? 5), ssl });
  g.__pcDb = pgDb(g.__pcPool);
  return g.__pcDb;
}

export const num = (v: unknown): number => (v == null ? 0 : typeof v === "number" ? v : Number(v));
