# Playoff Challenge — Design, Rules & Decisions

This document records the architecture, the game rules exactly as the code
implements them, the assumptions made, and the development checklist.
It is the reference for anyone changing scoring or multiplier logic.

> Playoff Challenge is an independent, fan-made game. It is not affiliated with,
> endorsed by, or sponsored by the NFL or any team.

---

## 1. Reference screenshots — what we took from them

| Screenshot element | Implemented as |
|---|---|
| Header bar: entry name, Score, Rank, Week Score, Week Rank | `LineupHeader` — total, overall rank, round score, round rank |
| Left rail: "ROUND 1 / Wild Card / dates", score & rank | `RoundRail` — four round tabs with dates from the DB |
| Eight position cards in one row (QB RB RB WR WR TE K DEF) | `LineupGrid` — horizontal row on desktop, wraps on tablet/mobile |
| Card: position top-left, headshot, team badge, name, game line, "START %" | `PlayerCard` |
| Empty slot: silhouette + "+ ADD" | `EmptySlot` → opens the player panel filtered to that position |
| 2x / 3x / 4x badges (gold / orange / red) | `MultiplierBadge` |
| "Yes — you can start a player on their bye week" | Bye notice on card + selection panel message |
| Ownership %, game / injury status (DNP / INJ) | Start % on every card, injury chip (Q / D / OUT / IR) |
| Expandable stats on a selected card | `PlayerDetail` modal: stats, base, multiplier, awarded points |

The look follows the same information layout (dark, dense, position-first
cards) but uses an original "Playoff Challenge" brand, palette and
typography. No NFL marks are bundled with the app. Team logos and player
headshots are shown only when the configured data provider supplies image
URLs; otherwise colored team badges and silhouettes are used (always the case
for the fictional demo season).

## 2. Architecture

```
Browser ──► Next.js 16 App Router (Vercel)
             ├─ Server Components (pages read the DB directly)
             ├─ Route handlers /api/*  (JSON for lineup edits, cron, admin)
             ├─ Server Actions (auth forms, leagues, profile, admin forms)
             └─ src/lib
                 ├─ scoring/   pure: scoring config, stat → points, multipliers, ranking
                 ├─ game/      pure: locking, eligibility, reseeding, round state
                 ├─ db/        Postgres adapter (pg in prod, PGlite in tests), migrations
                 ├─ services/  lineup, leaderboard, leagues, players, admin, audit
                 ├─ providers/ NflDataProvider interface + ESPN, Demo, Manual(CSV)
                 ├─ sync/      orchestrates provider → DB → score recompute
                 └─ auth/      scrypt passwords, DB sessions, reset tokens
PostgreSQL (Supabase or any Postgres 14+)
Scheduler: Vercel Cron → /api/cron/sync (+ optional external 1-minute pinger)
```

Key principles

* **Pure core.** Scoring, multipliers, locks and reseeding are pure TypeScript
  functions with no I/O. They are unit-tested in isolation and reused by the
  services, the sync job and the demo generator.
* **Derived state, not counters.** Round status, eliminations, round scores,
  totals and ranks are always derived from: games, raw stats, and lineup
  snapshots. `player_round_scores` is a cache that can be rebuilt at any time
  from raw stats (`Admin → Recalculate`).
* **One code path for demo and real data.** The demo season is driven by a
  `DemoProvider` that replays a pre-generated script against a simulated
  clock (`seasons.sim_now`). Everything downstream (sync, locking, carryover,
  scoring) is the same code that runs for the real season.
* **Server is the authority.** The browser sends only `{round, slot, playerId}`.
  Eligibility, locking, ownership, duplicates and the multiplier are decided
  server-side; the DB adds a trigger that blocks changes to locked selections.

### Decision: authentication

The brief suggests Supabase for database *and* auth. We use Supabase (or any
Postgres) for the database, but implement email/password auth inside the app
(scrypt hashes, HTTP-only session cookies stored hashed in Postgres, single-use
reset tokens). Reasons: it runs identically against local Postgres, Supabase
and the in-process test database; it needs no extra SDK or service keys;
and authorization stays in one place (the server code that already enforces
lineup rules). Password-reset emails are sent through Resend when
`RESEND_API_KEY` is set; without it, the reset link is printed to the server
log and an admin can generate a reset link from the admin panel.
Google sign-in is not implemented (it would need OAuth client setup and was
listed as optional).

### Decision: data provider

| Provider | Cost | Auth | Postseason player stats | Notes |
|---|---|---|---|---|
| **ESPN public site API** (`site.api.espn.com`) | Free | None | Yes — full box score (passing, rushing, receiving incl. receptions, fumbles, kicking, returns, defense), scoring plays, team stats, injuries, rosters, standings with seeds | Undocumented and unofficial; no SLA; can change without notice; terms do not grant commercial rights. Fine for a small private group. **Default.** |
| SportsDataIO | Free trial (scrambled data); paid plans for real-time | API key | Yes | Good docs and fantasy-specific feeds; real data requires a paid plan. |
| Sportradar | Trial, then enterprise pricing | API key | Yes, official partner data | Most reliable, priced for businesses. |
| MySportsFeeds | Low-cost personal tier | API key | Yes | Reasonable fallback for a paid option. |
| Manual / CSV | Free | — | Whatever you enter | Built-in fallback: admin CSV import of games and stats. |

