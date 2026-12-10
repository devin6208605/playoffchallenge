import Link from "next/link";

export function NoSeason() {
  return (
    <div className="panel mx-auto max-w-lg p-6 text-center">
      <h1 className="text-2xl font-extrabold">No season set up yet</h1>
      <p className="mt-2 text-sm text-muted">
        An administrator needs to create a season. Run <code className="text-ink">npm run db:seed-demo</code> for the demo season,
        or create the real season from the <Link href="/admin" className="text-accent">admin dashboard</Link>.
      </p>
    </div>
  );
}
