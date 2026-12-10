import Link from "next/link";
import { ActionForm, Field } from "@/components/form";
import { signupAction } from "@/app/actions/auth";

export const metadata = { title: "Create account" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="panel p-5">
      <h1 className="mb-4 text-2xl font-extrabold">Create account</h1>
      <ActionForm action={signupAction} submit="Create account">
        <input type="hidden" name="next" value={sp.next ?? "/lineup"} />
        <Field label="Display name" hint="Shown on leaderboards"><input className="input" name="displayName" required minLength={2} maxLength={40} autoComplete="nickname" /></Field>
        <Field label="Email"><input className="input" name="email" type="email" autoComplete="email" required /></Field>
        <Field label="Password" hint="At least 8 characters"><input className="input" name="password" type="password" autoComplete="new-password" required minLength={8} /></Field>
      </ActionForm>
      <p className="mt-4 text-sm text-muted">Already playing? <Link href="/login" className="text-accent hover:underline">Sign in</Link></p>
    </div>
  );
}
