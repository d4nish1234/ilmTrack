/**
 * What the health check knows, recorded as things happen: the outcome of
 * every email and push send, and each run of the scheduled job.
 *
 *   system/email   last success / failure, failures in a row, Resend's quota counts
 *   system/push    the same for Expo push, plus how many phones the last send reached,
 *                  and the delivery receipts for it (checked by health.ts ~15 min later)
 *   system/jobs    { closeFinishedShifts: { lastRunAt } }
 *
 * Admin SDK only: firestore.rules gives clients no access to `system`.
 *
 * Recording is best-effort. It never throws, so a write here can never fail
 * the email, push or job it describes. It logs a warning, not an error,
 * because the error-log alert would otherwise email about the recorder.
 */
import { logger } from 'firebase-functions';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';

const systemDoc = (id: 'email' | 'push' | 'jobs') => getFirestore().collection('system').doc(id);

/**
 * Errors about one message (a mistyped address, a bad field), not about
 * sending in general: not recorded, so one typo doesn't raise a warning.
 */
const MESSAGE_ERRORS = [
  'validation_error',
  'invalid_parameter',
  'missing_required_field',
  'invalid_attachment',
  'invalid_idempotent_request', // a repeat of an email already sent, with other content
];

/** An error about one message. Log it as a warning, so the error-log alert stays quiet. */
export const isMessageError = (name: string | undefined) => MESSAGE_ERRORS.includes(name ?? '');

/** The local emulator: no Resend key there is deliberate, not a fault. */
const inEmulator = () => process.env.FUNCTIONS_EMULATOR === 'true';

/** Most receipt ids kept from one send. */
const MAX_RECEIPT_IDS = 300;

/** Resend's x-resend-daily-quota / x-resend-monthly-quota: emails used so far. */
function quotaHeader(headers: Record<string, string> | null | undefined, name: string): number | undefined {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name);
  const value = key === undefined ? NaN : parseInt(headers[key], 10);
  return Number.isFinite(value) ? value : undefined;
}

export async function recordEmailResult(r: {
  ok: boolean;
  errorName?: string;
  headers?: Record<string, string> | null;
}): Promise<void> {
  try {
    if (!r.ok && isMessageError(r.errorName)) return;
    if (!r.ok && r.errorName === 'no_api_key' && inEmulator()) return;
    const now = Timestamp.now();
    const update: Record<string, unknown> = r.ok
      ? { lastSuccessAt: now, consecutiveFailures: 0 }
      : { lastFailureAt: now, lastErrorName: r.errorName ?? 'unknown', consecutiveFailures: FieldValue.increment(1) };

    const daily = quotaHeader(r.headers, 'x-resend-daily-quota');
    const monthly = quotaHeader(r.headers, 'x-resend-monthly-quota');
    if (daily !== undefined || monthly !== undefined) {
      // Both are set or removed together, so a number never outlives its reading.
      update.quotaReadAt = now;
      update.dailyUsed = daily ?? FieldValue.delete();
      update.monthlyUsed = monthly ?? FieldValue.delete();
      // Structured fields, for the log-based metric that charts emails per day.
      logger.info('email quota', { emailDailyUsed: daily, emailMonthlyUsed: monthly });
    }
    await systemDoc('email').set(update, { merge: true });
  } catch (error) {
    logger.warn('Could not record email status', error);
  }
}

export async function recordPushResult(r: {
  ok: boolean;
  errorName?: string;
  tickets?: number;
  ticketErrors?: number;
  /** Ids of the accepted messages, whose delivery receipts health.ts checks later. */
  receiptIds?: string[];
}): Promise<void> {
  try {
    const now = Timestamp.now();
    const ids = (r.receiptIds ?? []).slice(0, MAX_RECEIPT_IDS);
    const update = r.ok
      ? {
          lastSuccessAt: now,
          consecutiveFailures: 0,
          lastTickets: r.tickets ?? 0,
          lastTicketErrors: r.ticketErrors ?? 0,
          // Only the latest send's receipts are checked; a newer send replaces them.
          lastReceiptIds: ids.length > 0 ? ids : FieldValue.delete(),
        }
      : { lastFailureAt: now, lastErrorName: r.errorName ?? 'unknown', consecutiveFailures: FieldValue.increment(1) };
    await systemDoc('push').set(update, { merge: true });
  } catch (error) {
    logger.warn('Could not record push status', error);
  }
}

/**
 * What Apple and Google said about the latest send, from Expo's receipts.
 * Clears the ids, so they are checked once.
 */
export async function recordPushReceipts(r: { receipts: number; errors: number; worstError?: string }): Promise<void> {
  try {
    await systemDoc('push').set(
      {
        receiptsCheckedAt: Timestamp.now(),
        lastReceipts: r.receipts,
        lastReceiptErrors: r.errors,
        lastReceiptError: r.worstError ?? FieldValue.delete(),
        lastReceiptIds: FieldValue.delete(),
      },
      { merge: true }
    );
  } catch (error) {
    logger.warn('Could not record push receipts', error);
  }
}

/** Called at the end of a successful run, so a crashing job goes stale. */
export async function recordJobRun(job: 'closeFinishedShifts'): Promise<void> {
  try {
    await systemDoc('jobs').set({ [job]: { lastRunAt: Timestamp.now() } }, { merge: true });
  } catch (error) {
    logger.warn('Could not record job run', error);
  }
}
