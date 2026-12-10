import { NoSeason } from "@/components/no-season";
import { PlayerBrowser } from "@/components/player-browser";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { playerPool } from "@/lib/services/players";
import { loadSeasonContext } from "@/lib/services/season";

export const metadata = { title: "Players" };
export const dynamic = "force-dynamic";

export default async function PlayersPage() {
  const season = await selectedSeason();
  if (!season) return <NoSeason />;
  const db = getDb();
  const ctx = await loadSeasonContext(db, season.id);
  const round = Math.min(ctx.currentRound, 4);
  const pool = await playerPool(db, ctx, round, season.scoring_config_id);
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-3xl font-extrabold">Player pool</h1>
        <p className="text-sm text-muted">Every eligible player for Round {round} · {ctx.roundByNumber.get(round)?.name}. Add players from <a href="/lineup" className="text-accent">My Lineup</a> by clicking an empty or replaceable spot.</p>
      </div>
      <div className="panel overflow-hidden"><PlayerBrowser players={pool} seasonId={season.id} /></div>
    </div>
  );
}
