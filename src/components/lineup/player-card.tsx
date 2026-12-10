"use client";
import { fmtPts, InjuryChip, LockIcon, MultiplierBadge, Silhouette, TeamBadge } from "@/components/bits";
import { LocalTime } from "@/components/time";
import type { PlayerView, SlotView } from "@/lib/services/players";

export const POSITION_LABEL: Record<string, string> = { QB: "QB", RB1: "RB", RB2: "RB", WR1: "WR", WR2: "WR", TE: "TE", K: "K", DEF: "DEF" };

function Headshot({ p, dim }: { p: PlayerView; dim?: boolean }) {
  return (
    <div
      className={`relative mx-auto h-[92px] w-full overflow-hidden ${dim ? "grayscale" : ""}`}
      style={{ background: `radial-gradient(70% 90% at 50% 100%, #${p.team.color}cc, #${p.team.color}22 70%, transparent)` }}
    >
      {p.position === "DEF" ? (
        <div className="flex h-full items-center justify-center"><TeamBadge team={p.team} size={64} /></div>
      ) : p.headshotUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.headshotUrl} alt="" className="absolute bottom-0 left-1/2 h-[92px] -translate-x-1/2 object-contain" loading="lazy" />
      ) : (
        <Silhouette className="absolute bottom-0 left-1/2 h-[84px] -translate-x-1/2 opacity-90" />
      )}
      {p.position !== "DEF" && (
        <div className="absolute bottom-1 right-1"><TeamBadge team={p.team} size={26} /></div>
      )}
    </div>
  );
}

export function GameLine({ p }: { p: PlayerView }) {
  if (p.availability === "eliminated") return <span className="chip bg-bad/90 text-white">Eliminated</span>;
  if (p.availability === "bye") return <span className="chip bg-warn text-black">Bye</span>;
  if (!p.game) return <span className="text-dim">No game yet</span>;
  const g = p.game;
  const opp = `${g.neutral ? "vs" : g.isHome ? "vs" : "@"} ${g.opponent.abbr}`;
  if (g.status === "in_progress") {
    return (
      <span className="inline-flex items-center gap-1 text-ok">
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-ok" />
        <span className="font-semibold">{g.statusDetail ?? "Live"}</span>
        <span className="tabular text-ink">{g.teamScore}-{g.oppScore}</span> <span className="text-muted">{opp}</span>
      </span>
    );
  }
  if (g.status === "final") {
    const won = (g.teamScore ?? 0) > (g.oppScore ?? 0);
    return (
      <span className="text-muted">
        <span className={`font-semibold ${won ? "text-ok" : "text-bad"}`}>{won ? "W" : "L"}</span> <span className="tabular">{g.teamScore}-{g.oppScore}</span> {opp}
      </span>
    );
  }
  if (g.status === "postponed") return <span className="text-warn">Postponed {opp}</span>;
  return <span className="text-muted"><LocalTime iso={g.kickoffAt} /> {opp}</span>;
}

interface CardProps {
  view: SlotView;
  editable: boolean;
  onAdd: () => void;
  onReplace: () => void;
  onRemove: () => void;
  onDetails: (p: PlayerView) => void;
}

