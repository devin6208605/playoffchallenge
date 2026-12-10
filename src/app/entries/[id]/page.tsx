import { notFound } from "next/navigation";
import { fmtPts, MultiplierBadge, TeamBadge } from "@/components/bits";
import { RoundRail } from "@/components/round-rail";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { ensureRoundState } from "@/lib/services/lineup";
import { lineupView, playerPool } from "@/lib/services/players";
import { entryRoundScores } from "@/lib/services/scores";
import { loadSeasonContext } from "@/lib/services/season";
import { LockIcon } from "@/components/bits";
import { POSITION_LABEL } from "@/components/lineup/player-card";

export const dynamic = "force-dynamic";

export default async function EntryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ round?: string; config?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^\d+$/.test(id)) notFound();
  const db = getDb();
  const entry = await db.one<{ id: number; name: string; season_id: number; user_id: string; display_name: string }>(
    `SELECT e.id, e.name, e.season_id, e.user_id, u.display_name FROM entries e JOIN users u ON u.id = e.user_id WHERE e.id = $1`,
    [Number(id)],
  );
  if (!entry) notFound();
  const viewer = await currentUser();
  let ctx = await loadSeasonContext(db, entry.season_id);
  await ensureRoundState(db, ctx);
  ctx = await loadSeasonContext(db, entry.season_id);
  const configId = /^\d+$/.test(sp.config ?? "") ? Number(sp.config) : ctx.season.scoring_config_id;
  const round = Number(sp.round) >= 1 && Number(sp.round) <= 4 ? Number(sp.round) : Math.min(ctx.currentRound, 4);
  const pool = await playerPool(db, ctx, round, configId);
  const own = viewer?.id === entry.user_id;
  const view = await lineupView(db, ctx, entry.id, round, configId, pool, own);
  const scores = await entryRoundScores(db, entry.season_id, configId, [entry.id]);
  const byRound = Object.fromEntries([1, 2, 3, 4].map((n) => [n, scores.find((s) => s.round_number === n)?.points ?? 0]));
  const total = Object.values(byRound).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="label">Entry</div>
          <h1 className="text-3xl font-extrabold">{entry.name}</h1>
          <p className="text-sm text-muted">{entry.display_name} · {ctx.season.name}</p>
        </div>
        <div className="text-right"><div className="label">Total</div><div className="font-display text-3xl font-extrabold text-accent">{fmtPts(total)}</div></div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[180px_1fr]">
        <RoundRail ctx={ctx} selected={round} hrefFor={(n) => `/entries/${entry.id}?round=${n}${sp.config ? `&config=${sp.config}` : ""}`} points={byRound} />
        <div className="panel overflow-x-auto">
          <table className="table-pc min-w-[680px]">
            <thead><tr><th>Pos</th><th>Player</th><th>Game</th><th className="text-right">Base</th><th className="text-center">Mult</th><th className="text-right">Awarded</th></tr></thead>
            <tbody>
              {view.slots.map((s) => (
                <tr key={s.slot}>
                  <td className="font-display font-bold">{POSITION_LABEL[s.slot]}</td>
                  <td>
                    {s.hidden ? <span className="inline-flex items-center gap-1.5 text-muted"><LockIcon /> Hidden until locked</span>
                      : s.player ? <span className="flex items-center gap-2"><TeamBadge team={s.player.team} size={20} /> {s.player.name} <span className="text-xs text-muted">{s.player.team.abbr}</span></span>
                      : <span className="text-dim">— empty —</span>}
                  </td>
                  <td className="text-xs text-muted">
                    {s.player?.availability === "bye" ? "Bye" : s.player?.game ? `${s.player.game.isHome ? "vs" : "@"} ${s.player.game.opponent.abbr}${s.player.game.status === "final" ? ` · ${s.player.game.teamScore}-${s.player.game.oppScore}` : ""}` : ""}
                  </td>
                  <td className="text-right">{fmtPts(s.base)}</td>
                  <td className="text-center">{s.multiplier != null && <MultiplierBadge m={s.multiplier} size="sm" />}</td>
                  <td className="text-right font-bold">{fmtPts(s.adjusted)}</td>
                </tr>
              ))}
              <tr><td colSpan={5} className="text-right font-display font-bold uppercase">Round total</td><td className="text-right font-display text-lg font-extrabold text-accent">{fmtPts(view.roundPoints)}</td></tr>
            </tbody>
          </table>
          {!own && round === ctx.currentRound && <p className="border-t border-line px-3 py-2 text-xs text-dim">For fairness, another entry&apos;s picks for the current round are revealed spot by spot as each player&apos;s game locks.</p>}
        </div>
      </div>
    </div>
  );
}
