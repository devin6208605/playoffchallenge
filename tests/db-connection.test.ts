import { expect, it } from "vitest";
import { connectionOptions } from "@/lib/db";
it("conn", () => {
  expect(connectionOptions("postgres://pc:pc@localhost:5432/playoff")).toEqual({ connectionString: "postgres://pc:pc@localhost:5432/playoff", ssl: false });
  const n = connectionOptions("postgresql://u:p@ep-x.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require");
  expect(n.ssl).toEqual({ rejectUnauthorized: false }); expect(n.connectionString).not.toContain("sslmode");
  expect(connectionOptions("postgres://u:p@aws-0.pooler.supabase.com:6543/postgres").ssl).toEqual({ rejectUnauthorized: false });
  expect(connectionOptions("postgres://u:p@db.local:5432/x?sslmode=disable").ssl).toBe(false);
});