ESPN is the default because it is free, needs no key, and returns every
statistic the PPR table needs. Because it is unofficial, the provider layer is
an interface (`src/lib/providers/types.ts`): adding SportsDataIO or Sportradar
means implementing five methods; the frontend and scoring engine do not change.
The CSV importer is always available as a fallback. Projections are **not**
shown — ESPN's free endpoints do not expose reliable projections and the brief
asks not to fabricate them.

### Decision: scheduler

`vercel.json` defines a cron hitting `/api/cron/sync`. Vercel Hobby crons run
at most once per day; Pro crons can run every minute. For 30–60 s live
updates on Hobby, point any free external scheduler (cron-job.org, GitHub
Actions every 5 min, UptimeRobot) at `/api/cron/sync` with the
`Authorization: Bearer $CRON_SECRET` header. In addition, page views trigger a
throttled background refresh when data is older than `SYNC_STALE_SECONDS`
during game windows, so live data keeps moving while anyone is watching.
The sync job is idempotent and takes a Postgres advisory lock so overlapping
runs are harmless.

## 3. Game rules (as implemented)

### Rounds
Round 1 Wild Card, 2 Divisional, 3 Conference Championships, 4 Super Bowl.
Round names and dates come from the `rounds` table, never from code.
The **current round** is the first round that is not complete. A round is
complete when it has games and all of them are final. Only the current round
is editable; earlier rounds are read-only snapshots; later rounds show
schedule/status only.

### Roster
Slots: `QB, RB1, RB2, WR1, WR2, TE, K, DEF`. No bench, flex, cap, draft,
waivers or trades. Any number of entries may start the same player, and an
entry may start any number of players from one NFL team. A player can occupy
only one slot in an entry. RB1/RB2 and WR1/WR2 are interchangeable.

### Multiplier (the core rule)
For entry *E*, player *P*, round *r*:

```
streak(E, P, r) = 0                              if P not in E's lineup for r
                = streak(E, P, r−1) + 1          otherwise   (streak(E,P,0)=0)
multiplier      = min(streak, maxMultiplier=4)
awarded         = base_points(P, r) × multiplier
```

