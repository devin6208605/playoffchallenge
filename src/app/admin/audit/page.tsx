import { LocalTime } from "@/components/time";
import { getDb } from "@/lib/db";

export default async function AdminAudit() {
  const rows = await getDb().query<{ id: number; action: string; target: string | null; reason: string | null; before: unknown; after: unknown; created_at: Date; admin: string | null }>(
    `SELECT a.*, u.email AS admin FROM admin_audit a LEFT JOIN users u ON u.id = a.admin_user_id ORDER BY a.created_at DESC LIMIT 200`,
  );
  return (
    <section className="panel overflow-x-auto p-4">
      <h2 className="mb-2 text-lg font-extrabold">Audit log</h2>
      <table className="table-pc min-w-[800px]">
        <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Target</th><th>Reason</th><th>Change</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}>
            <td className="whitespace-nowrap text-xs"><LocalTime iso={new Date(r.created_at).toISOString()} format="short" /></td>
            <td className="text-xs">{r.admin ?? "system"}</td><td>{r.action}</td><td className="text-xs">{r.target}</td><td className="text-xs">{r.reason}</td>
            <td className="text-xs">{(r.before != null || r.after != null) && <details><summary className="cursor-pointer text-accent">view</summary><pre className="max-w-[480px] overflow-x-auto whitespace-pre-wrap text-[10px] text-muted">{JSON.stringify({ before: r.before, after: r.after }, null, 1)}</pre></details>}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
