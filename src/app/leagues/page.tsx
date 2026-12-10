import Link from "next/link";
import { ActionForm, Field } from "@/components/form";
import { NoSeason } from "@/components/no-season";
import { createLeagueAction, joinLeagueAction } from "@/app/actions/leagues";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { leaguesForUser } from "@/lib/services/leagues";
import { getEntryForUser } from "@/lib/services/lineup";
import { listScoringConfigs } from "@/lib/services/scoringConfigs";

export const metadata = { title: "My Leagues" };
export const dynamic = "force-dynamic";

export default async function LeaguesPage() {
  const user = await requireUser("/leagues");
  const season = await selectedSeason();
  if (!season) return <NoSeason />;
  const db = getDb();
  const [leagues, entry, configs] = await Promise.all([leaguesForUser(db, user.id), getEntryForUser(db, user.id, season.id), listScoringConfigs(db)]);
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <section className="space-y-3">
        <h1 className="text-3xl font-extrabold">My leagues</h1>
        {leagues.length === 0 && <p className="panel p-4 text-sm text-muted">You haven&apos;t joined any leagues yet. Create one and share the invite link, or join with a code from a friend.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {leagues.map((l) => (
            <Link key={l.id} href={`/leagues/${l.id}`} className="panel block p-4 transition-colors hover:border-accent">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-xl font-extrabold">{l.name}</h2>
                {l.is_demo && <span className="chip bg-warn text-black">Demo</span>}
              </div>
              <p className="text-xs text-muted">{l.season_name} · {l.member_count} {l.member_count === 1 ? "member" : "members"}{l.commissioner_id === user.id ? " · you're commissioner" : ""}</p>
              {l.description && <p className="mt-2 line-clamp-2 text-sm text-muted">{l.description}</p>}
            </Link>
          ))}
        </div>
      </section>
      <aside className="space-y-4">
        <div className="panel p-4">
          <h2 className="mb-3 text-lg font-extrabold">Join a league</h2>
          <ActionForm action={joinLeagueAction} submit="Join">
            <Field label="Invite code"><input className="input uppercase tracking-widest" name="code" required maxLength={12} placeholder="ABCD2345" /></Field>
          </ActionForm>
        </div>
        <div className="panel p-4">
          <h2 className="mb-1 text-lg font-extrabold">Create a league</h2>
          <p className="mb-3 text-xs text-muted">{season.name}. You&apos;ll be the commissioner.</p>
          {entry ? (
            <ActionForm action={createLeagueAction} submit="Create league">
              <input type="hidden" name="seasonId" value={season.id} />
              <Field label="League name"><input className="input" name="name" required minLength={3} maxLength={60} /></Field>
              <Field label="Description (optional)"><textarea className="input" name="description" rows={2} maxLength={500} /></Field>
              <Field label="Scoring" hint="Full PPR is the default. Leagues with other scoring get their own standings.">
                <select className="input" name="scoringConfigId" defaultValue={season.scoring_config_id}>
                  {configs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            </ActionForm>
          ) : (
            <p className="text-sm">First <Link href="/lineup" className="text-accent">create your entry</Link> for this season.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
