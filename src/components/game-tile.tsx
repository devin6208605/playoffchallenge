import { TeamBadge } from "@/components/bits";
import { LocalTime } from "@/components/time";
import type { GameView, TeamView } from "@/lib/services/players";

function Row({ team, score, won, lost, mine, compact }: { team: TeamView; score: number | null; won: boolean; lost: boolean; mine: boolean; compact?: boolean }) {
  return (
    <div title={team.name} className={`flex items-center gap-2 px-2 py-1 ${lost ? "opacity-45" : ""} ${mine ? "bg-accent/10" : ""}`}>
      <span className="w-4 text-right font-display text-xs font-bold text-muted">{team.seed}</span>
      <TeamBadge team={team} size={20} />
      <span className={`flex-1 truncate font-display text-[15px] font-bold uppercase ${won ? "text-ink" : ""} ${lost ? "line-through decoration-bad/70" : ""}`}>{team.abbr}{!compact && <> <span className="hidden font-sans text-xs font-normal normal-case text-muted sm:inline">{team.name}</span></>}</span>
      {mine && <span className="h-1.5 w-1.5 rounded-full bg-accent" title="In your lineup" />}
      <span className={`w-6 text-right font-display text-base font-extrabold tabular ${won ? "text-ink" : "text-muted"}`}>{score ?? ""}</span>
    </div>
  );
}

export function GameTile({ g, myTeams, compact }: { g: GameView; myTeams: Set<number>; compact?: boolean }) {
  const final = g.status === "final";
  const homeWon = final && (g.homeScore ?? 0) > (g.awayScore ?? 0);
  const awayWon = final && (g.awayScore ?? 0) > (g.homeScore ?? 0);
  return (
    <div className="overflow-hidden rounded-[3px] border border-line bg-card">
      <Row team={g.away} score={g.awayScore} won={awayWon} lost={homeWon} mine={myTeams.has(g.away.id)} compact={compact} />
      <Row team={g.home} score={g.homeScore} won={homeWon} lost={awayWon} mine={myTeams.has(g.home.id)} compact={compact} />
      <div className="flex items-center justify-between border-t border-line/70 bg-black/20 px-2 py-0.5 text-[11px]">
        {g.status === "in_progress" ? (
          <span className="flex items-center gap-1 font-semibold text-ok"><span className="live-dot h-1.5 w-1.5 rounded-full bg-ok" /> {g.statusDetail ?? "Live"}{g.clock ? ` · ${g.clock}` : ""}</span>
        ) : final ? <span className="font-semibold text-muted">Final</span>
          : g.status === "postponed" ? <span className="text-warn">Postponed</span>
          : <span className="text-muted"><LocalTime iso={g.kickoffAt} format="short" /></span>}
        <span className="text-dim">{g.neutral ? "Neutral site" : `at ${g.home.abbr}`}</span>
      </div>
    </div>
  );
}

export function TbdTile({ label }: { label: string }) {
  return <div className="flex h-[78px] items-center justify-center rounded-[3px] border border-dashed border-line text-xs text-dim">{label}</div>;
}
