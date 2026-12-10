import { MultiplierBadge, Silhouette } from "@/components/bits";
import { getDb } from "@/lib/db";
import { DEFAULT_PPR, type ScoringConfig } from "@/lib/scoring/config";
import { selectedSeason } from "@/lib/request";
import { getScoringConfig } from "@/lib/services/scoringConfigs";

export const metadata = { title: "Rules & Scoring" };
export const dynamic = "force-dynamic";

function ExampleCard({ pos, name, mult, pts, bye }: { pos: string; name: string; mult: number; pts: string; bye?: boolean }) {
  return (
    <div className="w-[120px] overflow-hidden rounded-[4px] border border-accent/70 bg-card">
      <div className="flex items-center justify-between px-2 pt-1.5"><span className="font-display text-sm font-extrabold">{pos}</span><MultiplierBadge m={mult} size="sm" /></div>
      <div className="relative h-16" style={{ background: "radial-gradient(70% 90% at 50% 100%, #0b4f6ccc, transparent)" }}><Silhouette className="absolute bottom-0 left-1/2 h-14 -translate-x-1/2" /></div>
      <div className="px-2 pt-1"><div className="truncate font-display text-[15px] font-bold uppercase">{name}</div><div className="text-[10px]">{bye ? <span className="chip bg-warn text-black">Bye</span> : <span className="text-muted">Final</span>}</div></div>
      <div className="mt-1 border-t border-line bg-black/20 px-2 py-1 font-display text-2xl font-extrabold">{pts}<span className="ml-1 text-[11px] text-muted">PTS</span></div>
    </div>
  );
}

