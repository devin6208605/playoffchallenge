"use client";
import { useMemo, useState } from "react";
import { fmtPts, InjuryChip, MultiplierBadge, Silhouette, TeamBadge } from "@/components/bits";
import type { PlayerView } from "@/lib/services/players";
import { GameLine } from "./player-card";

export type SortKey = "ppg" | "total" | "own" | "name" | "time";
const POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF"] as const;

export function isSelectable(p: PlayerView) {
  return (p.availability === "game" || p.availability === "bye") && !p.locked;
}

interface Props {
  players: PlayerView[];
  /** When set, the list is fixed to this position (adding to a slot). */
  position?: string;
  takenIds?: number[];
  prevStreaks?: Record<number, number>;
  maxMultiplier?: number;
  onPick?: (p: PlayerView) => void;
  onDetails: (p: PlayerView) => void;
  busyId?: number | null;
}

export function PlayerPicker({ players, position, takenIds = [], prevStreaks = {}, maxMultiplier = 4, onPick, onDetails, busyId }: Props) {
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<string>(position ?? "ALL");
  const [team, setTeam] = useState("ALL");
  const [avail, setAvail] = useState<"available" | "all" | "bye">("available");
  const [sort, setSort] = useState<SortKey>("ppg");

  const teams = useMemo(() => [...new Map(players.map((p) => [p.team.abbr, p.team])).values()].sort((a, b) => a.abbr.localeCompare(b.abbr)), [players]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const xs = players.filter((p) =>
      (pos === "ALL" || p.position === pos) &&
      (team === "ALL" || p.team.abbr === team) &&
      (avail === "all" || (avail === "bye" ? p.availability === "bye" : isSelectable(p))) &&
      (!needle || p.name.toLowerCase().includes(needle) || p.team.abbr.toLowerCase() === needle || p.team.name.toLowerCase().includes(needle)),
    );
    const kick = (p: PlayerView) => (p.availability === "bye" ? 0 : p.game?.kickoffAt ? new Date(p.game.kickoffAt).getTime() : Infinity);
    const cmp: Record<SortKey, (a: PlayerView, b: PlayerView) => number> = {
      ppg: (a, b) => b.regPpg - a.regPpg || b.regPoints - a.regPoints,
      total: (a, b) => b.regPoints - a.regPoints,
      own: (a, b) => b.startPct - a.startPct,
      name: (a, b) => (a.lastName ?? a.name).localeCompare(b.lastName ?? b.name),
      time: (a, b) => kick(a) - kick(b),
    };
    return xs.sort(cmp[sort]);
  }, [players, q, pos, team, avail, sort]);

  return (
    <div className="flex h-full flex-col">
      <div className="sticky top-0 z-10 space-y-2 border-b border-line bg-panel p-3">
        <div className="flex flex-wrap gap-2">
          <input className="input min-w-[180px] flex-1" placeholder="Search players or teams" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search players" autoFocus />
          <select className="input w-auto" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team">
            <option value="ALL">All teams</option>
            {teams.map((t) => <option key={t.abbr} value={t.abbr}>{t.abbr} — {t.location} {t.name}</option>)}
          </select>
          <select className="input w-auto" value={avail} onChange={(e) => setAvail(e.target.value as typeof avail)} aria-label="Availability">
            <option value="available">Available</option>
            <option value="bye">On bye</option>
            <option value="all">All players</option>
          </select>
          <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort by">
            <option value="ppg">Sort: PPR pts / game</option>
            <option value="total">Sort: PPR total</option>
            <option value="own">Sort: Start %</option>
            <option value="time">Sort: Game time</option>
            <option value="name">Sort: Name</option>
          </select>
        </div>
        {!position && (
          <div className="flex flex-wrap gap-1" role="tablist" aria-label="Position">
            {["ALL", ...POSITIONS].map((x) => (
              <button key={x} role="tab" aria-selected={pos === x} onClick={() => setPos(x)}
                className={`rounded-[2px] px-2.5 py-1 font-display text-xs font-bold uppercase tracking-wider ${pos === x ? "bg-accent text-black" : "bg-card text-muted hover:text-ink"}`}>{x}</button>
            ))}
          </div>
        )}
        <p className="text-[11px] text-dim">Regular-season totals use full PPR scoring (1 point per reception). Projections are not shown: no reliable free source.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="table-pc min-w-[720px]">
          <thead>
            <tr>
              <th>Player</th><th>Game</th><th className="text-right">PPR</th><th className="text-right">PPR/G</th><th className="text-right">Start %</th>
              {onPick && <th className="text-center">Mult</th>}
              {onPick && <th />}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const taken = takenIds.includes(p.id);
              const mult = Math.min((prevStreaks[p.id] ?? 0) + 1, maxMultiplier);
              return (
                <tr key={p.id} className={isSelectable(p) ? "" : "opacity-55"}>
                  <td>
                    <button className="flex items-center gap-2 text-left" onClick={() => onDetails(p)}>
                      <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-card" style={{ background: `#${p.team.color}55` }}>
                        {p.position === "DEF" ? <TeamBadge team={p.team} size={36} /> : p.headshotUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.headshotUrl} alt="" className="h-9 w-9 object-cover" loading="lazy" />
                        ) : <Silhouette className="h-9 w-9" />}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate font-semibold hover:text-accent">{p.name}</span>
                          <InjuryChip status={p.injury} />
                        </span>
                        <span className="flex items-center gap-1 text-xs text-muted"><TeamBadge team={p.team} size={14} /> {p.team.abbr} · {p.position}</span>
                      </span>
                    </button>
                  </td>
                  <td className="text-xs"><GameLine p={p} />{p.locked && p.availability !== "eliminated" && <span className="ml-1 text-dim">· locked</span>}</td>
                  <td className="text-right">{fmtPts(p.regPoints, 1)}</td>
                  <td className="text-right font-semibold">{p.regPpg.toFixed(1)}</td>
                  <td className="text-right">{p.startPct}%</td>
                  {onPick && <td className="text-center"><MultiplierBadge m={mult} size="sm" /></td>}
                  {onPick && (
                    <td className="text-right">
                      {taken ? <span className="label">In lineup</span> : (
                        <button className="btn-primary px-2 py-1 text-xs" disabled={!isSelectable(p) || busyId != null} onClick={() => onPick(p)}>
                          {busyId === p.id ? "Adding…" : "Add"}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
            {list.length === 0 && (
              <tr><td colSpan={7} className="py-8 text-center text-muted">No players match these filters.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
