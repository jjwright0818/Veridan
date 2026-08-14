import { Resend } from 'resend';

// First real outbound-email infrastructure in this codebase (checked for
// existing RESEND/SENDGRID/POSTMARK/SMTP/AWS_SES-style env vars and
// imports first — genuinely nothing existed before this). Built for the
// student-safety distress-flag feature (src/lib/chat/distress.ts), but
// deliberately generic — a reusable `sendSupportEmail` helper, not a
// one-off inline call, since future features will want the same "notify
// whoever owns this + always CC the founder" pattern. This is its only
// caller today; keep that convention here, in one place, rather than
// letting each future caller reimplement its own recipient list.
//
// Requires a real RESEND_API_KEY (see .env.example) to actually send —
// without one, this logs and no-ops rather than throwing, since a missing
// API key must never turn an already-important safety flag into a 500 for
// the student whose message triggered it (the flag is still written to
// distress_flags regardless — see src/lib/chat/distress.ts — this only
// gates the notification, not the record).
const SUPPORT_EMAIL = 'veridanmain@gmail.com';
const FOUNDER_EMAIL = 'jjwright0818@gmail.com';

export interface SendSupportEmailInput {
  // Primary recipient(s) for this specific alert (e.g. the class's
  // teacher). SUPPORT_EMAIL and FOUNDER_EMAIL are always appended
  // automatically — callers never need to (and shouldn't) list them.
  to: string[];
  subject: string;
  // Plain text body — kept deliberately simple (no HTML templating) since
  // every caller so far is an internal alert, not a marketing/branded
  // email.
  body: string;
}

// Fire this and forget from the caller's perspective — internally this
// never throws; a send failure is logged server-side and swallowed, same
// fire-and-forget-on-failure posture as logTurnTrace/logLlmUsage
// elsewhere in this codebase, so an email provider outage can never turn
// a real, already-detected safety concern into a failed request. The
// caller is still responsible for making sure the underlying event (e.g.
// the distress_flags row) is durably recorded regardless of whether this
// succeeds.
export async function sendSupportEmail({ to, subject, body }: SendSupportEmailInput): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error('[email] RESEND_API_KEY not set — cannot send support email', { subject, to });
    return;
  }

  const recipients = [...new Set([...to, SUPPORT_EMAIL, FOUNDER_EMAIL])];
  // Resend requires the from address's domain to be verified in the
  // Resend account (or the sandbox onboarding@resend.dev address, which
  // only delivers to the account owner's own verified email) — see
  // .env.example's RESEND_FROM_EMAIL comment.
  const from = process.env.RESEND_FROM_EMAIL || 'Veridan Alerts <onboarding@resend.dev>';

  try {
    const resend = new Resend(apiKey);
    const { error } = await resend.emails.send({ from, to: recipients, subject, text: body });
    if (error) {
      console.error('[email] Resend API returned an error', { subject, to: recipients, error });
    }
  } catch (err) {
    console.error('[email] failed to send support email', { subject, to: recipients, error: err });
  }
}
