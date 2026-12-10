"use client";
import { useEffect, useState } from "react";
import { fmtPts, InjuryChip, MultiplierBadge, Silhouette, TeamBadge } from "@/components/bits";
import { Modal } from "@/components/modal";
import { LocalTime } from "@/components/time";
import type { PlayerDetail } from "@/lib/services/playerDetail";
import type { PlayerView } from "@/lib/services/players";

const OFF_COLS: [string, string][] = [
  ["pass_yds", "Pass Yds"], ["pass_td", "Pass TD"], ["pass_int", "INT"], ["rush_yds", "Rush Yds"], ["rush_td", "Rush TD"],
  ["rec", "Rec"], ["rec_yds", "Rec Yds"], ["rec_td", "Rec TD"], ["fumbles_lost", "Fum Lost"],
];
const K_COLS: [string, string][] = [["xp_made", "PAT"], ["fg_made_0_39", "FG 0-39"], ["fg_made_40_49", "FG 40-49"], ["fg_made_50_plus", "FG 50+"], ["fg_att", "FG Att"]];
const DEF_COLS: [string, string][] = [["sacks", "Sack"], ["interceptions", "INT"], ["fumble_recoveries", "FR"], ["def_td", "Def TD"], ["st_td", "ST TD"], ["safeties", "Saf"], ["blocked_kicks", "Blk"], ["points_allowed_total", "PA"]];
const REG_KEYS: [string, string][] = [
  ["passYds", "Pass Yds"], ["passTd", "Pass TD"], ["passInt", "INT"], ["rushYds", "Rush Yds"], ["rushTd", "Rush TD"],
  ["rec", "Rec"], ["recYds", "Rec Yds"], ["recTd", "Rec TD"], ["fgMade50plus", "FG 50+"], ["xpMade", "PAT"],
];

