import "./env.mts";
import { getDb } from "../src/lib/db/index.ts";

const email = process.argv[2];
if (!email) {
  console.error("Usage: npm run admin:promote -- you@example.com");
  process.exit(1);
}
const r = await getDb().query(`UPDATE users SET is_admin = true WHERE lower(email) = lower($1) RETURNING email`, [email]);
console.log(r.length ? `${email} is now an administrator.` : `No user with email ${email}.`);
process.exit(0);
