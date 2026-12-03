import { isLocalCareqCleanSupabase, isLocalDisposableSupabase } from "@/lib/supabase/public-env";

type MailpitSendResult = { ok: true } | { ok: false; error: string };

export function canUseLocalMailpit() {
  if (isLocalCareqCleanSupabase()) return true;
  if (!isLocalDisposableSupabase() || !process.env.MAILPIT_URL) return false;
  try {
    const url = new URL(process.env.MAILPIT_URL);
    return url.protocol === "http:" && url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

/**
 * Local-only delivery through Mailpit HTTP API (UI: http://127.0.0.1:54324).
 * Never used against hosted Supabase.
 */
export async function sendViaMailpit(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<MailpitSendResult> {
  if (!canUseLocalMailpit()) {
    return { ok: false, error: "Mailpit delivery is local-only" };
  }

  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: "noreply@careq.local", Name: "CareQ Local" },
        To: [{ Email: params.to }],
        Subject: params.subject,
        Text: params.text,
      }),
    });
    if (!res.ok) {
      return { ok: false, error: `Mailpit HTTP ${res.status}` };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Mailpit unreachable" };
  }
}

export async function findLatestMailpitMessageTo(email: string): Promise<{
  ID: string;
  Subject: string;
  Text?: string;
} | null> {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  const res = await fetch(`${base.replace(/\/$/, "")}/api/v1/search?query=to:${encodeURIComponent(email)}`);
  if (!res.ok) return null;
  const body = (await res.json()) as {
    messages?: Array<{ ID: string; Subject: string; Text?: string }>;
  };
  return body.messages?.[0] ?? null;
}

export async function readMailpitMessage(id: string): Promise<{ Text?: string; HTML?: string } | null> {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  const res = await fetch(`${base.replace(/\/$/, "")}/api/v1/message/${id}`);
  if (!res.ok) return null;
  return (await res.json()) as { Text?: string; HTML?: string };
}