export function PlayerDetailModal({
  player, seasonId, configId, selection, onClose,
}: { player: PlayerView | null; seasonId: number; configId?: number; selection?: { multiplier: number | null; base: number | null; adjusted: number | null; roundNumber: number } | null; onClose: () => void }) {
  const [data, setData] = useState<PlayerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!player) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(null);
    setError(null);
    fetch(`/api/players/${player.id}?season=${seasonId}${configId ? `&config=${configId}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Could not load player"))))
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message));
    return () => { cancelled = true; };
  }, [player, seasonId, configId]);

  if (!player) return null;
  const cols = player.position === "DEF" ? DEF_COLS : player.position === "K" ? K_COLS : OFF_COLS;
  const roundGame = selection ? data?.games.find((g) => g.roundNumber === selection.roundNumber) : null;

  return (
    <Modal open={!!player} onClose={onClose} title={player.name} wide>
      <div className="grid gap-4 p-4 md:grid-cols-[220px_1fr]">
        <div className="space-y-3">
          <div className="relative h-36 overflow-hidden rounded-[3px] border border-line" style={{ background: `radial-gradient(80% 90% at 50% 100%, #${player.team.color}, #${player.team.color}22 75%)` }}>
            {player.position === "DEF" ? <div className="flex h-full items-center justify-center"><TeamBadge team={player.team} size={88} /></div>
              : player.headshotUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={player.headshotUrl} alt="" className="absolute bottom-0 left-1/2 h-36 -translate-x-1/2 object-contain" />
              ) : <Silhouette className="absolute bottom-0 left-1/2 h-32 -translate-x-1/2" />}
          </div>
          <div className="flex items-center gap-2">
            <TeamBadge team={player.team} size={30} />
            <div>
              <div className="font-display text-lg font-bold uppercase leading-tight">{player.team.location} {player.team.name}</div>
              <div className="text-xs text-muted">{player.position}{data?.jersey ? ` · #${data.jersey}` : ""} · Seed {player.team.seed ?? "–"} {player.team.conference}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="label">Status</span>
            {player.injury ? <><InjuryChip status={player.injury} /> <span>{player.injury}</span></> : <span className="text-ok">Active</span>}
          </div>
          {player.availability === "bye" && (
            <p className="rounded-[3px] border border-warn/40 bg-warn/10 p-2 text-xs text-warn">
              Players on a bye week will earn zero fantasy points this round but will retain their eligibility for bonus multipliers in future rounds.
            </p>
          )}
          {player.game && (
            <div className="text-sm">
              <span className="label">Matchup</span>
              <div>{player.game.isHome || player.game.neutral ? "vs" : "@"} {player.game.opponent.location} {player.game.opponent.name}</div>
              <div className="text-muted"><LocalTime iso={player.game.kickoffAt} format="datetime" /></div>
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-4">
          {selection && selection.multiplier != null && (
            <div className="panel grid grid-cols-3 divide-x divide-line text-center">
              <div className="p-3"><div className="label">Base pts</div><div className="font-display text-3xl font-extrabold tabular">{fmtPts(selection.base)}</div></div>
              <div className="flex flex-col items-center justify-center gap-1 p-3"><div className="label">Multiplier</div><MultiplierBadge m={selection.multiplier} size="lg" /></div>
              <div className="p-3"><div className="label">Awarded</div><div className="font-display text-3xl font-extrabold text-accent tabular">{fmtPts(selection.adjusted)}</div></div>
            </div>
          )}
          {roundGame && roundGame.breakdown.length > 0 && (
            <section>
              <h3 className="label mb-1">This round — scoring breakdown</h3>
              <table className="table-pc">
                <tbody>
                  {roundGame.breakdown.map((b) => (
                    <tr key={b.label}><td>{b.label}</td><td className="text-right text-muted">{b.stat}</td><td className="text-right font-semibold">{fmtPts(b.points)}</td></tr>
                  ))}
                  <tr><td className="font-semibold">Base total</td><td /><td className="text-right font-bold">{fmtPts(roundGame.base)}</td></tr>
                  {selection?.multiplier != null && (
                    <tr><td className="font-semibold">× {selection.multiplier} multiplier</td><td /><td className="text-right font-bold text-accent">{fmtPts(selection.adjusted)}</td></tr>
                  )}
                </tbody>
              </table>
            </section>
          )}
          <section>
            <h3 className="label mb-1">Postseason — fantasy points by game (full PPR)</h3>
            {error && <p className="text-bad">{error}</p>}
            {!data && !error && <p className="text-muted">Loading…</p>}
            {data && data.games.length === 0 && <p className="text-sm text-muted">No postseason games yet.</p>}
            {data && data.games.length > 0 && (
              <div className="overflow-x-auto">
                <table className="table-pc min-w-[560px]">
                  <thead><tr><th>Round</th><th>Opp</th><th>Result</th>{cols.map(([, l]) => <th key={l} className="text-right">{l}</th>)}<th className="text-right">Base</th></tr></thead>
                  <tbody>
                    {data.games.map((g) => (
                      <tr key={g.gameId}>
                        <td>{g.roundName}</td>
                        <td>{g.isHome ? "vs" : "@"} {g.opponent.abbr}</td>
                        <td className="text-xs">{g.status === "final" || g.status === "in_progress" ? `${g.status === "final" ? ((g.teamScore ?? 0) > (g.oppScore ?? 0) ? "W " : "L ") : "LIVE "}${g.teamScore}-${g.oppScore}` : <LocalTime iso={g.kickoffAt} format="short" />}</td>
                        {cols.map(([k]) => <td key={k} className="text-right">{g.stats ? g.stats[k] : "–"}</td>)}
                        <td className="text-right font-semibold">{fmtPts(g.base)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {data && data.position !== "DEF" && (
            <section>
              <h3 className="label mb-1">Regular season (full PPR)</h3>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <span><b className="tabular">{data.regular.games}</b> <span className="text-muted">G</span></span>
                <span><b className="tabular">{fmtPts(data.regular.points, 1)}</b> <span className="text-muted">PPR pts</span></span>
                <span><b className="tabular">{data.regular.ppg.toFixed(1)}</b> <span className="text-muted">PPR/G</span></span>
                {REG_KEYS.filter(([k]) => (data.regular.stats[k] ?? 0) !== 0).map(([k, l]) => (
                  <span key={k}><b className="tabular">{data.regular.stats[k]}</b> <span className="text-muted">{l}</span></span>
                ))}
              </div>
              {data.regular.games === 0 && <p className="text-xs text-dim">Regular-season stats have not been imported for this season yet.</p>}
            </section>
          )}
        </div>
      </div>
    </Modal>
  );
}
