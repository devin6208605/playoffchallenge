import { expect, it } from "vitest";
import { makeTestDb } from "./helpers/pglite";
it("migrates and parses numerics", async () => {
  const db = await makeTestDb();
  const r = await db.one<{ n: number; u: string }>(`SELECT 1.25::numeric(9,2) AS n, gen_random_uuid()::text AS u`);
  expect(r!.n).toBe(1.25);
});
