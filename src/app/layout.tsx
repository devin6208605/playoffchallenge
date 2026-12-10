import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import "./globals.css";
import { Wordmark } from "@/components/brand";
import { NavLinks } from "@/components/nav-links";
import { SeasonSwitcher } from "@/components/season-switcher";
import { TimeProvider, TzToggle } from "@/components/time";
import { currentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { listSeasons, seasonNow } from "@/lib/services/season";
import { logoutAction } from "./actions/auth";

export const metadata: Metadata = {
  title: { default: "Playoff Challenge", template: "%s · Playoff Challenge" },
  description: "Pick eight players, ride them through the playoffs, and stack 2x, 3x, 4x multipliers. Full PPR. Private leagues for friends.",
};
export const viewport: Viewport = { themeColor: "#121619", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [user, jar] = await Promise.all([currentUser().catch(() => null), cookies()]);
  let seasons: Awaited<ReturnType<typeof listSeasons>> = [];
  let season = null;
  try {
    seasons = await listSeasons(getDb());
    season = await selectedSeason();
  } catch {
    // database not configured yet — pages show setup guidance
  }
  const tz = (jar.get("pc_tz")?.value ?? user?.time_zone_pref ?? "local") === "eastern" ? "eastern" : "local";
  const links = [
    { href: "/lineup", label: "My Lineup" },
    { href: "/players", label: "Players" },
    { href: "/leagues", label: "Leagues" },
    { href: "/leaderboard", label: "Leaderboard" },
    { href: "/bracket", label: "Bracket" },
    { href: "/games", label: "Game Center" },
    { href: "/rules", label: "Rules" },
    ...(user?.is_admin ? [{ href: "/admin", label: "Admin" }] : []),
  ];
  return (
    <html lang="en">
      <body className="min-h-screen">
        <TimeProvider tz={tz} seasonNow={season ? seasonNow(season).toISOString() : undefined}>
          <header className="sticky top-0 z-40 border-b border-line bg-[#0e1215]/95 backdrop-blur">
            <div className="mx-auto flex max-w-[1280px] items-center gap-4 px-3 sm:px-5">
              <Link href="/" className="shrink-0 py-2" aria-label="Playoff Challenge home"><Wordmark /></Link>
              <div className="min-w-0 flex-1"><NavLinks links={links} /></div>
              <div className="hidden items-center gap-3 md:flex">
                <SeasonSwitcher seasons={seasons.map((s) => ({ id: s.id, name: s.name, is_demo: s.is_demo }))} current={season?.id ?? null} />
                <TzToggle />
                {user ? (
                  <div className="flex items-center gap-2">
                    <Link href="/profile" className="font-display text-[13px] font-bold uppercase tracking-wider text-ink hover:text-accent">{user.display_name}</Link>
                    <form action={logoutAction}><button className="font-display text-[11px] font-bold uppercase tracking-wider text-muted hover:text-ink">Sign out</button></form>
                  </div>
                ) : (
                  <Link href="/login" className="btn-primary">Sign in</Link>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-line/60 px-3 py-1.5 md:hidden">
              <SeasonSwitcher seasons={seasons.map((s) => ({ id: s.id, name: s.name, is_demo: s.is_demo }))} current={season?.id ?? null} />
              <TzToggle />
              {user ? <Link href="/profile" className="font-display text-xs font-bold uppercase">{user.display_name}</Link> : <Link href="/login" className="font-display text-xs font-bold uppercase text-accent">Sign in</Link>}
            </div>
            {season?.is_demo && (
              <div className="bg-warn/90 px-3 py-0.5 text-center font-display text-[12px] font-bold uppercase tracking-wider text-black">
                Demo season · fictional teams and players · simulated clock — not real NFL data
              </div>
            )}
          </header>
          <main className="mx-auto max-w-[1280px] px-3 py-5 sm:px-5">{children}</main>
          <footer className="mx-auto max-w-[1280px] px-5 pb-8 pt-4 text-xs text-dim">
            Playoff Challenge is an independent fan-made game. Not affiliated with, endorsed by, or sponsored by the NFL or any team.
          </footer>
        </TimeProvider>
      </body>
    </html>
  );
}