* "In E's lineup for r" means in the **final snapshot** of round r (what
  was in the lineup when the round's last slot locked). Edits made and
  undone before lock leave no trace — the multiplier is computed from
  snapshots, not from an edit history.
* Slot is irrelevant: moving P from RB1 to RB2 keeps the streak.
* A bye round counts toward the streak (P is in the lineup; base = 0).
* A replacement starts at 1x. A player removed for a round and later re-added
  starts again at 1x.
* Negative base points are multiplied too (−2 × 3 = −6).
* The multiplier applies only to that round's points; earlier rounds are
  never re-multiplied.
* Multipliers are computed on the server (`computeStreaks`) when lineups are
  written or carried over, stored on `lineup_selections`, and can be fully
  recomputed from snapshots.

### Carryover
When a new round becomes current, every entry's previous-round lineup is
copied forward (idempotent, recorded in `entry_rounds`). Players whose team
has been eliminated are **not** copied; their slot is empty and the UI shows
the eliminated player as an inactive card with a "Replace" prompt. Nothing is
auto-picked. An unfilled slot scores 0.

### Locking
* Each player locks at their team's kickoff for that round (stored in UTC).
* A game that is in progress or final is locked regardless of clock (handles
  early/late starts). A `postponed` game with no new kickoff is unlocked; when
  the provider supplies the new kickoff, the lock moves with it.
* Round-1 bye teams lock at `rounds.bye_lock_at` if set, otherwise at the
  first Wild Card kickoff.
* A locked slot cannot be cleared or replaced; a locked player cannot be
  added. Other slots stay editable.
* Enforcement: service layer checks + a DB trigger that rejects UPDATE/DELETE
  of selections whose `locked_at` is set (admin corrections bypass it via a
  logged, transaction-scoped flag).

### Eligibility
A player can be added in round r when: their team is in this season's playoff
field, has not lost a final game, has a game in round r (or is a round-1 bye
team), the player is not locked, and is not already in the lineup.
Injury status is informational — OUT players can still be picked (the
original game allowed it; it is the user's risk) but are flagged.

### Visibility of other entries
Another user's selections for the current round are hidden slot-by-slot until
that slot is locked. Completed rounds are fully visible.

## 4. Scoring (full PPR default)

All values live in a `scoring_configs.config` JSON document
(`src/lib/scoring/config.ts` → `DEFAULT_PPR`). Points are computed in
floating point and rounded to 2 decimals per player-game; yardage is
fractional (no whole-point bucketing).

Offense (any offensive player, regardless of fantasy position):
pass yd 0.04 · pass TD 4 · INT −2 · rush yd 0.1 · rush TD 6 · rec 1 (PPR) ·
rec yd 0.1 · rec TD 6 · 2-pt conversion (pass, rush or reception) 2 ·
fumble lost −2 · kick/punt return TD 6.

Kicker: PAT 1 · FG 0–49 yd 3 · FG 50+ yd 5 · missed FG 0 · missed PAT 0.

DEF/ST: sack 1 · INT 2 · fumble recovery 2 · defensive TD 6 · special-teams
TD 6 · safety 2 · blocked kick 2 · points allowed tiers
0→10, 1–6→7, 7–13→4, 14–20→1, 21–27→0, 28–34→−1, 35+→−4.

PPR example: 8 rec, 100 yd, 1 TD → 8 + 10 + 6 = **24** base → 48 / 72 / 96 at
2x / 3x / 4x. Receptions are part of the base before the multiplier.

### Derivation of DEF statistics (ESPN provider)
* Sacks = sacks taken by the opponent's offense (opponent team box score).
* Interceptions = interceptions thrown by the opponent.
* Fumble recoveries = fumbles lost by the opponent.
* Defensive / special-teams TDs = this team's scoring plays of type
  interception/fumble return (defense) or kickoff/punt/blocked-kick return
  (special teams).
* Safeties = this team's scoring plays of type Safety.
* Blocked kicks = opponent punt/FG/PAT plays containing "BLOCKED".
* **Points allowed** = opponent's points minus points the opponent scored on
  its own defensive/special-teams return touchdowns (including the try after).
  This isolates what the defense actually allowed and keeps a pick-six thrown
  by *our* offense from counting against *our* DEF. Configurable via
  `dst.paExcludesNonDefensiveScores`.

Two-point conversions are read from scoring-play text
(`"(X Pass to Y for Two-Point Conversion)"`, `"(X Run for Two-Point
Conversion)"`) and matched to box-score names on that team; failed attempts are
ignored. Field-goal distances come from scoring plays; if the play log is
incomplete, the remaining made FGs are counted in the 0–49 bucket and the sync
log records a warning so an admin can correct it.

### Corrections & duplicates
Raw stats are upserted on `(game_id, player_id)` — a refresh replaces the row,
never adds to it. Final games keep being re-synced for
`STAT_CORRECTION_DAYS` (default 4) to pick up official corrections.
Rows edited by an admin are flagged `manual_override` and are not
overwritten by the provider. After any stat change, `player_round_scores`
is recomputed for the affected players.

### Ranking
Primary metric: cumulative awarded points. Ties share a rank (1, 1, 3).
"Change" compares the rank after the previous completed round with now.
Standings are labelled **Live** (a game in progress), **Provisional** (round
over, inside the stat-correction window) or **Final**.
Leagues with a non-default scoring config get standings computed with that
config; the global leaderboard always uses the season's default config.

## 5. Assumptions (flagged for verification)

1. Kick/punt return TDs score 6 for the individual returner (common on the
   original platform's offensive scoring); the DEF/ST unit also gets its 6.
2. Both passer and receiver earn 2 for a successful two-point pass.
3. Points allowed excludes opponent defensive/ST return scores (see above).
4. OUT/IR players remain selectable (flagged), matching the original game.
5. Bye players lock at the first Wild Card kickoff (configurable per season).
6. Ownership % = share of entries with at least one selection in the round
   that start the player in that round.
7. One entry per user per season; an entry can join many leagues.
8. League scoring config can be changed by the commissioner only before the
   first Wild Card kickoff; afterwards only an admin can change it (logged).
9. A real season created for a past year (e.g. 2025) imports that year's
   completed playoff games and box scores. Because the real clock is past
   every kickoff, all rounds are locked, so such a season is browse-only (there
   is no "replay" clock for real data; use the demo season for simulation).
   Players are matched against current ESPN rosters; box-score players who are
   no longer rostered are added with a position inferred from their stats.
   This path is exercised by the parser tests on real 2025 fixtures, not by a
   live end-to-end import.
10. Regular-season PPR/G is shown for individual players only; team DEF
    units show 0 because regular-season defensive scoring is not imported.

## 6. Development checklist

- [x] Screenshots reviewed; layout mapped (§1)
- [x] Architecture + provider evaluation (§2)
- [x] Schema with FKs, indexes, migrations (`db/migrations`)
- [x] Scoring + multiplier engine, pure and unit-tested
- [x] Locking / eligibility / carryover / reseeding, unit-tested
- [x] Auth (signup, login, logout, reset, profile)
- [x] Demo season generator + simulated clock + DemoProvider
- [x] Lineup dashboard + player panel + player detail
- [x] Leagues, invites, global + league leaderboards, entry history
- [x] Bracket + game center
- [x] ESPN provider (teams/seeds, schedule, rosters/injuries, box scores,
      regular-season PPR stats) + CSV manual provider
- [x] Sync job (cron + on-view), sync log, admin panel, audit log
- [x] README (install, DB, env, tests, provider, deploy, new season)
- [ ] Google sign-in (optional; not implemented)
- [ ] Real 2026–27 field import — run when seeds are set (early Jan 2027)
