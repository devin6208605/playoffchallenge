import { getDb } from "@/lib/db";
import { lastError, lastSuccess } from "@/lib/sync/sync";
import { LocalTime } from "./time";

export async function SyncStatus({ seasonId, isDemo }: { seasonId: number; isDemo: boolean }) {
  const db = getDb();
  const [ok, err] = await Promise.all([lastSuccess(db, seasonId), lastError(db, seasonId)]);
  const stale = err && (!ok || new Date(err.at) > new Date(ok.at));
  return (
    <p className="text-[11px] text-dim">
      {isDemo ? "Demo data · " : ""}Last data update: {ok ? <LocalTime iso={ok.at} format="short" /> : "never"}
      {stale && <span className="ml-2 text-warn">· Data provider unavailable — scores may be delayed</span>}
    </p>
  );
}
