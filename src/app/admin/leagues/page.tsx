import Link from "next/link";
import { getDb } from "@/lib/db";

export default async function AdminLeagues() {
  const leagues = await getDb().query<{ id: number; name: string; invite_code: string; season_name: string; members: number; commissioner: string; scoring: string }>(
    `SELECT l.id, l.name, l.invite_code, s.name AS season_name, u.display_name AS commissioner, c.name AS scoring,
            (SELECT count(*)::int FROM league_members m WHERE m.league_id = l.id) AS members
     FROM leagues l JOIN seasons s ON s.id = l.season_id JOIN users u ON u.id = l.commissioner_id JOIN scoring_configs c ON c.id = l.scoring_config_id
     ORDER BY s.is_demo, l.created_at DESC`,
  );
  return (
    <section className="panel overflow-x-auto p-4">
      <h2 className="mb-2 text-lg font-extrabold">Leagues ({leagues.length})</h2>
      <table className="table-pc min-w-[700px]">
        <thead><tr><th>League</th><th>Season</th><th>Commissioner</th><th>Members</th><th>Scoring</th><th>Code</th></tr></thead>
        <tbody>{leagues.map((l) => (
          <tr key={l.id}><td><Link href={`/leagues/${l.id}`} className="text-accent">{l.name}</Link></td><td>{l.season_name}</td><td>{l.commissioner}</td><td>{l.members}</td><td>{l.scoring}</td><td className="font-mono">{l.invite_code}</td></tr>
        ))}</tbody>
      </table>
      <p className="mt-2 text-xs text-dim">Admins can open any league to manage members and settings; changes made after kickoff are written to the audit log.</p>
    </section>
  );
}
