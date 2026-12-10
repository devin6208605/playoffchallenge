/** Sends mail through Resend when RESEND_API_KEY is set; otherwise logs (development). */
export async function sendEmail(to: string, subject: string, text: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.info(`[email:dev] To: ${to}\nSubject: ${subject}\n\n${text}`);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM ?? "Playoff Challenge <onboarding@resend.dev>", to, subject, text }),
  });
  if (!res.ok) console.error(`[email] send failed: ${res.status} ${await res.text()}`);
  return res.ok;
}

export function appUrl(): string {
  return (process.env.APP_URL ?? process.env.VERCEL_PROJECT_PRODUCTION_URL?.replace(/^/, "https://") ?? "http://localhost:3000").replace(/\/$/, "");
}
