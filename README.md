# Playoff Challenge

A full-stack fantasy football playoff game. Before each playoff round you pick
8 players (QB, 2 RB, 2 WR, TE, K, DEF). If you keep a player in your lineup
for consecutive rounds, their points are multiplied by 1x, 2x, 3x and then 4x.
Players lock one by one at their game's kickoff. Everything is decided and
enforced on the server.

> Independent fan-made project. Not affiliated with, endorsed by, or
> sponsored by the NFL or any team. Team names, logos and photos come from the
> data provider for real seasons only. The demo season uses invented teams.

- **Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, PostgreSQL (Supabase or any Postgres 14+), Vercel
- **Data:** ESPN's public JSON API (no key). There is a pluggable provider layer, a CSV/manual fallback and a fully simulated demo provider.
- **Design notes, rules, provider evaluation, assumptions, checklist:** [`docs/DESIGN.md`](docs/DESIGN.md)

---

## 1. Quick start (local)

Requirements: Node 20.9+ and PostgreSQL 14+ (local, Docker or Supabase).

```bash
npm install
```

```bash
cp .env.example .env.local      # then edit DATABASE_URL
```

```bash
npm run db:migrate              # creates all tables
```

```bash
npm run db:seed-demo            # optional: fictional demo playoffs + bots + "Demo League"
```

```bash
npm run dev                     # http://localhost:3000
```

The **first account you create becomes the administrator**. To promote
someone else later:

```bash
npm run admin:promote -- someone@example.com
```

Postgres in Docker, if you need one:

```bash
docker run -d --name pc-db -e POSTGRES_USER=pc -e POSTGRES_PASSWORD=pc -e POSTGRES_DB=playoff -p 5432:5432 postgres:16
```

### Try the demo

1. Run `npm run db:seed-demo`, or use **Admin → Demo season → Create / reset demo season**.
2. Sign up, open **My Lineup** and create your entry. Fill the 8 slots.
3. In **Admin → Seasons & sync**, use the simulated-clock buttons (+15 min,
   +1 hour, To next kickoff, To end of round) to play the postseason
   forward. You will see players lock, live scores, eliminations, carryover
   with 2x/3x/4x multipliers, and the leaderboard and bracket updating.
4. To join the demo league, use invite code `DEMO2027` (**Leagues → Join**).

Demo data lives in its own season (`is_demo = true`) with fictional teams and
bot accounts on a reserved `.invalid` domain. It never mixes with real
seasons, and bots never touch human lineups.

## 2. Database

The schema is in `db/migrations/*.sql`. `npm run db:migrate` applies pending
files in order and records them in `schema_migrations`. It is safe to run
on every deploy.

**Supabase:** create a project, then copy *Project Settings → Database →
Connection string*. On Vercel, use the **transaction pooler** URI (port 6543).
SSL is enabled automatically for Supabase hosts. Run migrations from your
machine with that URL:

```bash
DATABASE_URL="postgres://…supabase.com:6543/postgres" npm run db:migrate
```

Supabase is used only as Postgres. Authentication is built into the app
(scrypt password hashes, httpOnly session cookies). See DESIGN.md §2 for why.

## 3. Environment variables

All of these are documented in [`.env.example`](.env.example). None of them
is exposed to the browser (there are no `NEXT_PUBLIC_` variables).

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string |
| `APP_URL` | yes (prod) | Public URL used in invite and reset links |
| `CRON_SECRET` | yes (prod) | Protects `/api/cron/sync` (Bearer token) |
| `SYNC_STALE_SECONDS` | no (60) | During live games, a page view refreshes data older than this |
| `ROSTER_SYNC_HOURS` | no (6) | Roster and injury refresh interval |
| `STAT_CORRECTION_DAYS` | no (4) | Re-sync window for final games (official stat corrections) |
| `DISABLE_VIEW_SYNC` | no | `1` turns off page-view-triggered syncs |
| `ESPN_BASE_URL` | no | Override the ESPN host (proxy or mirror) |
| `PROVIDER_MIN_INTERVAL_MS`, `PROVIDER_CACHE_TTL_MS` | no | Provider rate limit and response cache |
| `RESEND_API_KEY`, `EMAIL_FROM` | no | Send password-reset email through Resend. If unset, reset links are written to the server log, and admins can also generate one under Admin → Users. |
| `DEMO_BOTS` | no (8) | Bot entries created with a demo season |

## 4. Tests

```bash
npm test          # vitest: unit + DB integration (in-process PGlite, no server needed)
```

```bash
npm run lint      # TypeScript type-check
```

Coverage includes the PPR scoring table and points-allowed tiers, the
multiplier rules (including the required case: 8 rec / 100 yd / 1 TD = 24 →
48 → 72 → 96, plus negatives, the cap, missed rounds, replacements, slot
moves and temporary edits), byes, eliminations, kickoff locks, postponed
games, reseeding, ties in ranking, ESPN box-score parsing against real 2025
playoff fixtures, and a full simulated season end to end. That end-to-end test
covers locking, hidden picks, carryover, stat corrections, the DB
locked-selection guard, and leagues (including the lock on scoring changes after kickoff).

## 5. NFL data provider

`src/lib/providers/` defines a `NflDataProvider` interface with three
implementations:

- **`espn`** (default, automatic): playoff seeds from standings, the
  postseason schedule and status, rosters and injuries, box scores, scoring
  plays (FG distance, 2-pt conversions, D/ST TDs, safeties, blocked kicks) and
  regular-season totals. The API is unofficial and undocumented, and it can
  change without notice. All calls are server-side, with a timeout, retries
  with backoff, a minimum interval between calls and a short response cache.
  If a sync fails, the last good data stays in place. The UI shows "last data
  update" and the admin page shows errors.
