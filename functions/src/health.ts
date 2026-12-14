/**
 * GET /health — is ilmTrack working? Public, for an uptime monitor.
 *
 *   { "status": "ok" | "warn" | "fail",
 *     "checks": { "database", "email", "push", "jobs" },   each ok / warn / fail / unknown
 *     "checkedAt": "…" }
 *
 * HTTP 503 when the status is fail, 200 otherwise. It shows a level per part
 * and nothing else: no counts, no error text, no ids. The numbers behind it
 * are in Firestore (`system/*`, see systemStatus.ts) for the console's health
 * page, and in the logs for charts. The rules are in healthCore.ts;
 * docs/monitoring.md explains each fail and how to set up the alerts.
 *
 * Cheap however often it is called: the answer is worked out at most once a
 * minute (three small document reads) and served from memory in between,
 * and Resend is asked about the key at most every 10 minutes. One instance
 * at most, so a flood of calls costs only invocations.
 *
 * It also finishes one piece of recording: about 15 minutes after a homework
 * push, Expo has Apple's and Google's answers ("receipts"), and the next
 * refresh fetches them once and records the result. No extra scheduled job.
 */
import { onRequest } from 'firebase-functions/v2/https';
import { Expo } from 'expo-server-sdk';
import { getFirestore } from 'firebase-admin/firestore';
import type { Timestamp } from 'firebase-admin/firestore';
import { getFromEmail, getResend, resendApiKey } from './email';
import { buildReport, RECEIPT_FAIL_ERRORS, type EmailState, type HealthReport, type KeyCheck, type PushState } from './healthCore';
import { recordPushReceipts } from './systemStatus';

const REPORT_TTL_MS = 60 * 1000;
const KEY_CHECK_TTL_MS = 10 * 60 * 1000;
/** Expo has receipts about 15 minutes after a send, and keeps them for 24 hours. */
const RECEIPT_DELAY_MS = 15 * 60 * 1000;
const RECEIPT_EXPIRY_MS = 23 * 60 * 60 * 1000;

const ms = (t: unknown) => (t && typeof (t as Timestamp).toMillis === 'function' ? (t as Timestamp).toMillis() : undefined);

/** The sending domain, from an address like `info@x.com` or `Name <info@x.com>`. */
export function domainOf(from: string): string | undefined {
  return from.match(/@([^>\s]+)/)?.[1]?.toLowerCase();
}

/** Asks Resend whether the key works and the sending domain is verified. */
export async function checkResendKey(): Promise<KeyCheck> {
  const resend = getResend();
  // The local emulator has no key on purpose (functions/.env.local).
  if (!resend) return { result: process.env.FUNCTIONS_EMULATOR === 'true' ? 'unknown' : 'disabled' };
  try {
    const { data, error } = await resend.domains.list();
    if (error) {
      // A "Sending access" key may not list domains, but this answer proves it is valid.
      if (error.name === 'restricted_api_key') return { result: 'ok' };
      if (error.name === 'invalid_api_key' || error.name === 'missing_api_key' || error.statusCode === 401) {
        return { result: 'rejected', errorName: error.name };
      }
      return { result: 'unknown' };
    }
    const domain = domainOf(getFromEmail());
    const found = data?.data.find((d) => d.name.toLowerCase() === domain);
    // Not listed (a name that doesn't match exactly, or a later page of
    // domains), or Resend's own DNS check hiccuped: say nothing rather than
    // raise a false alarm. If sending really is broken, failed sends show it.
    if (!found || found.status === 'temporary_failure') return { result: 'unknown' };
    if (found.status !== 'verified') return { result: 'domain_unverified' };
    return { result: 'ok' };
  } catch {
    return { result: 'unknown' };
  }
}

/**
 * Fetches the receipts for the latest push, once they are due, and records
 * them. Returns what was recorded, or null when there was nothing to check.
 */
