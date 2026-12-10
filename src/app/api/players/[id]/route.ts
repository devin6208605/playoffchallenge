import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { playerDetail } from "@/lib/services/playerDetail";
import { loadSeasonContext } from "@/lib/services/season";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const seasonId = Number(url.searchParams.get("season"));
  const configParam = Number(url.searchParams.get("config"));
  if (!Number.isInteger(seasonId) || !/^\d+$/.test(id)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const db = getDb();
  const ctx = await loadSeasonContext(db, seasonId).catch(() => null);
  if (!ctx) return NextResponse.json({ error: "Season not found" }, { status: 404 });
  const configId = Number.isInteger(configParam) && configParam > 0 ? configParam : ctx.season.scoring_config_id;
  const d = await playerDetail(db, ctx, Number(id), configId);
  if (!d) return NextResponse.json({ error: "Player not found" }, { status: 404 });
  return NextResponse.json(d);
}
