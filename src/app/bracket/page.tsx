import { after } from "next/server";
import { TeamBadge } from "@/components/bits";
import { GameTile, TbdTile } from "@/components/game-tile";
import { NoSeason } from "@/components/no-season";
import { SyncStatus } from "@/components/sync-status";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { isByeTeam } from "@/lib/game/state";
import { selectedSeason } from "@/lib/request";
import { myTeamIds } from "@/lib/services/myTeams";
import { gameViews, teamView } from "@/lib/services/players";
import { loadSeasonContext } from "@/lib/services/season";
import { maybeRefresh } from "@/lib/sync/refresh";

export const metadata = { title: "Playoff Bracket" };
export const dynamic = "force-dynamic";

export default async function BracketPage() {
  const season = await selectedSeason();
  if (!season) return <NoSeason />;
  const db = getDb();
  after(() => maybeRefresh(db, season.id).catch(() => {}));
  const ctx = await loadSeasonContext(db, season.id);
  const user = await currentUser();
  const mine = await myTeamIds(db, user?.id, season.id, ctx.roundByNumber.get(Math.min(ctx.currentRound, 4))?.id);
  const games = gameViews(ctx);
  const conf = (c: "AFC" | "NFC", r: number) => games.filter((g) => g.roundNumber === r && g.home.conference === c);
  const expected: Record<number, number> = { 1: 3, 2: 2, 3: 1 };

  const Column = ({ c, r, title }: { c: "AFC" | "NFC"; r: number; title: string }) => {
    const gs = conf(c, r);
    const byes = r === 1 ? ctx.teams.filter((t) => t.conference === c && isByeTeam({ id: t.id, seed: t.seed, conference: t.conference }, 1, ctx.gamesLite)) : [];
    return (
      <div className="space-y-2">
        <div className="label">{title}</div>
        {byes.map((t) => (
          <div key={t.id} className={`flex items-center gap-2 rounded-[3px] border border-warn/40 bg-warn/5 px-2 py-2 ${mine.has(t.id) ? "ring-1 ring-accent" : ""}`}>
            <span className="w-4 text-right font-display text-xs font-bold text-muted">{t.seed}</span>
            <TeamBadge team={teamView(t)} size={20} />
            <span className="flex-1 font-display text-[15px] font-bold uppercase">{t.abbr}</span>
            <span className="chip bg-warn text-black">Bye</span>
          </div>
        ))}
        {gs.map((g) => <GameTile key={g.id} g={g} myTeams={mine} compact />)}
        {Array.from({ length: Math.max(0, expected[r] - gs.length) }, (_, i) => <TbdTile key={i} label="Matchup set after previous round" />)}
      </div>
    );
  };
  const sb = games.filter((g) => g.roundNumber === 4);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold">Playoff bracket</h1>
          <p className="text-sm text-muted">Reseeded each round: the highest remaining seed hosts the lowest remaining seed. <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-accent" /> = team in your current lineup</span></p>
        </div>
      </div>
      {ctx.teams.length === 0 ? <p className="panel p-6 text-center text-muted">The playoff field has not been set yet.</p> : (
        <div className="grid gap-5 xl:grid-cols-[1fr_220px_1fr]">
          {(["AFC", "NFC"] as const).map((c, idx) => (
            <section key={c} className={`panel p-3 ${idx === 1 ? "xl:order-3" : ""}`}>
              <h2 className="mb-3 text-xl font-extrabold">{c}</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <Column c={c} r={1} title="Wild Card" />
                <Column c={c} r={2} title="Divisional" />
                <Column c={c} r={3} title="Championship" />
              </div>
            </section>
          ))}
          <section className="panel flex flex-col justify-center p-3 xl:order-2">
            <h2 className="mb-2 text-center text-xl font-extrabold text-accent">Super Bowl</h2>
            {sb.length ? sb.map((g) => <GameTile key={g.id} g={g} myTeams={mine} compact />) : <TbdTile label="AFC champion vs NFC champion" />}
          </section>
        </div>
      )}
      <SyncStatus seasonId={season.id} isDemo={season.is_demo} />
    </div>
  );
}
