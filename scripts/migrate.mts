import "./env.mts";
import { getDb } from "../src/lib/db/index.ts";
import { migrate } from "../src/lib/db/migrate.ts";
import { ensureDefaultScoringConfig } from "../src/lib/services/scoringConfigs.ts";

const db = getDb();
const applied = await migrate(db);
await ensureDefaultScoringConfig(db);
console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
process.exit(0);
