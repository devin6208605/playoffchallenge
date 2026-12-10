import { ActionForm, Field } from "@/components/form";
import { resetAction } from "@/app/actions/auth";

export const metadata = { title: "Choose a new password" };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="panel p-5">
      <h1 className="mb-4 text-2xl font-extrabold">Choose a new password</h1>
      <ActionForm action={resetAction} submit="Update password">
        <input type="hidden" name="token" value={token} />
        <Field label="New password"><input className="input" name="password" type="password" minLength={8} required autoComplete="new-password" /></Field>
        <Field label="Confirm"><input className="input" name="confirm" type="password" minLength={8} required autoComplete="new-password" /></Field>
      </ActionForm>
    </div>
  );
}
