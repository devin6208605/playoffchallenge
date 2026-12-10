import { after } from "next/server";
import { fmtPts, MultiplierBadge, TeamBadge } from "@/components/bits";
import { GameTile } from "@/components/game-tile";
import { NoSeason } from "@/components/no-season";
import { SyncStatus } from "@/components/sync-status";
import { AutoRefresh } from "@/components/auto-refresh";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { getEntryForUser } from "@/lib/services/lineup";
import { gameViews, lineupView, playerPool } from "@/lib/services/players";
import { loadSeasonContext } from "@/lib/services/season";
import { maybeRefresh } from "@/lib/sync/refresh";

export const metadata = { title: "Game Center" };
export const dynamic = "force-dynamic";

export default async function GamesPage({ searchParams }: { searchParams: Promise<{ round?: string }> }) {
  const sp = await searchParams;
  const season = await selectedSeason();
  if (!season) return <NoSeason />;
  const db = getDb();
  after(() => maybeRefresh(db, season.id).catch(() => {}));
  const ctx = await loadSeasonContext(db, season.id);
  const round = Number(sp.round) >= 1 && Number(sp.round) <= 4 ? Number(sp.round) : Math.min(ctx.currentRound, 4);
  const user = await currentUser();
  const entry = user ? await getEntryForUser(db, user.id, season.id) : null;
  const games = gameViews(ctx).filter((g) => g.roundNumber === round);
  const pool = await playerPool(db, ctx, round, season.scoring_config_id);
  const lineup = entry ? await lineupView(db, ctx, entry.id, round, season.scoring_config_id, pool, true) : null;
  const live = games.some((g) => g.status === "in_progress");

  return (
    <div className="space-y-4">
      {live && <AutoRefresh seconds={45} />}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold">Game center</h1>
          <p className="text-sm text-muted">Scores and how each game is moving your fantasy players. {live && "Live — refreshes automatically."}</p>
        </div>
        <nav className="flex gap-1">
          {ctx.rounds.map((r) => (
            <a key={r.id} href={`/games?round=${r.number}`} className={`rounded-[2px] px-2.5 py-1 font-display text-xs font-bold uppercase ${r.number === round ? "bg-accent text-black" : "bg-card text-muted hover:text-ink"}`}>{r.short_name}</a>
          ))}
        </nav>
      </div>
      {games.length === 0 && <p className="panel p-6 text-center text-muted">No games scheduled for this round yet.</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {games.map((g) => {
          const mine = lineup?.slots.filter((s) => s.player && (s.player.team.id === g.home.id || s.player.team.id === g.away.id)) ?? [];
          return (
            <div key={g.id} className="panel p-3">
              <GameTile g={g} myTeams={new Set(mine.map((s) => s.player!.team.id))} />
              {mine.length > 0 && (
                <div className="mt-2">
                  <div className="label mb-1">Your players in this game</div>
                  <table className="table-pc">
                    <tbody>
                      {mine.map((s) => (
                        <tr key={s.slot}>
                          <td className="w-10 font-display font-bold">{s.slot.replace(/\d/, "")}</td>
                          <td><span className="flex items-center gap-1.5"><TeamBadge team={s.player!.team} size={16} />{s.player!.name}</span></td>
                          <td className="text-right text-muted">{fmtPts(s.base)}</td>
                          <td className="w-10 text-center">{s.multiplier && <MultiplierBadge m={s.multiplier} size="sm" />}</td>
                          <td className="text-right font-bold">{fmtPts(s.adjusted)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <SyncStatus seasonId={season.id} isDemo={season.is_demo} />
    </div>
  );
}
