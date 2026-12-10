import Link from "next/link";
import { after } from "next/server";
import { MultiplierBadge, StatusPill, fmtPts } from "@/components/bits";
import { CreateEntry } from "@/components/create-entry";
import { LineupBoard, BYE_MESSAGE } from "@/components/lineup/lineup-board";
import { RoundRail } from "@/components/round-rail";
import { SyncStatus } from "@/components/sync-status";
import { Countdown, LocalTime } from "@/components/time";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { computeStandings } from "@/lib/services/leaderboard";
import { ensureRoundState, getEntryForUser } from "@/lib/services/lineup";
import { lineupView, playerPool } from "@/lib/services/players";
import { getScoringConfig } from "@/lib/services/scoringConfigs";
import { loadSeasonContext } from "@/lib/services/season";
import { maybeRefresh } from "@/lib/sync/refresh";
import { NoSeason } from "@/components/no-season";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata = { title: "My Lineup" };
export const dynamic = "force-dynamic";

export default async function LineupPage({ searchParams }: { searchParams: Promise<{ round?: string; season?: string }> }) {
  const sp = await searchParams;
  const user = await requireUser("/lineup");
  const season = await selectedSeason(sp.season);
  if (!season) return <NoSeason />;
  const db = getDb();
  after(() => maybeRefresh(db, season.id).catch((e) => console.error("view sync failed", e)));

  let ctx = await loadSeasonContext(db, season.id);
  await ensureRoundState(db, ctx);
  ctx = await loadSeasonContext(db, season.id);

  const entry = await getEntryForUser(db, user.id, season.id);
  if (!entry) {
    return <CreateEntry seasonId={season.id} seasonName={season.name} defaultName={`${user.display_name}'s Picks`} />;
  }

  const current = Math.min(ctx.currentRound, 4);
  const requested = Number(sp.round);
  const roundNumber = requested >= 1 && requested <= 4 ? requested : current;
  const configId = season.scoring_config_id;
  const cfg = (await getScoringConfig(db, configId)).config;
  const pool = await playerPool(db, ctx, roundNumber, configId);
  const lineup = await lineupView(db, ctx, entry.id, roundNumber, configId, pool, true);
  const standings = await computeStandings(db, ctx, configId);
  const me = standings.rows.find((r) => r.entryId === entry.id);

  const prevRound = ctx.roundByNumber.get(roundNumber - 1);
  const prevSel = prevRound
    ? await db.query<{ player_id: number; consecutive_rounds: number }>(
        `SELECT player_id, consecutive_rounds FROM lineup_selections WHERE entry_id = $1 AND round_id = $2`,
        [entry.id, prevRound.id],
      )
    : [];
  const prevStreaks = Object.fromEntries(prevSel.map((s) => [s.player_id, s.consecutive_rounds]));

  const round = ctx.roundByNumber.get(roundNumber)!;
  const future = roundNumber > ctx.currentRound;
  const past = roundNumber < ctx.currentRound;
  const roundGames = ctx.games.filter((g) => g.round_id === round.id);

  // Next lineup deadline: earliest unlocked lock time among this round's games / bye lock
  const upcomingLocks = pool.filter((p) => !p.locked && p.lockAt).map((p) => p.lockAt!).sort();
  const nextLock = !past && !future ? upcomingLocks[0] ?? null : null;
  const byeLock = pool.find((p) => p.availability === "bye")?.lockAt ?? null;
  const filled = lineup.slots.filter((s) => s.player).length;

  return (
    <div className="space-y-4">
      {standings.status === "live" && <AutoRefresh seconds={45} />}
      {/* Entry header: mirrors the original's entry / score / rank bar */}
      <section className="panel flex flex-wrap items-stretch divide-x divide-line overflow-hidden">
        <div className="min-w-[200px] flex-1 px-4 py-2.5">
          <div className="label">Your entry</div>
          <div className="flex items-center gap-2">
            <span className="truncate font-display text-xl font-extrabold uppercase">{entry.name}</span>
            <Link href="/profile" className="text-xs text-muted hover:text-accent" aria-label="Edit entry">Edit</Link>
          </div>
          <div className="text-xs text-muted">{season.name}</div>
        </div>
        <Stat label="Score" value={fmtPts(me?.total ?? 0)} accent />
        <Stat label="Rank" value={me ? `${me.rank}` : "–"} sub={`of ${standings.rows.length}`} />
        <Stat label={`Round ${standings.displayRound} score`} value={fmtPts(me?.rounds[standings.displayRound - 1] ?? 0)} />
        <Stat label="Round rank" value={me?.roundRank ? `${me.roundRank}` : "–"} />
        <div className="flex items-center px-4 py-2.5"><StatusPill status={standings.status} /></div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[180px_1fr]">
        <aside className="space-y-3">
          <RoundRail ctx={ctx} selected={roundNumber} hrefFor={(n) => `/lineup?round=${n}`} points={me ? { 1: me.rounds[0], 2: me.rounds[1], 3: me.rounds[2], 4: me.rounds[3] } : undefined} />
          <div className="panel hidden p-3 lg:block">
            <div className="label mb-2">Multipliers</div>
            <div className="space-y-1.5 text-xs text-muted">
              {[1, 2, 3, 4].map((m) => (
                <div key={m} className="flex items-center gap-2"><MultiplierBadge m={m} size="sm" /> {m === 1 ? "First round in lineup" : `${m} rounds in a row`}</div>
              ))}
            </div>
          </div>
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-extrabold leading-none">Round {round.number} · {round.name}</h1>
              <p className="mt-1 text-sm text-muted">
                {past && "Final lineup for this round (read-only)."}
                {future && "This round hasn't started. Lineups open when the previous round is complete and matchups are set."}
                {!past && !future && (roundGames.length === 0 ? "Matchups for this round are not set yet." : `${filled}/8 roster spots filled · round points ${fmtPts(lineup.roundPoints)}`)}
              </p>
            </div>
            {nextLock && (
              <div className="panel flex items-center gap-3 px-3 py-1.5">
                <div className="label">Next lock</div>
                <div className="text-right">
                  <Countdown to={nextLock} label="Time until next lineup lock" />
                  <div className="text-[11px] text-muted"><LocalTime iso={nextLock} format="datetime" /></div>
                </div>
              </div>
            )}
          </div>

          {future ? (
            <div className="panel p-6 text-center text-muted">
              <p className="font-display text-lg font-bold uppercase text-ink">Upcoming</p>
              <p className="mt-1 text-sm">{roundGames.length ? `${roundGames.length} game(s) scheduled.` : "Schedule to be determined by results."} Your lineup carries forward automatically; players on advancing teams keep building their multiplier.</p>
            </div>
          ) : (
            <LineupBoard
              seasonId={season.id}
              roundNumber={roundNumber}
              editable={lineup.editable}
              slots={lineup.slots}
              pool={lineup.editable ? pool : []}
              prevStreaks={prevStreaks}
              maxMultiplier={cfg.maxMultiplier}
              configId={configId}
            />
          )}

          {!past && !future && roundNumber === 1 && byeLock && (
            <p className="rounded-[3px] border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">
              <b>Yes — you can start a player on their bye week.</b> {BYE_MESSAGE} Bye-week players lock at <LocalTime iso={byeLock} format="datetime" />.
            </p>
          )}
          <SyncStatus seasonId={season.id} isDemo={season.is_demo} />
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: boolean }) {
  return (
    <div className="px-4 py-2.5 text-center">
      <div className="label">{label}</div>
      <div className={`font-display text-2xl font-extrabold leading-tight tabular ${accent ? "text-accent" : ""}`}>{value}</div>
      {sub && <div className="text-[10px] text-dim">{sub}</div>}
    </div>
  );
}
