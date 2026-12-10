import Link from "next/link";

export function NoSeason() {
  return (
    <div className="panel mx-auto max-w-lg p-6 text-center">
      <h1 className="text-2xl font-extrabold">No season set up yet</h1>
      <p className="mt-2 text-sm text-muted">
        An administrator needs to create a season. Open the <Link href="/admin" className="text-accent">admin dashboard</Link> and
        click <strong className="text-ink">Create / reset demo season</strong> to try the game with fictional teams, or create the
        real season there once playoff seeds are set. (The first account created on a new site is the administrator.)
      </p>
    </div>
  );
}