- **`manual`**: no automatic calls. Load teams, players, games and stats
  through **Admin → Stats & CSV** (CSV formats are listed on that page). Use
  this as a fallback, or switch a season to it if ESPN breaks mid-playoffs.
  Manually edited rows are flagged and never overwritten by later syncs.
- **`demo`**: replays a generated fictional postseason against a simulated
  clock.

To add a licensed feed (SportsDataIO, Sportradar…), implement the interface
in a new file, register it in `providerFor()` (`src/lib/sync/sync.ts`) and
add its key as a server-only env var. DESIGN.md §2 compares the options.

**Refresh cadence.** A scheduled call to `/api/cron/sync` and page views
during live game windows (at most every `SYNC_STALE_SECONDS`) both trigger a
sync. A database row lock prevents overlapping runs. Open lineup pages
auto-refresh every 45 s during live games.

## 6. Deploy (Vercel + Supabase)

1. Push this repo to GitHub and import it in Vercel. Framework: Next.js; there are no special build settings.
2. Set `DATABASE_URL` (pooler URI), `APP_URL` and `CRON_SECRET`, plus email vars if wanted.
3. Migrations run automatically on Vercel (`vercel-build` script). Elsewhere, run `npm run db:migrate` against the production DB.
4. Deploy, sign up (first user = admin), then create the season in **Admin**.
5. **Scheduling.** `vercel.json` registers a daily cron (`/api/cron/sync`,
   10:00 UTC), the most frequency Vercel's Hobby plan allows. For live game
   days:
   - On **Vercel Pro**, change the schedule to `* * * * *` (every minute)
     during the playoffs; or
   - Use any external scheduler (cron-job.org, GitHub Actions, UptimeRobot)
     to call the endpoint every 1–5 minutes:

     ```bash
     curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://your-app.vercel.app/api/cron/sync
     ```

   Page-view syncs also keep live data fresh while people are on the site.

### Free online demo (Vercel Hobby + Neon free tier)

Both free plans need no credit card. This takes about 10 minutes and needs nothing installed on your computer.

1. Sign in at vercel.com with GitHub (Hobby plan). **Add New → Project**,
   import this repository and click **Deploy**. The first build **fails**
   with "DATABASE_URL is not set". That is expected, because there is no
   database yet.
2. In the project, go to **Storage → Create Database → Neon** and choose the
   **Free** plan. Pick the region closest to your Vercel functions (by
   default *US East / Washington, D.C.*, so choose Neon's US East). Connect
   it to the project for all environments. This sets `DATABASE_URL`
   automatically.
3. **Settings → Environment Variables**: optionally add `CRON_SECRET` (any
   long random string). `APP_URL` falls back to the production URL Vercel
   provides.
4. **Deployments → ⋯ → Redeploy**. The build (`npm run vercel-build`) runs the
   database migrations first, then builds the app.
5. Open the site and **sign up straight away**, because the first account
   becomes the admin. Go to **Admin → Create / reset demo season**, then play:
   create your entry on My Lineup, join league `DEMO2027`, and use the
   simulated-clock buttons on the Admin page.

Supabase's free tier works too: use its **Session pooler** connection
string as `DATABASE_URL`. Note that free Supabase projects pause after a
week of inactivity.

## 7. Running a new season (real NFL data)

For the 2026–27 playoffs, ESPN currently lists Wild Card weekend as **Jan 16–18, 2027**, after Week 18 on
Jan 9–10. You can create the season early. Until ESPN fills in the matchups, its placeholder games ("TBD at
TBD") are skipped, and games whose kickoff time is still TBD don't lock anyone.

1. **Admin → Seasons & sync → Create a real season.** Enter year `2026` and provider ESPN, then click **Create**.
2. Click **Full sync**. This imports the 14 teams and seeds, the real rosters (QB/RB/WR/TE/K plus team DEF) and
   regular-season stats for the player list. It loads as many finished weeks as fit in about 35 s. Click
   **Full sync** again until it shows `regular-season weeks loaded 18/18` (weeks still being played load after
   they finish).
3. **Seeds can change until Week 18 ends.** After the final regular-season game, click **Full sync** once
   more. Wait until then before inviting players.
4. Check **Round names, dates & bye-lock time**. The bye lock defaults to the first Wild Card kickoff.
5. Click **Activate** on the real season. Only one real season can be active, and it becomes the default for
   everyone. The demo season stays separate; you can deactivate it so nobody lands in it by mistake.
6. During the playoffs, scores refresh when people view the site during live games. For guaranteed live
   updates, set up a free external scheduler (§6, step 5) to call `/api/cron/sync` every 1–5 minutes on game
   days. Later rounds fill in automatically as ESPN publishes them.
7. If ESPN data is ever wrong or missing, fix it in **Admin → Stats & CSV**. Edited rows are never overwritten
   by later syncs, and every change to locked or final data is logged in the **Audit log**.

## 8. Project layout

```
db/migrations/        SQL schema (tables, indexes, locked-selection trigger)
docs/DESIGN.md        decisions, rules, provider evaluation, assumptions, checklist
scripts/              migrate, seed demo, promote admin
src/lib/scoring/      pure scoring + multiplier + ranking engine
src/lib/game/         pure game state: byes, eliminations, locks, bracket reseeding
src/lib/services/     DB-backed services (lineups, scores, leaderboards, leagues, admin)
src/lib/providers/    ESPN, demo, provider interface, resilient HTTP client
src/lib/sync/         sync job and page-view refresh
src/lib/auth/         passwords, sessions, resets
src/app/              pages, server actions, API routes
tests/                vitest suites + real ESPN fixtures
```
