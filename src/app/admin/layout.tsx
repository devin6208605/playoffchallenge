import Link from "next/link";
import { requireAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const tabs = [["/admin", "Seasons & sync"], ["/admin/data", "Stats & CSV"], ["/admin/users", "Users"], ["/admin/leagues", "Leagues"], ["/admin/scoring", "Scoring"], ["/admin/audit", "Audit log"]];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-extrabold">Admin</h1>
        <nav className="flex flex-wrap gap-1">
          {tabs.map(([h, l]) => <Link key={h} href={h} className="rounded-[2px] bg-card px-2.5 py-1 font-display text-xs font-bold uppercase tracking-wider text-muted hover:text-ink">{l}</Link>)}
        </nav>
      </div>
      {children}
    </div>
  );
}
