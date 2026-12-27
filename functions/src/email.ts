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
  /** Where replies go, when the email asks for one. */
  replyTo?: string;
}

/** The inbox people write to. Same as SUPPORT_EMAIL in the app's src/constants/contact.ts. */
const SUPPORT_EMAIL = 'info@youngmomins.com';

/** With an idempotencyKey, Resend sends a repeat within 24 hours only once. */
export async function sendEmail(params: EmailMessage, idempotencyKey?: string): Promise<void> {
  try {
    const resend = getResend();
    if (!resend) {
      await recordEmailResult({ ok: false, errorName: 'no_api_key' });
      return;
    }
    const { data, error, headers } = await resend.emails.send(
      {
        from: getFromEmail(),
        to: params.to,
        subject: params.subject,
        html: params.html,
        ...(params.replyTo ? { replyTo: params.replyTo } : {}),
      },
      idempotencyKey ? { idempotencyKey } : undefined
    );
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
 * A white card under an ilmTrack header: the name, then a title on the brand
 * colour. Tables and inline styles, because Outlook and Gmail drop much else,
 * and the name is text, so it shows when images are blocked. Colours are the
 * app's (src/constants/brand.json and theme.ts).
 */
const withHeader = (p: { title: string; body: string }) => `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${p.title}</title>
  </head>
  <body style="margin:0; padding:0; background-color:#f5f5fb;">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f5f5fb;">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:600px; background-color:#ffffff; border-radius:10px; overflow:hidden; font-family:Arial, Helvetica, sans-serif; color:#333333;">
            <tr>
              <td style="background-color:#e9e9f6; padding:16px 24px; font-size:18px; font-weight:700; letter-spacing:0.5px; color:#2c2e78;">ilmTrack</td>
            </tr>
            <tr>
              <td align="center" style="background-color:#2c2e78; padding:32px 24px; font-size:26px; font-weight:700; letter-spacing:0.5px; color:#ffffff;">${p.title}</td>
            </tr>
            <tr>
              <td style="padding:16px 24px 24px; font-size:15px; line-height:1.6;">${p.body}</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

const DOWNLOAD_LINKS = `
          <p>
            <a href="https://apps.apple.com/us/app/ilmtrack/id6758573901" style="color:#3b3e9e;">Download for iOS</a> &nbsp;|&nbsp;
            <a href="https://play.google.com/store/apps/details?id=com.danishmahboob.ilmtrack" style="color:#3b3e9e;">Download for Android</a>
          </p>`;

/**
 * The parent invite, from sendParentInviteEmail and importStudents alike.
 * A parent with an account (parentsWithAccounts) is only told to open the app,
 * which links the child at sign-in or on refresh; anyone else needs the app
 * and an account first. Names are escaped: they are typed by teachers, or come from an uploaded CSV.
 */
export function parentInviteEmail(p: {
  email: string;
  studentName: string;
  teacherName: string;
  hasAccount: boolean;
}): EmailMessage {
  const studentName = escapeHtml(p.studentName);
  const teacherName = escapeHtml(p.teacherName);
  const email = escapeHtml(p.email);
  const next = p.hasAccount
    ? `
          <p>Open the ilmTrack app to see ${studentName}'s homework and attendance. If you don't see them yet, pull down on the home screen to refresh.</p>`
    : `
          <p>ilmTrack lets you view your child's homework assignments and attendance records.</p>
          <p>To get started, download the ilmTrack app and sign up as a Parent with this email address (<strong>${email}</strong>).</p>${DOWNLOAD_LINKS}
          <p>Once you sign in, ${studentName}'s records will appear automatically.</p>`;
  return {
    to: p.email,
    subject: p.hasAccount
      ? `You've been added as a parent for ${p.studentName} on ilmTrack`
      : `You've been invited to view ${p.studentName}'s progress on ilmTrack`,
    html: withHeader({
      title: p.hasAccount ? "You've been added as a parent" : "You're invited to ilmTrack",
      body: `
          <p>Assalamu Alaikum,</p>
          <p>${teacherName} has added you as a parent/guardian for <strong>${studentName}</strong> on ilmTrack.</p>${next}
          <p>JazakAllah Khair,<br/>The ilmTrack Team</p>
        `,
    }),
  };
}

/**
 * The co-teacher invite, from sendTeacherInviteEmail. Someone with an account
 * is on the class already, so they are only told where to find it; anyone else
 * needs the app and an account first. Names are escaped: teachers type them.
 */
export function teacherInviteEmail(p: {
  email: string;
  className: string;
  ownerName: string;
  hasAccount: boolean;
}): EmailMessage {
  const className = escapeHtml(p.className);
  const ownerName = escapeHtml(p.ownerName);
  const email = escapeHtml(p.email);
  const intro = p.hasAccount
    ? `<p>You've been added to ${ownerName}'s class <strong>${className}</strong> on ilmTrack as a co-teacher.</p>`
    : `<p>${ownerName} has invited you to co-teach <strong>${className}</strong> on ilmTrack.</p>`;
  const next = p.hasAccount
    ? `
          <p>Open the ilmTrack app and you'll find it on your Classes tab.</p>`
    : `
          <p>To get started, download the ilmTrack app and sign up as a Teacher with this email address (<strong>${email}</strong>).</p>${DOWNLOAD_LINKS}
          <p>Once you sign in, the class will appear automatically.</p>`;
  return {
    to: p.email,
    subject: p.hasAccount
      ? `You've been added to "${p.className}" on ilmTrack`
      : `You've been invited to co-teach "${p.className}" on ilmTrack`,
    html: withHeader({
      title: p.hasAccount ? "You've been added to a class" : "You're invited to co-teach",
      body: `
          <p>Assalamu Alaikum,</p>
          ${intro}
          <p>As a co-teacher, you'll be able to view students, assign homework, and mark attendance for this class.</p>${next}
          <p>JazakAllah Khair,<br/>The ilmTrack Team</p>
        `,
    }),
  };
}

/** The note to ADMIN_EMAIL about a new teacher. Names are escaped: they type their own. */
export function newTeacherEmail(p: { to: string; name: string; email: string }): EmailMessage {
  return {
    to: p.to,
    subject: `New teacher signed up on ilmTrack: ${p.name}`,
    html: `
        <p>A new teacher account has been created on ilmTrack.</p>
        <ul>
          <li><strong>Name:</strong> ${escapeHtml(p.name)}</li>
          <li><strong>Email:</strong> ${escapeHtml(p.email)}</li>
        </ul>
        <p>No action is required. This is an informational notification.</p>
      `,
  };
}

/**
 * The welcome, from sendWelcomeEmail once an account's email is verified: what
 * ilmTrack is and what to do next. It is about the account they just made, so
 * keep it that way: news and promotions need their own opt-in. Keep the steps
 * true to the app's own (app/(auth)/how-it-works.tsx).
 */
export function welcomeEmail(p: { email: string; firstName?: string; role: 'teacher' | 'parent' }): EmailMessage {
  const firstName = escapeHtml((p.firstName ?? '').trim());
  const email = escapeHtml(p.email);
  const next =
    p.role === 'teacher'
      ? `
          <p><strong>To get started</strong></p>
          <ol>
            <li>Open the app and create your first class.</li>
            <li>Add your students with a parent's email. We'll email the parent an invite to join.</li>
            <li>Mark attendance and assign homework. Parents will see it in their app.</li>
          </ol>
          <p>If another teacher has already added you to their class, you'll find it on your Classes tab.</p>
          <p><strong>Are you part of a school or an organization?</strong></p>
          <ul>
            <li><strong>If your school is new to ilmTrack:</strong> reply to this email with its name, and we'll set it up for you. You'll then be able to manage all of its classes in one place, and use organization tools like timekeeping for your teachers.</li>
            <li><strong>If your school already uses ilmTrack:</strong> reply with the school's name. We'll check with its admin and help you get added.</li>
          </ul>`
      : `
          <p><strong>To see your child's records</strong></p>
          <ol>
            <li>Your child's teacher adds you to your child in ilmTrack, using this email address (<strong>${email}</strong>). If they already have, your child is in the app now.</li>
            <li>If you don't see your child yet, ask the teacher to add you with that same address. Then open the app and pull down on the home screen to refresh.</li>
            <li>Turn on notifications, so you know when new homework is assigned.</li>
          </ol>
          <p>If you teach or run a school and chose Parent by mistake, reply to this email and we'll help you sort it out.</p>`;
  return {
    to: p.email,
    replyTo: SUPPORT_EMAIL,
    subject: 'Welcome to ilmTrack',
    html: withHeader({
      title: 'Welcome to ilmTrack!',
      body: `
          <p>Assalamu Alaikum${firstName ? ` ${firstName}` : ''},</p>
          <p>Jazakallahu Khairan for signing up. Your ilmTrack ${p.role} account is ready.</p>
          <p>ilmTrack helps teachers at Islamic schools keep track of homework and attendance, and lets parents see how their child is doing.</p>${next}
          <p>If you have any questions, just reply to this email.</p>
          <p>JazakAllah Khair,<br/>The ilmTrack Team</p>
        `,
    }),
  };
}
