"use client";
import { createContext, useContext, useEffect, useState } from "react";

type Tz = "local" | "eastern";
const TzContext = createContext<{ tz: Tz; offsetMs: number }>({ tz: "local", offsetMs: 0 });

/** Provides the display time zone and the season clock offset (demo seasons run on a simulated clock). */
export function TimeProvider({ tz, seasonNow, children }: { tz: Tz; seasonNow?: string; children: React.ReactNode }) {
  const [offsetMs, setOffset] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (seasonNow) setOffset(new Date(seasonNow).getTime() - Date.now());
  }, [seasonNow]);
  return <TzContext.Provider value={{ tz, offsetMs }}>{children}</TzContext.Provider>;
}

export function useTz() {
  return useContext(TzContext);
}

function fmt(iso: string, tz: Tz, opts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: tz === "eastern" ? "America/New_York" : undefined }).format(new Date(iso));
}

/** Kickoff times are stored in UTC and rendered in the viewer's zone (or Eastern on request). */
export function LocalTime({ iso, format = "kickoff" }: { iso: string | null; format?: "kickoff" | "short" | "date" | "datetime" | "time" }) {
  const { tz } = useTz();
  const [mounted, setMounted] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), []);
  if (!iso) return <span>TBD</span>;
  // Render a stable UTC-based string on the server to avoid hydration mismatches.
  const zone: Tz = mounted ? tz : "eastern";
  const suffix = zone === "eastern" ? " ET" : "";
  const out =
    format === "kickoff" ? fmt(iso, zone, { weekday: "short", hour: "numeric", minute: "2-digit" }) + suffix
    : format === "short" ? fmt(iso, zone, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + suffix
    : format === "date" ? fmt(iso, zone, { weekday: "short", month: "short", day: "numeric" })
    : format === "time" ? fmt(iso, zone, { hour: "numeric", minute: "2-digit", second: "2-digit" }) + suffix
    : fmt(iso, zone, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + suffix;
  return <time dateTime={iso} suppressHydrationWarning>{out}</time>;
}

export function Countdown({ to, label }: { to: string; label?: string }) {
  const { offsetMs } = useTz();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now == null) return <span className="tabular">--:--:--</span>;
  const ms = new Date(to).getTime() - (now + offsetMs);
  if (ms <= 0) return <span className="font-display font-bold text-warn">LOCKED</span>;
  const d = Math.floor(ms / 86400e3);
  const h = Math.floor((ms % 86400e3) / 3600e3);
  const m = Math.floor((ms % 3600e3) / 60e3);
  const s = Math.floor((ms % 60e3) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <span className="tabular font-display text-lg font-bold" aria-label={label}>
      {d > 0 && `${d}d `}{pad(h)}:{pad(m)}:{pad(s)}
    </span>
  );
}

export function TzToggle() {
  const { tz } = useTz();
  const next = tz === "eastern" ? "local" : "eastern";
  return (
    <button
      type="button"
      className="font-display text-[11px] font-bold uppercase tracking-wider text-muted hover:text-accent"
      onClick={() => {
        document.cookie = `pc_tz=${next}; path=/; max-age=31536000; samesite=lax`;
        location.reload();
      }}
      title="Switch between your local time zone and Eastern Time"
    >
      {tz === "eastern" ? "Times: ET" : "Times: Local"}
    </button>
  );
}
