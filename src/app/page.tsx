import Link from "next/link";
import { MultiplierBadge } from "@/components/bits";
import { LogoMark } from "@/components/brand";
import { currentUser } from "@/lib/auth/session";

export default async function Home() {
  const user = await currentUser().catch(() => null);
  return (
    <div className="space-y-10">
      <section className="grid items-center gap-8 pt-4 md:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="mb-3 flex items-center gap-2 text-accent"><LogoMark size={22} /><span className="label text-accent">Fan-made playoff fantasy · full PPR</span></div>
          <h1 className="text-5xl font-extrabold leading-[0.95] sm:text-6xl">Pick eight.<br />Ride them through<br /><span className="text-accent">the playoffs.</span></h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
            Choose a QB, two RBs, two WRs, a TE, a kicker and a defense from any playoff team. Keep a player in your lineup round after round and
            his points are multiplied — 2x, then 3x, then 4x in the Super Bowl. Swap him out and the streak starts over.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href={user ? "/lineup" : "/signup"} className="btn-primary px-5 py-2.5 text-base">{user ? "Go to my lineup" : "Create your entry"}</Link>
            <Link href="/leagues" className="btn-ghost px-5 py-2.5 text-base">Join a league</Link>
            <Link href="/rules" className="btn-ghost px-5 py-2.5 text-base">How it works</Link>
          </div>
        </div>
        <div className="panel p-4">
          <div className="label mb-3">The multiplier, round by round</div>
          <table className="table-pc">
            <thead><tr><th>Round</th><th className="text-right">Base</th><th className="text-center">Mult</th><th className="text-right">Awarded</th></tr></thead>
            <tbody>
              {[["Wild Card", 20, 1], ["Divisional", 25, 2], ["Conference", 30, 3], ["Super Bowl", 22, 4]].map(([r, b, m]) => (
                <tr key={r as string}><td>{r}</td><td className="text-right">{b}</td><td className="text-center"><MultiplierBadge m={m as number} size="sm" /></td><td className="text-right font-bold">{(b as number) * (m as number)}</td></tr>
              ))}
              <tr><td className="font-bold">Total</td><td /><td /><td className="text-right font-display text-xl font-extrabold text-accent">248</td></tr>
            </tbody>
          </table>
          <p className="mt-3 text-xs text-muted">Same quarterback kept all four rounds. Picking a player on a first-round bye earns 0 that week but still starts the streak.</p>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          ["Full PPR scoring", "Every reception is worth a point, before the multiplier. Yardage is scored to the decimal."],
          ["Private leagues", "Create a league, share the invite link, and track round-by-round standings with your friends."],
          ["Live scoring", "Box scores refresh during games. Players lock individually at kickoff; your other spots stay open."],
        ].map(([t, d]) => (
          <div key={t} className="panel p-4">
            <h2 className="text-lg font-extrabold">{t}</h2>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
