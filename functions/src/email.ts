/**
 * Email through Resend, shared by the triggers in index.ts and by
 * importStudents.
 *
 * Email is best-effort: a failure is logged and never fails the write that
 * caused it. Resend limits the whole team to 10 API requests a second, so
 * anything that sends many emails at once (importStudents) goes through
 * sendEmailBatch, which sends up to 100 emails per request.
 */
import { defineSecret } from 'firebase-functions/params';
import { Resend } from 'resend';
import { isMessageError, recordEmailResult } from './systemStatus';

// The Resend key lives in Secret Manager, not functions/.env: a plain env var is
// copied into every function's config, where it leaked through a committed
// firebase-debug.log. Only functions that list it in `secrets` can read it, and
// it reaches them as process.env.RESEND_API_KEY. Set it with
// `firebase functions:secrets:set RESEND_API_KEY`. The emulator runs on
// demo-ilmtrack, which has no Secret Manager, so the secret never loads there
// and functions/.env.local's blank value stands.
export const resendApiKey = defineSecret('RESEND_API_KEY');

/** Resend's most emails in one batch request. */
export const RESEND_BATCH_SIZE = 100;

// Resend client — initialised lazily so missing keys don't crash unrelated functions
export function getResend(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('RESEND_API_KEY not set — email sending disabled');
    return null;
  }
  return new Resend(apiKey);
}

export function getFromEmail(): string {
  return process.env.RESEND_FROM_EMAIL ?? 'noreply@ilmtrack.app';
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
}

export async function sendEmail(params: EmailMessage): Promise<void> {
  try {
    const resend = getResend();
    if (!resend) {
      await recordEmailResult({ ok: false, errorName: 'no_api_key' });
      return;
    }
    const { data, error, headers } = await resend.emails.send({
      from: getFromEmail(),
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
    await recordEmailResult({ ok: !error, errorName: error?.name, headers });
    if (error) {
      // A bad address is about this one email: a warning, so the error-log alert ignores it.
      (isMessageError(error.name) ? console.warn : console.error)('Email send failed (silent):', error);
      return;
    }
    console.log(`Email sent: ${data?.id}`);
  } catch (error) {
    // Silently fail — email is best-effort and free tier limits apply
    console.error('Email send failed (silent):', error);
    await recordEmailResult({ ok: false, errorName: 'exception' });
  }
}

export interface BatchResult {
  sent: number;
  failed: number;
  /** No Resend key: nothing was attempted (the emulator, or a missing secret). */
  disabled: boolean;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sends many emails in as few requests as Resend allows, one request at a
 * time. A request refused for going too fast is retried after a pause; the
 * idempotency key makes that retry safe, so nobody is emailed twice. One bad
 * address fails only its own email (permissive validation), not the batch.
 *
 * Never throws: returns how many were accepted and how many were not.
 */
export async function sendEmailBatch(messages: EmailMessage[], idempotencyKey: string): Promise<BatchResult> {
  if (messages.length === 0) return { sent: 0, failed: 0, disabled: false };
  const resend = getResend();
  if (!resend) {
    await recordEmailResult({ ok: false, errorName: 'no_api_key' });
    return { sent: 0, failed: messages.length, disabled: true };
  }

  let sent = 0;
  let failed = 0;
  for (let start = 0; start < messages.length; start += RESEND_BATCH_SIZE) {
    const chunk = messages.slice(start, start + RESEND_BATCH_SIZE);
    const payload = chunk.map((m) => ({ from: getFromEmail(), ...m }));
    const options = { batchValidation: 'permissive' as const, idempotencyKey: `${idempotencyKey}-${start}` };

    let done = false;
    let lastError = 'exception';
    for (let attempt = 0; attempt < 3 && !done; attempt++) {
      if (attempt > 0) await wait(1000 * 2 ** attempt);
      try {
        const { data, error, headers } = await resend.batch.send(payload, options);
        if (error) {
          console.error('Batch email failed:', error);
          lastError = error.name;
          if (error.name === 'rate_limit_exceeded' || error.name === 'concurrent_idempotent_requests') continue;
          break;
        }
        const errors = data?.errors ?? [];
        // Refused addresses: warnings, so the error-log alert ignores them.
        for (const e of errors) console.warn(`Batch email to ${chunk[e.index]?.to} failed: ${e.message}`);
        sent += chunk.length - errors.length;
        failed += errors.length;
        done = true;
        // Refused addresses are about those messages, not about sending: still a success.
        await recordEmailResult({ ok: true, headers });
      } catch (error) {
        console.error('Batch email failed:', error);
        lastError = 'exception';
      }
    }
    if (!done) {
      failed += chunk.length;
      await recordEmailResult({ ok: false, errorName: lastError });
    }
  }
  console.log(`Batch email: ${sent} sent, ${failed} failed`);
  return { sent, failed, disabled: false };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/**
 * The parent invite, from sendParentInviteEmail and importStudents alike.
 * Names are escaped: they are typed by teachers, or come from an uploaded CSV.
 */
export function parentInviteEmail(p: { email: string; studentName: string; teacherName: string }): EmailMessage {
  const studentName = escapeHtml(p.studentName);
  const teacherName = escapeHtml(p.teacherName);
  const email = escapeHtml(p.email);
  return {
    to: p.email,
    subject: `You've been invited to view ${p.studentName}'s progress on ilmTrack`,
    html: `
          <p>Assalamu Alaikum,</p>
          <p>${teacherName} has added you as a parent/guardian for <strong>${studentName}</strong> on ilmTrack.</p>
          <p>ilmTrack lets you view your child's homework assignments and attendance records.</p>
          <p>To get started, download the ilmTrack app and sign up with this email address (<strong>${email}</strong>).</p>
          <p>
            <a href="https://apps.apple.com/us/app/ilmtrack/id6758573901">Download for iOS</a> &nbsp;|&nbsp;
            <a href="https://play.google.com/store/apps/details?id=com.danishmahboob.ilmtrack">Download for Android</a>
          </p>
          <p>Once you sign in, ${studentName}'s records will appear automatically.</p>
          <br/>
          <p>JazakAllah Khair,<br/>The ilmTrack Team</p>
        `,
  };
}
