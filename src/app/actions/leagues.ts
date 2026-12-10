"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { createLeague, joinLeague, leaveLeague, removeMember, updateLeague } from "@/lib/services/leagues";
import { getEntryForUser, LineupError } from "@/lib/services/lineup";
import type { FormState } from "./auth";

function msg(e: unknown): FormState {
  if (e instanceof LineupError) return { error: e.message };
  throw e;
}

export async function createLeagueAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/leagues");
  const db = getDb();
  const seasonId = Number(fd.get("seasonId"));
  const entry = await getEntryForUser(db, user.id, seasonId);
  if (!entry) return { error: "Create your entry for this season first (My Lineup)." };
  let id: number;
  try {
    const league = await createLeague(db, {
      userId: user.id, seasonId, entryId: entry.id, name: String(fd.get("name") ?? ""),
      description: String(fd.get("description") ?? ""), scoringConfigId: Number(fd.get("scoringConfigId")),
    });
    id = league.id;
  } catch (e) {
    return msg(e);
  }
  redirect(`/leagues/${id}`);
}

export async function joinLeagueAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/leagues");
  let id: number;
  try {
    id = (await joinLeague(getDb(), user.id, String(fd.get("code") ?? ""))).id;
  } catch (e) {
    return msg(e);
  }
  redirect(`/leagues/${id}`);
}

export async function leaveLeagueAction(fd: FormData) {
  const user = await requireUser("/leagues");
  await leaveLeague(getDb(), user.id, Number(fd.get("leagueId")));
  redirect("/leagues");
}

export async function removeMemberAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/leagues");
  const leagueId = Number(fd.get("leagueId"));
  try {
    await removeMember(getDb(), user.id, leagueId, Number(fd.get("entryId")), user.is_admin);
  } catch (e) {
    return msg(e);
  }
  revalidatePath(`/leagues/${leagueId}`);
  return { ok: "Member removed." };
}

export async function updateLeagueAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/leagues");
  const leagueId = Number(fd.get("leagueId"));
  try {
    await updateLeague(getDb(), user.id, leagueId, {
      name: String(fd.get("name") ?? ""),
      description: String(fd.get("description") ?? ""),
      scoringConfigId: fd.get("scoringConfigId") ? Number(fd.get("scoringConfigId")) : undefined,
      regenerateCode: fd.get("regenerate") === "on",
    });
  } catch (e) {
    return msg(e);
  }
  revalidatePath(`/leagues/${leagueId}`);
  return { ok: "League updated." };
}
