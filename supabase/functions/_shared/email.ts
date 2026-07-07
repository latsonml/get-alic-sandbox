/**
 * Email sending behind a provider interface (spec: Resend-only for v1, but
 * structured so Gmail can be added later without touching call sites).
 * Reply-to is ALWAYS the user's own address — replies land in their inbox.
 */

export interface OutboundEmail {
  to: string;
  from: string;
  replyTo: string;
  subject: string;
  html: string;
  text?: string;
}

export interface EmailProvider {
  name: string;
  send(email: OutboundEmail): Promise<{ ok: boolean; messageId: string | null; error?: string }>;
}

export function createResendProvider(apiKey: string): EmailProvider {
  return {
    name: 'resend',
    async send(email) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          from: email.from,
          to: [email.to],
          reply_to: [email.replyTo],
          subject: email.subject,
          html: email.html,
          ...(email.text ? { text: email.text } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok) return { ok: false, messageId: null, error: json.message ?? `status ${res.status}` };
      return { ok: true, messageId: json.id ?? null };
    },
  };
}

/**
 * Per-org sender identity: verified custom domain when configured (org
 * settings, later phase), otherwise the shared fallback domain with the org
 * name as display name.
 */
export function senderFor(orgName: string, fallbackFrom: string): string {
  const cleanName = orgName.replace(/["<>]/g, '').trim() || 'Alic';
  // fallbackFrom is either "addr@domain" or a full "Name <addr@domain>"
  const match = fallbackFrom.match(/<?([^\s<>]+@[^\s<>]+)>?$/);
  const addr = match?.[1] ?? fallbackFrom;
  return `${cleanName} via Alic <${addr}>`;
}
