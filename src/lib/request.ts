import "server-only";
import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { defaultSeason, getSeason, type Season } from "@/lib/services/season";

export const SEASON_COOKIE = "pc_season";

/** The season the visitor is looking at: their chosen one (cookie or ?season=), else the active real season. */
export async function selectedSeason(param?: string | string[]): Promise<Season | null> {
  const db = getDb();
  const p = Array.isArray(param) ? param[0] : param;
  if (p && /^\d+$/.test(p)) {
    const s = await getSeason(db, Number(p));
    if (s) return s;
  }
  const jar = await cookies();
  const c = jar.get(SEASON_COOKIE)?.value;
  if (c && /^\d+$/.test(c)) {
    const s = await getSeason(db, Number(c));
    if (s) return s;
  }
  return defaultSeason(db);
}
