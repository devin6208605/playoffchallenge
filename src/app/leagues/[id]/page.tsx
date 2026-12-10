import Link from "next/link";
import { notFound } from "next/navigation";
import { MultiplierBadge } from "@/components/bits";
import { CopyButton } from "@/components/copy-button";
import { ActionForm, Field, Submit } from "@/components/form";
import { StandingsTable } from "@/components/standings-table";
import { SyncStatus } from "@/components/sync-status";
import { leaveLeagueAction, removeMemberAction, updateLeagueAction } from "@/app/actions/leagues";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { firstKickoff } from "@/lib/game/state";
import { computeStandings } from "@/lib/services/leaderboard";
import { getLeague, isLeagueMember, leagueMembers } from "@/lib/services/leagues";
import { ensureRoundState } from "@/lib/services/lineup";
import { getScoringConfig, listScoringConfigs } from "@/lib/services/scoringConfigs";
import { loadSeasonContext } from "@/lib/services/season";
import { appUrl } from "@/lib/util/email";

export const dynamic = "force-dynamic";

export default async function LeaguePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const user = await requireUser(`/leagues/${id}`);
  const db = getDb();
  const league = await getLeague(db, Number(id));
  if (!league) notFound();
  if (!(await isLeagueMember(db, league.id, user.id)) && !user.is_admin) {
    return <div className="panel mx-auto max-w-md p-6 text-center"><h1 className="text-2xl font-extrabold">Members only</h1><p className="text-sm text-muted">Ask the commissioner for the invite link to join this league.</p></div>;
  }
  let ctx = await loadSeasonContext(db, league.season_id);
  await ensureRoundState(db, ctx);
  ctx = await loadSeasonContext(db, league.season_id);
  const members = await leagueMembers(db, league.id);
  const standings = await computeStandings(db, ctx, league.scoring_config_id, members.map((m) => m.entry_id));
  const scoring = await getScoringConfig(db, league.scoring_config_id);
  const configs = await listScoringConfigs(db);
  const isCommish = league.commissioner_id === user.id;
  const kickoff = firstKickoff(1, ctx.gamesLite);
  const started = ctx.games.some((g) => g.status !== "scheduled" && g.status !== "postponed") || (kickoff != null && ctx.now >= kickoff);
  const inviteUrl = `${appUrl()}/join/${league.invite_code}`;
  const custom = league.scoring_config_id !== ctx.season.scoring_config_id;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="label">League · {ctx.season.name}</div>
          <h1 className="text-4xl font-extrabold">{league.name}</h1>
          {league.description && <p className="max-w-2xl text-sm text-muted">{league.description}</p>}
          <p className="mt-1 text-xs text-muted">Scoring: <b className="text-ink">{scoring.name}</b>{custom && " — standings computed separately from the default full-PPR leaderboard"}</p>
        </div>
        <div className="panel flex items-center gap-3 px-3 py-2">
          <div>
            <div className="label">Invite code</div>
            <div className="font-display text-2xl font-extrabold tracking-[0.2em]">{league.invite_code}</div>
          </div>
          <CopyButton text={inviteUrl} label="Copy invite link" />
        </div>
      </div>

      <StandingsTable standings={standings} highlightUserId={user.id} seasonId={ctx.season.id} />
      <SyncStatus seasonId={ctx.season.id} isDemo={ctx.season.is_demo} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel p-4">
          <h2 className="mb-2 text-lg font-extrabold">Members ({members.length})</h2>
          <ul className="divide-y divide-line/70">
            {members.map((m) => (
              <li key={m.entry_id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  <Link href={`/entries/${m.entry_id}`} className="font-semibold hover:text-accent">{m.entry_name}</Link>
                  <span className="ml-2 text-xs text-muted">{m.display_name}{m.user_id === league.commissioner_id && " · commissioner"}</span>
                </span>
                {(isCommish || user.is_admin) && m.user_id !== league.commissioner_id && !started && (
                  <ActionForm action={removeMemberAction} submit="Remove" className="flex items-center">
                    <input type="hidden" name="leagueId" value={league.id} />
                    <input type="hidden" name="entryId" value={m.entry_id} />
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
          {!isCommish && (
            <form action={leaveLeagueAction} className="mt-3">
              <input type="hidden" name="leagueId" value={league.id} />
              <Submit label="Leave league" className="btn-danger" />
            </form>
          )}
        </section>

        <section className="panel p-4">
          <h2 className="mb-2 text-lg font-extrabold">League rules</h2>
          <ul className="space-y-1.5 text-sm text-muted">
            <li>Eight starters: QB, 2 RB, 2 WR, TE, K, DEF. No bench, no draft — anyone can pick anyone.</li>
            <li className="flex flex-wrap items-center gap-1">Consecutive rounds multiply a player&apos;s points: <MultiplierBadge m={1} size="sm" /> <MultiplierBadge m={2} size="sm" /> <MultiplierBadge m={3} size="sm" /> <MultiplierBadge m={4} size="sm" /></li>
            <li>Players lock individually at kickoff. Bye-week players score 0 in the Wild Card round but keep building their multiplier.</li>
            <li>Scoring: {scoring.config.offense.rec === 1 ? "full PPR (1 point per reception)" : `${scoring.config.offense.rec} point(s) per reception`}, {scoring.config.offense.passTd} per passing TD, {scoring.config.offense.passYds * 25} per 25 passing yards, {scoring.config.offense.rushYds * 10} per 10 rushing/receiving yards. <Link href="/rules" className="text-accent">Full rules</Link></li>
            <li>Highest cumulative score after the Super Bowl wins.</li>
          </ul>
        </section>
      </div>

      {(isCommish || user.is_admin) && (
        <section className="panel p-4">
          <h2 className="mb-1 text-lg font-extrabold">Commissioner settings</h2>
          <p className="mb-3 text-xs text-muted">{started ? "The playoffs have started: membership and scoring are locked. Contact an administrator for documented corrections." : "Membership and scoring can be changed until the first Wild Card kickoff."}</p>
          <ActionForm action={updateLeagueAction} submit="Save settings" className="grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="leagueId" value={league.id} />
            <Field label="Name"><input className="input" name="name" defaultValue={league.name} required minLength={3} maxLength={60} /></Field>
            <Field label="Scoring">
              <select className="input" name="scoringConfigId" defaultValue={league.scoring_config_id} disabled={started}>
                {configs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Description"><textarea className="input" name="description" defaultValue={league.description ?? ""} rows={2} maxLength={500} /></Field>
            <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" name="regenerate" /> Generate a new invite code (old links stop working)</label>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
