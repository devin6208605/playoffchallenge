import Link from "next/link";
import { fmtPts, StatusPill } from "@/components/bits";
import type { Standings } from "@/lib/services/leaderboard";

const ROUND_COLS = ["Wild Card", "Divisional", "Conf.", "Super Bowl"];

export function StandingsTable({ standings, highlightUserId, seasonId }: { standings: Standings; highlightUserId?: string; seasonId: number }) {
  const r = standings.displayRound;
  return (
    <div className="panel overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-3 py-2">
        <span className="label">Standings · ranked by cumulative awarded points</span>
        <StatusPill status={standings.status} />
      </div>
      <div className="overflow-x-auto">
        <table className="table-pc min-w-[860px]">
          <thead>
            <tr>
              <th className="w-12">Rank</th><th className="w-10" title="Change since the previous completed round">+/-</th><th>Entry</th>
              {ROUND_COLS.map((c, i) => <th key={c} className={`text-right ${i + 1 === r ? "text-accent" : ""}`}>{c}</th>)}
              <th className="text-right">Total</th><th className="text-right" title="Players in lineup whose teams are still alive">Active</th><th className="text-right">Rd {r} rank</th>
            </tr>
          </thead>
          <tbody>
            {standings.rows.map((row) => (
              <tr key={row.entryId} className={row.userId === highlightUserId ? "bg-accent/10" : ""}>
                <td className="font-display text-lg font-extrabold">{row.rank}</td>
                <td className="text-xs">
                  {row.change == null || row.change === 0 ? <span className="text-dim">–</span>
                    : row.change > 0 ? <span className="text-ok">▲{row.change}</span> : <span className="text-bad">▼{-row.change}</span>}
                </td>
                <td>
                  <Link href={`/entries/${row.entryId}?season=${seasonId}`} className="font-semibold hover:text-accent">{row.entryName}</Link>
                  <div className="text-xs text-muted">{row.displayName}</div>
                </td>
                {row.rounds.map((p, i) => <td key={i} className={`text-right ${i + 1 === r ? "font-semibold" : "text-muted"}`}>{fmtPts(p)}</td>)}
                <td className="text-right font-display text-lg font-extrabold text-accent">{fmtPts(row.total)}</td>
                <td className="text-right">{row.activePlayers}/8</td>
                <td className="text-right">{row.roundRank}</td>
              </tr>
            ))}
            {standings.rows.length === 0 && <tr><td colSpan={10} className="py-8 text-center text-muted">No entries yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