export default async function RulesPage() {
  let cfg: ScoringConfig = DEFAULT_PPR;
  try {
    const s = await selectedSeason();
    if (s) cfg = (await getScoringConfig(getDb(), s.scoring_config_id)).config;
  } catch {}
  const o = cfg.offense, k = cfg.kicker, d = cfg.dst;
  return (
    <div className="space-y-6">
      <h1 className="text-4xl font-extrabold">Rules &amp; scoring</h1>

      <div className="grid gap-px overflow-hidden rounded-[4px] border border-line bg-line md:grid-cols-4">
        <section className="bg-panel p-4">
          <h2 className="mb-2 border-b border-dotted border-line pb-2 text-xl font-extrabold">Getting started</h2>
          <p className="text-sm text-muted">Select a team of <b className="text-ink">8 players</b>: QB, RB, RB, WR, WR, TE, K, DEF — from any team still alive in the playoffs. No draft, no salary cap: everyone can pick anyone, and you can stack players from one team.</p>
          <p className="mt-2 text-sm text-muted">Come back each round to replace eliminated players. Your lineup carries forward automatically.</p>
        </section>
        <section className="bg-panel p-4">
          <h2 className="mb-2 border-b border-dotted border-line pb-2 text-xl font-extrabold">Bonus multipliers</h2>
          <p className="text-sm text-muted">Earn a bonus multiplier for every consecutive round a player is in your starting lineup.</p>
          <div className="my-3 flex gap-2"><MultiplierBadge m={2} size="lg" /><MultiplierBadge m={3} size="lg" /><MultiplierBadge m={4} size="lg" /></div>
          <p className="text-sm text-muted">Replace a player and the new player starts at <b className="text-ink">1x</b>. Drop someone for a round and bring them back later — they restart at 1x too. Moving a player between RB1 and RB2 keeps the streak.</p>
        </section>
        <section className="bg-panel p-4">
          <h2 className="mb-2 border-b border-dotted border-line pb-2 text-xl font-extrabold">Bye weeks</h2>
          <p className="font-display text-xl font-extrabold uppercase text-warn">Yes — you can start a player on their bye week</p>
          <p className="mt-2 text-sm text-muted">Players on a bye week will earn zero fantasy points this round but will retain their eligibility for bonus multipliers in future rounds. Pick a top seed&apos;s QB in the Wild Card round: 0 points now, then 2x, 3x and 4x.</p>
        </section>
        <section className="bg-panel p-4">
          <h2 className="mb-2 border-b border-dotted border-line pb-2 text-xl font-extrabold">Locks</h2>
          <p className="text-sm text-muted">Each player locks at his game&apos;s kickoff. Bye-week players lock at the first Wild Card kickoff. Locked spots can&apos;t change until the next round; your other spots stay open. Other people&apos;s picks are hidden until they lock.</p>
        </section>
      </div>

      <section className="panel p-4">
        <h2 className="mb-3 text-xl font-extrabold">Example: a bye-week quarterback kept all postseason</h2>
        <div className="flex flex-wrap items-end gap-3">
          <ExampleCard pos="QB" name="Wild Card" mult={1} pts="0" bye />
          <span className="pb-10 text-2xl text-dim">→</span>
          <ExampleCard pos="QB" name="Divisional" mult={2} pts="50" />
          <span className="pb-10 text-2xl text-dim">→</span>
          <ExampleCard pos="QB" name="Conference" mult={3} pts="75" />
          <span className="pb-10 text-2xl text-dim">→</span>
          <ExampleCard pos="QB" name="Super Bowl" mult={4} pts="120" />
          <div className="pb-6 pl-2"><div className="label">Total</div><div className="font-display text-4xl font-extrabold text-accent">245</div><div className="text-xs text-muted">base 0 / 25 / 25 / 30</div></div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel p-4">
          <h2 className="mb-1 text-xl font-extrabold">Offense — full PPR</h2>
          <p className="mb-2 text-xs text-muted">Any offensive player earns these, whatever his position.</p>
          <table className="table-pc"><tbody>
            {[["Reception", o.rec], ["Passing yards", `${o.passYds} / yd`], ["Passing TD", o.passTd], ["Interception thrown", o.passInt], ["Rushing yards", `${o.rushYds} / yd`], ["Rushing TD", o.rushTd], ["Receiving yards", `${o.recYds} / yd`], ["Receiving TD", o.recTd], ["Two-point conversion", o.twoPt], ["Fumble lost", o.fumbleLost], ["Kick / punt return TD", o.returnTd]].map(([a, b]) => <tr key={a as string}><td>{a}</td><td className="text-right font-semibold">{b}</td></tr>)}
          </tbody></table>
        </section>
        <section className="panel p-4">
          <h2 className="mb-2 text-xl font-extrabold">Kicker</h2>
          <table className="table-pc"><tbody>
            {[["Extra point made", k.xpMade], ["Field goal 0–49 yd", k.fg0to49], ["Field goal 50+ yd", k.fg50plus], ["Missed field goal", k.fgMissed], ["Missed extra point", k.xpMissed]].map(([a, b]) => <tr key={a as string}><td>{a}</td><td className="text-right font-semibold">{b}</td></tr>)}
          </tbody></table>
          <h2 className="mb-2 mt-4 text-xl font-extrabold">PPR example</h2>
          <p className="text-sm text-muted">8 receptions, 100 receiving yards, 1 TD = 8 + 10 + 6 = <b className="text-ink">24 base</b>.</p>
          <div className="mt-2 flex gap-3 text-sm">{[1, 2, 3, 4].map((m) => <span key={m} className="flex items-center gap-1"><MultiplierBadge m={m} size="sm" /> {24 * m}</span>)}</div>
        </section>
        <section className="panel p-4">
          <h2 className="mb-2 text-xl font-extrabold">Defense / special teams</h2>
          <table className="table-pc"><tbody>
            {[["Sack", d.sack], ["Interception", d.interception], ["Fumble recovery", d.fumbleRecovery], ["Defensive TD", d.defTd], ["Special teams TD", d.stTd], ["Safety", d.safety], ["Blocked kick", d.blockedKick]].map(([a, b]) => <tr key={a as string}><td>{a}</td><td className="text-right font-semibold">{b}</td></tr>)}
          </tbody></table>
          <div className="label mb-1 mt-3">Points allowed</div>
          <table className="table-pc"><tbody>
            {d.pointsAllowed.map((t, i) => {
              const lo = i === 0 ? 0 : (d.pointsAllowed[i - 1].max ?? 0) + 1;
              return <tr key={i}><td>{t.max === null ? `${lo}+` : lo === t.max ? `${lo}` : `${lo}–${t.max}`}</td><td className="text-right font-semibold">{t.points}</td></tr>;
            })}
          </tbody></table>
          {d.paExcludesNonDefensiveScores && <p className="mt-2 text-xs text-muted">Points the opponent scores on its own defensive or special-teams returns (e.g. a pick-six) don&apos;t count against your defense.</p>}
        </section>
      </div>
      <p className="text-xs text-dim">All points — including receptions — are added up to a base score first; the multiplier applies to that round&apos;s base score only, negatives included. Yardage is scored to the decimal. Official stat corrections are applied for several days after each game.</p>
    </div>
  );
}
