import { PGlite, types } from "@electric-sql/pglite";
import type { Db } from "@/lib/db";
import { migrate } from "@/lib/db/migrate";

type Q = { query: PGlite["query"]; exec: PGlite["exec"] };

function wrap(q: Q, root: PGlite | null): Db {
  const db: Db = {
    async query(sql, params) {
      if (!params || params.length === 0) {
        const res = await q.exec(sql);
        return (res[res.length - 1]?.rows ?? []) as never[];
      }
      return (await q.query(sql, params as unknown[])).rows as never[];
    },
    async one(sql, params) {
      return ((await db.query(sql, params))[0] ?? null) as never;
    },
    async tx(fn) {
      if (!root) return fn(db);
      return root.transaction(async (tx) => fn(wrap(tx as unknown as Q, null)));
    },
  };
  return db;
}

export async function makeTestDb(): Promise<Db> {
  const pg = new PGlite({
    parsers: { [types.NUMERIC]: (v: string) => parseFloat(v), [types.INT8]: (v: string) => parseInt(v, 10), [types.DATE]: (v: string) => v },
  });
  const db = wrap(pg, pg);
  await migrate(db);
  return db;
}