export function PlayerCard({ view, editable, onAdd, onReplace, onRemove, onDetails }: CardProps) {
  const pos = POSITION_LABEL[view.slot];
  const shell = "relative flex h-[284px] flex-col overflow-hidden rounded-[var(--radius-card)] border bg-card shadow-[0_1px_0_rgba(255,255,255,.04)_inset]";

  if (view.hidden) {
    return (
      <div className={`${shell} border-line items-center justify-center gap-2 text-center`}>
        <span className="absolute left-2 top-1.5 font-display text-sm font-extrabold">{pos}</span>
        <LockIcon className="h-6 w-6 text-dim" />
        <p className="px-3 text-xs text-muted">Hidden until this spot locks</p>
      </div>
    );
  }

  const p = view.player;
  if (!p) {
    const prev = view.eliminatedPrevious;
    return (
      <div className={`${shell} border-dashed border-line bg-card/60`}>
        <span className="absolute left-2 top-1.5 z-10 font-display text-sm font-extrabold">{pos}</span>
        {prev ? (
          <>
            <div className="opacity-40"><Headshot p={prev} dim /></div>
            <div className="px-2 pt-1 text-center opacity-60">
              <div className="truncate text-[11px] text-muted">{prev.firstName}</div>
              <div className="truncate font-display text-[17px] font-bold uppercase leading-tight line-through">{prev.lastName ?? prev.name}</div>
            </div>
            <div className="mx-2 mt-1 rounded-[2px] bg-bad/15 px-1.5 py-1 text-center text-[11px] font-semibold text-bad">Team eliminated — pick a replacement</div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center pt-4">
            <Silhouette className="h-24 w-24 opacity-80" />
          </div>
        )}
        <div className="mt-auto p-2">
          {editable ? (
            <button onClick={onAdd} className="btn-primary w-full" aria-label={`Add ${pos}`}>+ Add player</button>
          ) : (
            <p className="text-center font-display text-xs uppercase tracking-wider text-dim">— empty —</p>
          )}
        </div>
      </div>
    );
  }

  const live = p.game?.status === "in_progress";
  const final = p.game?.status === "final";
  const eliminated = p.availability === "eliminated";
  const border = live ? "border-ok/70" : view.locked ? "border-line" : "border-accent/70";
  const started = view.base != null;

  return (
    <div className={`${shell} ${border} ${eliminated && !started ? "opacity-60" : ""}`}>
      <div className="absolute left-2 right-2 top-1.5 z-10 flex items-center justify-between">
        <span className="font-display text-sm font-extrabold drop-shadow">{pos}</span>
        <span className="flex items-center gap-1">
          {view.locked && <span className="text-muted" title="Locked"><LockIcon /></span>}
          {view.multiplier != null && <MultiplierBadge m={view.multiplier} />}
        </span>
      </div>
      <button className="block text-left" onClick={() => onDetails(p)} aria-label={`Stats for ${p.name}`}>
        <Headshot p={p} />
      </button>
      <div className="px-2 pt-1">
        <div className="flex items-center gap-1">
          <span className="truncate text-[11px] text-muted">{p.position === "DEF" ? p.team.location : p.firstName}</span>
          <span className="ml-auto shrink-0"><InjuryChip status={p.injury} /></span>
        </div>
        <div className="truncate font-display text-[18px] font-bold uppercase leading-tight">{p.position === "DEF" ? p.team.name : p.lastName ?? p.name}</div>
        <div className="truncate text-[11px] leading-[18px]">
          <span className="font-semibold text-ink/90">{p.team.abbr}</span>
          {p.game && p.game.status === "scheduled" && <span className="text-muted"> {p.game.neutral || p.game.isHome ? "vs" : "@"} {p.game.opponent.abbr}</span>}
        </div>
        <div className="truncate text-[11px] leading-[18px]">
          {p.game && p.game.status === "scheduled" ? <span className="text-muted"><LocalTime iso={p.game.kickoffAt} /></span> : <GameLine p={p} />}
        </div>
      </div>
      <div className="mt-auto border-t border-line/70 bg-black/15 px-2 pb-1.5 pt-1">
        {started ? (
          <div className="flex items-end justify-between">
            <div>
              <div className="font-display text-[30px] font-extrabold leading-none tabular">{fmtPts(view.adjusted)}</div>
              <div className="text-[10px] uppercase tracking-wider text-muted">
                {fmtPts(view.base)} × {view.multiplier} {final ? "· final" : live ? "· live" : ""}
              </div>
            </div>
            <span className="font-display text-[11px] font-bold uppercase text-muted">Pts</span>
          </div>
        ) : (
          <div className="flex items-end justify-between">
            <div className="font-display text-[30px] font-extrabold leading-none tabular">{p.startPct}<span className="text-base">%</span></div>
            <span className="pb-0.5 text-right font-display text-[11px] font-bold uppercase leading-3 text-muted">Start<br />%</span>
          </div>
        )}
        <div className="mt-1 flex gap-1">
          <button onClick={() => onDetails(p)} className="flex-1 rounded-[2px] border border-line py-0.5 font-display text-[11px] font-bold uppercase tracking-wider text-muted hover:border-accent hover:text-accent">Stats</button>
          {editable && !view.locked && (
            <>
              <button onClick={onReplace} className="flex-1 rounded-[2px] border border-line py-0.5 font-display text-[11px] font-bold uppercase tracking-wider text-muted hover:border-accent hover:text-accent">Replace</button>
              <button onClick={onRemove} className="rounded-[2px] border border-line px-1.5 py-0.5 font-display text-[11px] font-bold text-muted hover:border-bad hover:text-bad" aria-label={`Remove ${p.name}`}>✕</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
