// Shared email sender for all Edge Functions: Gmail SMTP (app password).
// Secrets: GMAIL_USER, GMAIL_APP_PASSWORD  (npx supabase secrets set ...)
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

export interface MailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendMail({ to, subject, html, text }: MailInput): Promise<{ error: Error | null }> {
  const user = Deno.env.get("GMAIL_USER");
  const password = Deno.env.get("GMAIL_APP_PASSWORD");

  if (!user || !password) {
    return { error: new Error("GMAIL_USER / GMAIL_APP_PASSWORD not configured") };
  }

  const client = new SMTPClient({
    connection: {
      hostname: "smtp.gmail.com",
      port: 465,
      tls: true,
      auth: { username: user, password },
    },
  });

  try {
    await client.send({
      from: `CNAM <${user}>`,
      to,
      subject,
      content: text ?? subject,
      html,
    });
    return { error: null };
  } catch (error) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  } finally {
    try {
      await client.close();
    } catch {
      // connection already closed
    }
  }
}
