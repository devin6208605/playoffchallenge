import type { TeamView } from "@/lib/services/players";

export function TeamBadge({ team, size = 28, className = "" }: { team: Pick<TeamView, "abbr" | "color" | "altColor" | "logoUrl" | "location" | "name">; size?: number; className?: string }) {
  if (team.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={team.logoUrl} alt={`${team.location} ${team.name}`} width={size} height={size} className={`shrink-0 object-contain ${className}`} loading="lazy" />
    );
  }
  return (
    <span
      title={`${team.location} ${team.name}`}
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-display font-extrabold leading-none ring-1 ring-black/40 ${className}`}
      style={{ width: size, height: size, background: `#${team.color}`, color: `#${team.altColor}`, fontSize: Math.max(9, size * 0.34) }}
    >
      {team.abbr}
    </span>
  );
}

export function Silhouette({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <circle cx="32" cy="24" r="12" fill="#0d1114" />
      <path d="M8 64c1-14 11-22 24-22s23 8 24 22z" fill="#0d1114" />
    </svg>
  );
}

const MULT_STYLE: Record<number, string> = {
  1: "bg-[#3b4a57] text-[#d6e2ea]",
  2: "bg-[#e3b505] text-[#1d1600]",
  3: "bg-[#e86a10] text-[#1f0b00]",
  4: "bg-[#c81e1e] text-white",
};

export function MultiplierBadge({ m, size = "md" }: { m: number; size?: "sm" | "md" | "lg" }) {
  const dims = size === "lg" ? "h-9 min-w-9 text-xl" : size === "sm" ? "h-5 min-w-6 text-[12px]" : "h-6 min-w-8 text-[15px]";
  return (
    <span
      aria-label={`${m}x multiplier`}
      className={`inline-flex items-center justify-center rounded-[2px] px-1 font-display font-extrabold leading-none shadow-[inset_0_-2px_0_rgba(0,0,0,.25)] ${dims} ${MULT_STYLE[Math.min(Math.max(m, 1), 4)]}`}
    >
      {m}x
    </span>
  );
}

export function InjuryChip({ status }: { status: string | null }) {
  if (!status) return null;
  const map: Record<string, [string, string]> = {
    Questionable: ["Q", "bg-warn text-black"],
    Doubtful: ["D", "bg-orange text-black"],
    Out: ["OUT", "bg-bad text-white"],
    IR: ["IR", "bg-bad text-white"],
  };
  const [label, cls] = map[status] ?? [status.slice(0, 3).toUpperCase(), "bg-dim text-white"];
  return <span title={status} className={`chip ${cls}`}>{label}</span>;
}

export function LockIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-label="Locked" role="img">
      <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="3" y="7" width="10" height="7.5" rx="1" fill="currentColor" />
    </svg>
  );
}

export function StatusPill({ status }: { status: "live" | "provisional" | "final" | "pre" }) {
  const map = {
    live: ["Live", "text-ok", true],
    provisional: ["Provisional", "text-warn", false],
    final: ["Final", "text-muted", false],
    pre: ["Not started", "text-muted", false],
  } as const;
  const [label, cls, dot] = map[status];
  return (
    <span className={`inline-flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wider ${cls}`}>
      {dot && <span className="live-dot h-2 w-2 rounded-full bg-ok" />}
      {label}
    </span>
  );
}

export function fmtPts(n: number | null | undefined, digits = 2): string {
  if (n == null) return "–";
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(digits).replace(/0$/, "");
}
