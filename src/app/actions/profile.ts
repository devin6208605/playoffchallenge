"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { AuthError, changePassword } from "@/lib/auth/users";
import { getDb } from "@/lib/db";
import type { FormState } from "./auth";

export async function updateProfileAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/profile");
  const name = String(fd.get("displayName") ?? "").trim().slice(0, 40);
  if (name.length < 2) return { error: "Display name must be at least 2 characters." };
  const tz = fd.get("tz") === "eastern" ? "eastern" : "local";
  await getDb().query(`UPDATE users SET display_name = $2, time_zone_pref = $3 WHERE id = $1`, [user.id, name, tz]);
  (await cookies()).set("pc_tz", tz, { path: "/", maxAge: 31536000, sameSite: "lax" });
  revalidatePath("/", "layout");
  return { ok: "Profile saved." };
}

export async function changePasswordAction(_: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser("/profile");
  try {
    await changePassword(getDb(), user.id, String(fd.get("current") ?? ""), String(fd.get("next") ?? ""));
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  return { ok: "Password changed." };
}
