import Link from "next/link";
import { ActionForm, Field } from "@/components/form";
import { correctStatsAction, csvImportAction } from "@/app/actions/admin";
import { getDb } from "@/lib/db";
import { selectedSeason } from "@/lib/request";
import { CSV_FORMATS, DEF_FIELDS, STAT_FIELDS } from "@/lib/services/admin";
import { loadSeasonContext } from "@/lib/services/season";

export default async function AdminData({ searchParams }: { searchParams: Promise<{ game?: string; season?: string }> }) {
  const sp = await searchParams;
  const season = await selectedSeason(sp.season);
  if (!season) return <p>No season.</p>;
  const db = getDb();
  const ctx = await loadSeasonContext(db, season.id);
  const game = sp.game ? ctx.games.find((g) => g.id === Number(sp.game)) : null;
  const rows = game
    ? await db.query<Record<string, number | string | boolean>>(
        `SELECT p.full_name, p.id AS player_id, sp.position, t.abbr, s.* FROM season_players sp
         JOIN players p ON p.id = sp.player_id JOIN teams t ON t.id = sp.team_id
         LEFT JOIN player_game_stats s ON s.player_id = p.id AND s.game_id = $1
         WHERE sp.season_id = $2 AND sp.team_id = ANY($3::int[]) AND sp.position <> 'DEF'
         ORDER BY (s.player_id IS NULL), t.abbr, sp.position, p.full_name`,
        [game.id, season.id, [game.home_team_id, game.away_team_id]],
      )
    : [];
  const defs = game ? await db.query<Record<string, number | string | boolean>>(`SELECT t.abbr, t.id AS tid, d.* FROM teams t LEFT JOIN defense_game_stats d ON d.team_id = t.id AND d.game_id = $1 WHERE t.id = ANY($2::int[])`, [game.id, [game.home_team_id, game.away_team_id]]) : [];

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">Season: <b className="text-ink">{season.name}</b> (switch seasons in the header).</p>
      <section className="panel p-4">
        <h2 className="mb-2 text-lg font-extrabold">Correct statistics</h2>
        <p className="mb-2 text-sm text-muted">Pick a game. Corrected rows are flagged as manual overrides (the provider won&apos;t overwrite them), scores are recalculated, and the change is logged with before/after values.</p>
        <div className="flex flex-wrap gap-1">
          {ctx.games.map((g) => (
            <Link key={g.id} href={`/admin/data?game=${g.id}`} className={`rounded-[2px] px-2 py-1 font-display text-xs font-bold ${game?.id === g.id ? "bg-accent text-black" : "bg-card text-muted hover:text-ink"}`}>
              R{ctx.roundById.get(g.round_id)!.number} {ctx.teamById.get(g.away_team_id)!.abbr}@{ctx.teamById.get(g.home_team_id)!.abbr}
            </Link>
          ))}
          {ctx.games.length === 0 && <span className="text-sm text-dim">No games yet.</span>}
        </div>
        {game && (
          <div className="mt-4 space-y-2 overflow-x-auto">
            {rows.map((r) => (
              <ActionForm key={String(r.player_id)} action={correctStatsAction} submit="Save" className="flex min-w-max items-end gap-1 border-t border-line/60 pt-2 [&>button]:w-auto [&>p]:hidden">
                <input type="hidden" name="gameId" value={game.id} /><input type="hidden" name="playerId" value={String(r.player_id)} />
                <span className="w-44 truncate text-xs"><b>{String(r.full_name)}</b> <span className="text-muted">{String(r.abbr)} {String(r.position)}</span>{r.manual_override ? <span className="ml-1 chip bg-orange text-black">manual</span> : null}</span>
                {STAT_FIELDS.map((f) => (
                  <label key={f} className="flex flex-col text-[9px] uppercase text-dim">{f.replace(/_/g, " ")}<input className="input w-14 px-1 py-0.5 text-xs" name={f} type="number" defaultValue={Number(r[f] ?? 0)} /></label>
                ))}
                <input className="input w-36 px-1 py-0.5 text-xs" name="reason" placeholder="Reason" required />
                {r.manual_override ? <label className="text-[10px] text-muted"><input type="checkbox" name="release" /> release</label> : null}
              </ActionForm>
            ))}
            {defs.map((d) => (
              <ActionForm key={String(d.tid)} action={correctStatsAction} submit="Save DEF" className="flex min-w-max items-end gap-1 border-t border-line/60 pt-2 [&>button]:w-auto [&>p]:hidden">
                <input type="hidden" name="gameId" value={game.id} /><input type="hidden" name="teamId" value={String(d.tid)} />
                <span className="w-44 text-xs"><b>{String(d.abbr)} DEF/ST</b>{d.manual_override ? <span className="ml-1 chip bg-orange text-black">manual</span> : null}</span>
                {DEF_FIELDS.map((f) => (
                  <label key={f} className="flex flex-col text-[9px] uppercase text-dim">{f.replace(/_/g, " ")}<input className="input w-14 px-1 py-0.5 text-xs" name={f} type="number" step="0.5" defaultValue={Number(d[f] ?? 0)} /></label>
                ))}
                <input className="input w-36 px-1 py-0.5 text-xs" name="reason" placeholder="Reason" required />
              </ActionForm>
            ))}
          </div>
        )}
      </section>

      <section className="panel p-4">
        <h2 className="mb-2 text-lg font-extrabold">CSV import (manual fallback)</h2>
        <p className="mb-3 text-sm text-muted">Use when the automated provider is unavailable, or for a manual season. Import in order: teams → players → games → stats. Stats imported here are manual overrides.</p>
        <ActionForm action={csvImportAction} submit="Import">
          <input type="hidden" name="seasonId" value={season.id} />
          <Field label="Type">
            <select className="input" name="kind">{Object.keys(CSV_FORMATS).map((k) => <option key={k} value={k}>{k}</option>)}</select>
          </Field>
          <Field label="CSV file"><input className="input" type="file" name="file" accept=".csv,text/csv" /></Field>
          <Field label="…or paste CSV"><textarea className="input font-mono text-xs" name="text" rows={5} /></Field>
        </ActionForm>
        <div className="mt-3 space-y-1 text-xs">
          {Object.entries(CSV_FORMATS).map(([k, h]) => <div key={k}><b className="text-ink">{k}</b>: <code className="text-muted">{h}</code></div>)}
          <p className="text-dim">Times are UTC ISO-8601 (e.g. 2027-01-09T21:30:00Z). Round is 1–4. Status: scheduled, in_progress, final, postponed, canceled.</p>
        </div>
      </section>
    </div>
  );
}
