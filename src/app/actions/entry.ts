"use server";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { createEntry, LineupError } from "@/lib/services/lineup";
import type { FormState } from "./auth";

export async function createEntryAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const seasonId = Number(fd.get("seasonId"));
  try {
    await createEntry(getDb(), user.id, seasonId, String(fd.get("name") ?? ""));
  } catch (e) {
    if (e instanceof LineupError) return { error: e.message };
    throw e;
  }
  const next = String(fd.get("next") ?? "");
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/lineup");
}

export async function renameEntryAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const name = String(fd.get("name") ?? "").trim().slice(0, 40);
  if (name.length < 2) return { error: "Entry name must be at least 2 characters." };
  await getDb().query(`UPDATE entries SET name = $3 WHERE id = $1 AND user_id = $2`, [Number(fd.get("entryId")), user.id, name]);
  return { ok: "Entry renamed." };
}
