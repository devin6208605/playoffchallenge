import { after } from "next/server";
import { NoSeason } from "@/components/no-season";
import { StandingsTable } from "@/components/standings-table";
import { SyncStatus } from "@/components/sync-status";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { computeStandings } from "@/lib/services/leaderboard";
import { ensureRoundState } from "@/lib/services/lineup";
import { loadSeasonContext } from "@/lib/services/season";
import { maybeRefresh } from "@/lib/sync/refresh";

export const metadata = { title: "Leaderboard" };
export const dynamic = "force-dynamic";

export default async function LeaderboardPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const sp = await searchParams;
  const season = await selectedSeason(sp.season);
  if (!season) return <NoSeason />;
  const db = getDb();
  after(() => maybeRefresh(db, season.id).catch(() => {}));
  const user = await currentUser();
  let ctx = await loadSeasonContext(db, season.id);
  await ensureRoundState(db, ctx);
  ctx = await loadSeasonContext(db, season.id);
  const standings = await computeStandings(db, ctx, season.scoring_config_id);
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-3xl font-extrabold">Overall leaderboard</h1>
        <p className="text-sm text-muted">{season.name} · every entry · default full-PPR scoring. Ties share a rank. Click an entry to see its lineups.</p>
      </div>
      <StandingsTable standings={standings} highlightUserId={user?.id} seasonId={season.id} />
      <SyncStatus seasonId={season.id} isDemo={season.is_demo} />
    </div>
  );
}
