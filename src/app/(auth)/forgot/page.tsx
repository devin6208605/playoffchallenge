import { ActionForm, Field } from "@/components/form";
import { forgotAction } from "@/app/actions/auth";

export const metadata = { title: "Reset password" };

export default function ForgotPage() {
  return (
    <div className="panel p-5">
      <h1 className="mb-1 text-2xl font-extrabold">Reset password</h1>
      <p className="mb-4 text-sm text-muted">We&apos;ll email you a link that works for one hour.</p>
      <ActionForm action={forgotAction} submit="Send reset link">
        <Field label="Email"><input className="input" name="email" type="email" required autoComplete="email" /></Field>
      </ActionForm>
    </div>
  );
}
