import Link from "next/link";
import { ActionForm, Field } from "@/components/form";
import { loginAction } from "@/app/actions/auth";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="panel p-5">
      <h1 className="mb-4 text-2xl font-extrabold">Sign in</h1>
      {sp.reset && <p className="mb-3 text-sm text-ok">Password updated. Sign in with your new password.</p>}
      <ActionForm action={loginAction} submit="Sign in">
        <input type="hidden" name="next" value={sp.next ?? "/lineup"} />
        <Field label="Email"><input className="input" name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password"><input className="input" name="password" type="password" autoComplete="current-password" required /></Field>
      </ActionForm>
      <div className="mt-4 flex justify-between text-sm">
        <Link href={`/signup${sp.next ? `?next=${encodeURIComponent(sp.next)}` : ""}`} className="text-accent hover:underline">Create an account</Link>
        <Link href="/forgot" className="text-muted hover:text-ink">Forgot password?</Link>
      </div>
    </div>
  );
}