export async function checkPushReceipts(
  ids: unknown,
  sentAt: number | undefined,
  now: number,
  expo: Pick<Expo, 'chunkPushNotificationReceiptIds' | 'getPushNotificationReceiptsAsync'> = new Expo()
): Promise<Pick<PushState, 'receiptsCheckedAt' | 'lastReceipts' | 'lastReceiptErrors' | 'lastReceiptError'> | null> {
  if (!Array.isArray(ids) || ids.length === 0 || sentAt === undefined) return null;
  if (now - sentAt < RECEIPT_DELAY_MS) return null;
  let receipts = 0;
  let errors = 0;
  let worstError: string | undefined;
  if (now - sentAt < RECEIPT_EXPIRY_MS) {
    try {
      for (const chunk of expo.chunkPushNotificationReceiptIds(ids as string[])) {
        const found = await expo.getPushNotificationReceiptsAsync(chunk);
        for (const receipt of Object.values(found)) {
          receipts++;
          if (receipt.status !== 'error') continue;
          errors++;
          const name = receipt.details?.error ?? 'unknown';
          if (!worstError || RECEIPT_FAIL_ERRORS.includes(name)) worstError = name;
        }
      }
    } catch (error) {
      console.warn('Could not fetch push receipts; will try again:', error);
      return null;
    }
  }
  await recordPushReceipts({ receipts, errors, worstError });
  return { receiptsCheckedAt: now, lastReceipts: receipts, lastReceiptErrors: errors, lastReceiptError: worstError };
}

let keyCache: { at: number; check: KeyCheck } | null = null;
let reportCache: { at: number; report: HealthReport } | null = null;
let inFlight: Promise<HealthReport> | null = null;

/** For tests: forget the cached answers. */
export function resetHealthCache(): void {
  keyCache = null;
  reportCache = null;
  inFlight = null;
}

async function keyCheck(now: number): Promise<KeyCheck> {
  if (!keyCache || now - keyCache.at >= KEY_CHECK_TTL_MS) keyCache = { at: now, check: await checkResendKey() };
  return keyCache.check;
}

async function computeReport(now: number): Promise<HealthReport> {
  let docs;
  try {
    const col = getFirestore().collection('system');
    docs = await getFirestore().getAll(col.doc('email'), col.doc('push'), col.doc('jobs'));
  } catch (error) {
    console.error('Health check could not read Firestore:', error);
    return buildReport('database_unreadable', now);
  }
  const [email, push, jobs] = docs.map((d) => d.data() ?? {});
  const receipts = await checkPushReceipts(push.lastReceiptIds, ms(push.lastSuccessAt), now);
  return buildReport(
    {
      email: {
        lastSuccessAt: ms(email.lastSuccessAt),
        lastFailureAt: ms(email.lastFailureAt),
        lastErrorName: email.lastErrorName,
        consecutiveFailures: email.consecutiveFailures,
        dailyUsed: email.dailyUsed,
        monthlyUsed: email.monthlyUsed,
        quotaReadAt: ms(email.quotaReadAt),
      } satisfies EmailState,
      push: {
        lastSuccessAt: ms(push.lastSuccessAt),
        lastFailureAt: ms(push.lastFailureAt),
        lastErrorName: push.lastErrorName,
        consecutiveFailures: push.consecutiveFailures,
        lastTickets: push.lastTickets,
        lastTicketErrors: push.lastTicketErrors,
        receiptsCheckedAt: ms(push.receiptsCheckedAt),
        lastReceipts: push.lastReceipts,
        lastReceiptErrors: push.lastReceiptErrors,
        lastReceiptError: push.lastReceiptError,
        ...receipts,
      } satisfies PushState,
      jobRunAt: ms(jobs.closeFinishedShifts?.lastRunAt),
      key: await keyCheck(now),
    },
    now
  );
}

/** The current report, worked out at most once a minute, once at a time. */
export async function getHealthReport(): Promise<HealthReport> {
  const now = Date.now();
  if (reportCache && now - reportCache.at < REPORT_TTL_MS) return reportCache.report;
  if (!inFlight) {
    inFlight = computeReport(now)
      .then((report) => {
        reportCache = { at: now, report };
        return report;
      })
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

export const health = onRequest(
  { region: 'us-central1', maxInstances: 1, secrets: [resendApiKey] },
  async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).set('Allow', 'GET, HEAD').end();
      return;
    }
    const report = await getHealthReport();
    res.set('Cache-Control', 'no-store');
    res.status(report.status === 'fail' ? 503 : 200).json(report);
  }
);
