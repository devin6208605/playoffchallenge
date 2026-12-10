"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth/session";
import { authenticate, AuthError, createPasswordReset, registerUser, resetPassword } from "@/lib/auth/users";
import { getDb } from "@/lib/db";
import { appUrl, sendEmail } from "@/lib/util/email";
import { rateLimit } from "@/lib/util/ratelimit";

export type FormState = { error?: string; ok?: string } | undefined;

const safeNext = (n: FormDataEntryValue | null) => {
  const s = typeof n === "string" ? n : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/lineup";
};
const ip = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

export async function loginAction(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "");
  if (!rateLimit(`login:${await ip()}:${email.toLowerCase()}`, 10, 15 * 60e3)) return { error: "Too many attempts. Try again in a few minutes." };
  try {
    const user = await authenticate(getDb(), email, String(fd.get("password") ?? ""));
    await startSession(user.id);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect(safeNext(fd.get("next")));
}

export async function signupAction(_: FormState, fd: FormData): Promise<FormState> {
  if (!rateLimit(`signup:${await ip()}`, 10, 60 * 60e3)) return { error: "Too many sign-ups from this network. Try again later." };
  try {
    const user = await registerUser(getDb(), String(fd.get("email") ?? ""), String(fd.get("password") ?? ""), String(fd.get("displayName") ?? ""));
    await startSession(user.id);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect(safeNext(fd.get("next")));
}

export async function logoutAction() {
  await endSession();
  redirect("/");
}

export async function forgotAction(_: FormState, fd: FormData): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim();
  if (!rateLimit(`forgot:${await ip()}`, 5, 15 * 60e3)) return { error: "Too many requests. Try again later." };
  const r = await createPasswordReset(getDb(), email);
  if (r) {
    const link = `${appUrl()}/reset/${r.token}`;
    await sendEmail(email, "Reset your Playoff Challenge password", `Use this link within one hour to choose a new password:\n\n${link}\n\nIf you didn't ask for this, ignore this email.`);
  }
  // Same response whether or not the account exists.
  return { ok: "If an account exists for that email, a reset link is on its way. (Without email configured, the link is written to the server log.)" };
}

export async function resetAction(_: FormState, fd: FormData): Promise<FormState> {
  const pw = String(fd.get("password") ?? "");
  if (pw !== String(fd.get("confirm") ?? "")) return { error: "Passwords do not match." };
  try {
    await resetPassword(getDb(), String(fd.get("token") ?? ""), pw);
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message };
    throw e;
  }
  redirect("/login?reset=1");
}
