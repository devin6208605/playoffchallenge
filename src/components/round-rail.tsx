import Link from "next/link";
import type { SeasonContext } from "@/lib/services/season";

function dateRange(a: string | null, b: string | null) {
  if (!a) return "Dates TBD";
  const f = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return b && b !== a ? `${f(a)} – ${f(b)}` : f(a);
}

/** Four round tabs. Dates come from the season's rounds table. */
export function RoundRail({ ctx, selected, hrefFor, points }: { ctx: SeasonContext; selected: number; hrefFor: (n: number) => string; points?: Record<number, number | null> }) {
  return (
    <nav aria-label="Rounds" className="grid grid-cols-4 gap-1.5 lg:grid-cols-1">
      {ctx.rounds.map((r) => {
        const state = r.number < ctx.currentRound ? "Complete" : r.number === ctx.currentRound ? "Current" : "Upcoming";
        const active = r.number === selected;
        return (
          <Link
            key={r.id}
            href={hrefFor(r.number)}
            aria-current={active ? "page" : undefined}
            className={`block rounded-[3px] border px-2 py-2 transition-colors lg:px-3 ${active ? "border-accent bg-accent/10" : "border-line bg-panel hover:border-accent/50"}`}
          >
            <div className="flex items-baseline justify-between gap-1">
              <span className="font-display text-[15px] font-extrabold uppercase lg:text-lg">Round {r.number}</span>
              <span className={`hidden font-display text-[10px] font-bold uppercase tracking-wider sm:inline ${state === "Current" ? "text-accent" : state === "Complete" ? "text-ok" : "text-dim"}`}>{state}</span>
            </div>
            <div className="truncate font-display text-[13px] font-semibold uppercase text-ink/90">{r.short_name}</div>
            <div className="text-[11px] text-muted">{dateRange(r.starts_on, r.ends_on)}</div>
            {points && points[r.number] != null && (
              <div className="mt-1 hidden font-display text-sm font-bold tabular text-accent lg:block">{points[r.number]} pts</div>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
