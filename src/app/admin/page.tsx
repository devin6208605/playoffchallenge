import { ActionForm, Field, Submit } from "@/components/form";
import { LocalTime } from "@/components/time";
import { createSeasonAction, demoClockAction, demoSeasonAction, recalcAction, setActiveSeasonAction, syncAction, updateRoundAction } from "@/app/actions/admin";
import { getDb } from "@/lib/db";
import { listSeasons, loadSeasonContext } from "@/lib/services/season";

// Creating the demo season and full syncs can take several seconds against a hosted database.
export const maxDuration = 60;

export default async function AdminHome() {
  const db = getDb();
  const seasons = await listSeasons(db);
  const runs = await db.query<{ id: number; season_id: number; kind: string; status: string; trigger: string; started_at: Date; finished_at: Date | null; message: string | null; details: { warnings?: string[] } }>(
    `SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT 25`,
  );
  const ctxs = await Promise.all(seasons.map((s) => loadSeasonContext(db, s.id)));
  const counts = await db.query<{ season_id: number; entries: number }>(`SELECT season_id, count(*)::int AS entries FROM entries GROUP BY season_id`);

  return (
    <div className="space-y-5">
      {ctxs.map((ctx) => {
        const s = ctx.season;
        return (
          <section key={s.id} className="panel space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-xl font-extrabold">{s.name} {s.is_demo && <span className="chip bg-warn align-middle text-black">Demo</span>} {s.is_active && <span className="chip bg-ok align-middle text-black">Active</span>}</h2>
                <p className="text-xs text-muted">
                  id {s.id} · {s.slug} · provider <b>{s.provider}</b> · {ctx.teams.length} teams · {ctx.games.length} games · {counts.find((c) => c.season_id === s.id)?.entries ?? 0} entries ·
                  current round {ctx.currentRound > 4 ? "complete" : ctx.currentRound}
                  {s.sim_now && <> · simulated clock <LocalTime iso={new Date(s.sim_now).toISOString()} format="datetime" /></>}
                </p>
              </div>
              <form action={setActiveSeasonAction}><input type="hidden" name="seasonId" value={s.id} /><Submit label={s.is_active ? "Deactivate" : "Make active"} className="btn-ghost" /></form>
            </div>
            <div className="flex flex-wrap gap-2">
              <ActionForm action={syncAction} submit="Sync now" className="[&>button]:w-auto"><input type="hidden" name="seasonId" value={s.id} /></ActionForm>
              <ActionForm action={syncAction} submit="Full sync (teams, rosters, all box scores)" className="[&>button]:w-auto"><input type="hidden" name="seasonId" value={s.id} /><input type="hidden" name="full" value="1" /></ActionForm>
              <ActionForm action={recalcAction} submit="Recalculate scores & multipliers" className="flex items-start gap-2 [&>button]:w-auto">
                <input type="hidden" name="seasonId" value={s.id} />
                <input className="input w-56" name="reason" placeholder="Reason (logged)" />
              </ActionForm>
            </div>
            {s.is_demo && (
              <div className="rounded-[3px] border border-warn/40 bg-warn/5 p-3">
                <div className="label mb-2 text-warn">Simulate the playoffs (demo clock)</div>
                <div className="flex flex-wrap gap-2">
                  {([["15m", "+15 min"], ["1h", "+1 hour"], ["next_kickoff", "To next kickoff"], ["round_end", "To end of round"], ["reset", "Reset to before Wild Card"]] as const).map(([step, label]) => (
                    <ActionForm key={step} action={demoClockAction} submit={label} className="[&>button]:w-auto">
                      <input type="hidden" name="seasonId" value={s.id} /><input type="hidden" name="step" value={step} />
                    </ActionForm>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted">Each step syncs from the demo script and lets demo bots fill empty spots. Real users&apos; lineups are never auto-filled.</p>
              </div>
            )}
            <details>
              <summary className="cursor-pointer text-sm text-accent">Round names, dates &amp; bye-lock time</summary>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {ctx.rounds.map((r) => (
                  <ActionForm key={r.id} action={updateRoundAction} submit={`Save round ${r.number}`} className="grid grid-cols-2 gap-2 rounded-[3px] border border-line p-2">
                    <input type="hidden" name="roundId" value={r.id} />
                    <Field label="Name"><input className="input" name="name" defaultValue={r.name} /></Field>
                    <Field label="Short name"><input className="input" name="short_name" defaultValue={r.short_name} /></Field>
                    <Field label="Starts"><input className="input" type="date" name="starts_on" defaultValue={r.starts_on ?? ""} /></Field>
                    <Field label="Ends"><input className="input" type="date" name="ends_on" defaultValue={r.ends_on ?? ""} /></Field>
                    {r.number === 1 && <Field label="Bye-player lock (UTC, blank = first kickoff)"><input className="input" type="datetime-local" name="bye_lock_at" defaultValue={r.bye_lock_at ? new Date(r.bye_lock_at).toISOString().slice(0, 16) : ""} /></Field>}
                  </ActionForm>
                ))}
              </div>
            </details>
          </section>
        );
      })}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="panel p-4">
          <h2 className="mb-2 text-lg font-extrabold">Create a real season</h2>
          <ActionForm action={createSeasonAction} submit="Create season">
            <Field label="NFL season year" hint="2026 = the 2026–27 playoffs (Jan–Feb 2027)"><input className="input" name="year" type="number" defaultValue={new Date().getUTCFullYear() - (new Date().getUTCMonth() < 6 ? 1 : 0)} /></Field>
            <Field label="Display name (optional)"><input className="input" name="name" placeholder="2026–27 Playoffs" /></Field>
            <Field label="Data provider">
              <select className="input" name="provider"><option value="espn">ESPN public API (automatic)</option><option value="manual">Manual / CSV only</option></select>
            </Field>
          </ActionForm>
        </section>
        <section className="panel p-4">
          <h2 className="mb-2 text-lg font-extrabold">Demo season</h2>
          <p className="mb-2 text-sm text-muted">Creates (or recreates) a fictional 14-team playoff with demo bots and a demo league. Kept fully separate from real seasons.</p>
          <ActionForm action={demoSeasonAction} submit="Create / reset demo season">
            <Field label="Number of demo bots"><input className="input" name="bots" type="number" min={0} max={50} defaultValue={8} /></Field>
          </ActionForm>
        </section>
      </div>

      <section className="panel overflow-x-auto p-4">
        <h2 className="mb-2 text-lg font-extrabold">Sync history</h2>
        <table className="table-pc min-w-[800px]">
          <thead><tr><th>When</th><th>Season</th><th>Kind</th><th>Trigger</th><th>Status</th><th>Message / warnings</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs"><LocalTime iso={new Date(r.started_at).toISOString()} format="short" /></td>
                <td>{r.season_id}</td><td>{r.kind}</td><td className="text-xs">{r.trigger}</td>
                <td><span className={`chip ${r.status === "ok" ? "bg-ok text-black" : r.status === "error" ? "bg-bad text-white" : "bg-dim text-white"}`}>{r.status}</span></td>
                <td className="text-xs">{r.message}{r.details?.warnings?.length ? <details><summary className="cursor-pointer text-warn">{r.details.warnings.length} warning(s)</summary><ul className="list-disc pl-4">{r.details.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></details> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
