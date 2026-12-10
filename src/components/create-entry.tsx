import { ActionForm, Field } from "@/components/form";
import { createEntryAction } from "@/app/actions/entry";

export function CreateEntry({ seasonId, seasonName, defaultName, next }: { seasonId: number; seasonName: string; defaultName: string; next?: string }) {
  return (
    <div className="panel mx-auto max-w-md p-5">
      <h2 className="text-xl font-extrabold">Create your entry</h2>
      <p className="mb-4 mt-1 text-sm text-muted">One entry per season ({seasonName}). The same entry plays in every league you join.</p>
      <ActionForm action={createEntryAction} submit="Create entry">
        <input type="hidden" name="seasonId" value={seasonId} />
        {next && <input type="hidden" name="next" value={next} />}
        <Field label="Entry name"><input className="input" name="name" defaultValue={defaultName} required minLength={2} maxLength={40} /></Field>
      </ActionForm>
    </div>
  );
}
