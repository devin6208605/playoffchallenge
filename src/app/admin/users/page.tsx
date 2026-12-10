import { ActionForm, Field, Submit } from "@/components/form";
import { resetLinkAction, userAdminAction } from "@/app/actions/admin";
import { getDb } from "@/lib/db";
import { BOT_DOMAIN } from "@/lib/demo/season";

export default async function AdminUsers() {
  const users = await getDb().query<{ id: string; email: string; display_name: string; is_admin: boolean; disabled: boolean; created_at: Date; entries: number }>(
    `SELECT u.*, (SELECT count(*)::int FROM entries e WHERE e.user_id = u.id) AS entries FROM users u WHERE u.email NOT LIKE $1 ORDER BY u.created_at`,
    [`%@${BOT_DOMAIN}`],
  );
  return (
    <div className="space-y-4">
      <section className="panel overflow-x-auto p-4">
        <h2 className="mb-2 text-lg font-extrabold">Users ({users.length})</h2>
        <table className="table-pc min-w-[700px]">
          <thead><tr><th>Name</th><th>Email</th><th>Entries</th><th>Role</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.display_name}</td><td className="text-muted">{u.email}</td><td>{u.entries}</td>
                <td>{u.is_admin ? <span className="chip bg-accent text-black">Admin</span> : "User"} {u.disabled && <span className="chip bg-bad text-white">Disabled</span>}</td>
                <td className="flex gap-1">
                  <form action={userAdminAction}><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="op" value="admin" /><Submit label={u.is_admin ? "Revoke admin" : "Make admin"} className="btn-ghost px-2 py-0.5 text-[11px]" /></form>
                  <form action={userAdminAction}><input type="hidden" name="userId" value={u.id} /><input type="hidden" name="op" value="disable" /><Submit label={u.disabled ? "Enable" : "Disable"} className="btn-danger px-2 py-0.5 text-[11px]" /></form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="panel max-w-md p-4">
        <h2 className="mb-2 text-lg font-extrabold">Generate a password-reset link</h2>
        <ActionForm action={resetLinkAction} submit="Generate link"><Field label="User email"><input className="input" name="email" type="email" required /></Field></ActionForm>
      </section>
    </div>
  );
}
