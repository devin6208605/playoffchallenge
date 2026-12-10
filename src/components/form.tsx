"use client";
import { useActionState } from "react";
import { useFormStatus } from "react-dom";

type State = { error?: string; ok?: string } | undefined;

export function ActionForm({
  action, children, submit, className = "space-y-3",
}: { action: (s: State, fd: FormData) => Promise<State>; children: React.ReactNode; submit: string; className?: string }) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <form action={formAction} className={className}>
      {children}
      {state?.error && <p role="alert" className="rounded-[3px] border border-bad/50 bg-bad/10 px-3 py-2 text-sm text-bad">{state.error}</p>}
      {state?.ok && <p role="status" className="rounded-[3px] border border-ok/50 bg-ok/10 px-3 py-2 text-sm text-ok">{state.ok}</p>}
      <Submit label={submit} />
    </form>
  );
}

export function Submit({ label, className = "btn-primary w-full" }: { label: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} className={className}>{pending ? "Working…" : label}</button>;
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-dim">{hint}</span>}
    </label>
  );
}
