import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { createSession, destroySession, SESSION_DAYS, userForSession, type User } from "./users";

const COOKIE = "pc_session";

export async function currentUser(): Promise<User | null> {
  const jar = await cookies();
  return userForSession(getDb(), jar.get(COOKIE)?.value);
}

export async function requireUser(next = "/lineup"): Promise<User> {
  const u = await currentUser();
  if (!u) redirect(`/login?next=${encodeURIComponent(next)}`);
  return u;
}

export async function requireAdmin(): Promise<User> {
  const u = await requireUser("/admin");
  if (!u.is_admin) redirect("/");
  return u;
}

export async function startSession(userId: string) {
  const { token, expires } = await createSession(getDb(), userId);
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires,
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function endSession() {
  const jar = await cookies();
  await destroySession(getDb(), jar.get(COOKIE)?.value);
  jar.delete(COOKIE);
}

/** Reject cross-site requests to JSON endpoints (server actions are origin-checked by Next). */
export async function assertSameOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (origin && host && new URL(origin).host !== host) throw new Error("Cross-origin request rejected");
}
