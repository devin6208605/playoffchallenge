import Link from "next/link";
import { fmtPts } from "@/components/bits";
import { ActionForm, Field } from "@/components/form";
import { renameEntryAction } from "@/app/actions/entry";
import { changePasswordAction, updateProfileAction } from "@/app/actions/profile";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { entryRoundScores } from "@/lib/services/scores";

export const metadata = { title: "Profile" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const user = await requireUser("/profile");
  const db = getDb();
  const entries = await db.query<{ id: number; name: string; season_id: number; season_name: string; is_demo: boolean; scoring_config_id: number }>(
    `SELECT e.id, e.name, e.season_id, s.name AS season_name, s.is_demo, s.scoring_config_id FROM entries e JOIN seasons s ON s.id = e.season_id
     WHERE e.user_id = $1 ORDER BY s.is_demo, s.year DESC`,
    [user.id],
  );
  const totals = new Map<number, number>();
  for (const e of entries) {
    const s = await entryRoundScores(db, e.season_id, e.scoring_config_id, [e.id]);
    totals.set(e.id, s.reduce((t, r) => t + r.points, 0));
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="space-y-4">
        <h1 className="text-3xl font-extrabold">Profile</h1>
        <div className="panel p-4">
          <ActionForm action={updateProfileAction} submit="Save profile">
            <Field label="Email"><input className="input opacity-70" value={user.email} disabled /></Field>
            <Field label="Display name"><input className="input" name="displayName" defaultValue={user.display_name} required minLength={2} maxLength={40} /></Field>
            <Field label="Show kickoff times in">
              <select className="input" name="tz" defaultValue={user.time_zone_pref}>
                <option value="local">My local time zone</option>
                <option value="eastern">Eastern Time (ET)</option>
              </select>
            </Field>
          </ActionForm>
        </div>
        <div className="panel p-4">
          <h2 className="mb-3 text-lg font-extrabold">Change password</h2>
          <ActionForm action={changePasswordAction} submit="Change password">
            <Field label="Current password"><input className="input" type="password" name="current" required autoComplete="current-password" /></Field>
            <Field label="New password"><input className="input" type="password" name="next" required minLength={8} autoComplete="new-password" /></Field>
          </ActionForm>
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-2xl font-extrabold">My entries</h2>
        {entries.length === 0 && <p className="panel p-4 text-sm text-muted">No entries yet. <Link href="/lineup" className="text-accent">Create one</Link>.</p>}
        {entries.map((e) => (
          <div key={e.id} className="panel p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="label">{e.is_demo ? "Demo · " : ""}{e.season_name}</div>
                <Link href={`/entries/${e.id}`} className="font-display text-xl font-extrabold uppercase hover:text-accent">{e.name}</Link>
              </div>
              <div className="text-right"><div className="label">Total</div><div className="font-display text-2xl font-extrabold text-accent">{fmtPts(totals.get(e.id) ?? 0)}</div></div>
            </div>
            <ActionForm action={renameEntryAction} submit="Rename entry" className="mt-3 flex items-end gap-2 [&>button]:w-auto">
              <input type="hidden" name="entryId" value={e.id} />
              <input className="input" name="name" defaultValue={e.name} minLength={2} maxLength={40} aria-label="Entry name" />
            </ActionForm>
          </div>
        ))}
      </section>
    </div>
  );
}
