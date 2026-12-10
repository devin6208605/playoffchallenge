import "./env.mts";
import { getDb } from "../src/lib/db/index.ts";
import { migrate } from "../src/lib/db/migrate.ts";
import { createDemoSeason } from "../src/lib/demo/season.ts";

const db = getDb();
await migrate(db);
const s = await createDemoSeason(db, { bots: Number(process.env.DEMO_BOTS ?? 8) });
console.log(`Demo season ready: "${s.name}" (id ${s.id}, slug ${s.slug}). Fictional teams; simulated clock set before Wild Card weekend.`);
process.exit(0);
