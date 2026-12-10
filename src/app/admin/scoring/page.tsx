import { ActionForm, Field } from "@/components/form";
import { createScoringConfigAction } from "@/app/actions/admin";
import { getDb } from "@/lib/db";
import { DEFAULT_PPR } from "@/lib/scoring/config";
import { listScoringConfigs } from "@/lib/services/scoringConfigs";

export default async function AdminScoring() {
  const configs = await listScoringConfigs(getDb());
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="panel p-4">
        <h2 className="mb-2 text-lg font-extrabold">Scoring configurations</h2>
        {configs.map((c) => (
          <details key={c.id} className="border-t border-line/60 py-2">
            <summary className="cursor-pointer"><b>{c.name}</b> {c.is_system && <span className="chip bg-accent text-black">default</span>} <span className="text-xs text-muted">· {c.config.offense.rec} per reception</span></summary>
            <pre className="mt-2 overflow-x-auto text-[11px] text-muted">{JSON.stringify(c.config, null, 2)}</pre>
          </details>
        ))}
      </section>
      <section className="panel p-4">
        <h2 className="mb-2 text-lg font-extrabold">Add a configuration</h2>
        <p className="mb-2 text-sm text-muted">Configurations are immutable once created so historical standings never change silently. Leagues using a different configuration get separate standings.</p>
        <ActionForm action={createScoringConfigAction} submit="Create configuration">
          <Field label="Name"><input className="input" name="name" placeholder="Half PPR" required /></Field>
          <Field label="Config JSON"><textarea className="input font-mono text-xs" name="config" rows={18} defaultValue={JSON.stringify(DEFAULT_PPR, null, 2)} /></Field>
        </ActionForm>
      </section>
    </div>
  );
}
