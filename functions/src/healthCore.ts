/**
 * The health check's rules: what counts as ok, warn and fail for each part
 * of the system. Pure, so every rule is tested without the emulator
 * (tests/healthCore.test.ts). health.ts gathers the inputs and serves the
 * result.
 *
 *   fail  something is broken now and needs fixing
 *   warn  it still works, but needs attention soon
 *
 * Times are epoch milliseconds. Resend's quotas reset at midnight UTC (daily)
 * and per calendar month, so "today" and "this month" are UTC here.
 */

export type Level = 'ok' | 'warn' | 'fail';
/** A part the check could not look at (the database was unreadable). */
export type CheckLevel = Level | 'unknown';

export const HEALTH_LIMITS = {
  /** Resend's free plan. */
  emailDaily: 100,
  emailMonthly: 3000,
  emailDailyWarn: 80,
  emailMonthlyWarn: 2400,
  /** This many failed sends in a row is a fail, not a blip. */
  failuresInARow: 3,
  /** A failure older than this no longer counts. */
  recentMs: 24 * 60 * 60 * 1000,
  /** closeFinishedShiftsJob runs every 5 minutes. */
  jobWarnMs: 15 * 60 * 1000,
  jobFailMs: 60 * 60 * 1000,
};

/** What sendEmail and sendEmailBatch record (systemStatus.ts), as ms. */
export interface EmailState {
  lastSuccessAt?: number;
  lastFailureAt?: number;
  lastErrorName?: string;
  consecutiveFailures?: number;
  /** Resend's own counts, from its x-resend-*-quota headers, read at quotaReadAt. */
  dailyUsed?: number;
  monthlyUsed?: number;
  quotaReadAt?: number;
}

/** What notifyParentsOnHomework records, as ms. */
export interface PushState {
  lastSuccessAt?: number;
  lastFailureAt?: number;
  lastErrorName?: string;
  consecutiveFailures?: number;
  /** The last send that reached Expo: phones sent to, and how many Expo refused. */
  lastTickets?: number;
  lastTicketErrors?: number;
  /** Delivery receipts for that send, checked about 15 minutes after it. */
  receiptsCheckedAt?: number;
  lastReceipts?: number;
  lastReceiptErrors?: number;
  /** The most serious receipt error, if any. */
  lastReceiptError?: string;
}

/**
 * Receipt errors that mean push itself is set up wrong (credentials,
 * project): every parent misses every notification. Others, like
 * DeviceNotRegistered (an uninstalled app), are one phone's problem.
 */
export const RECEIPT_FAIL_ERRORS = ['InvalidCredentials', 'DeveloperError'];

/**
 * The health check asks Resend about the key itself (at most every 10
 * minutes), so a revoked key shows up even on a day nothing is sent.
 */
export type KeyCheck =
  | { result: 'ok' }
  | { result: 'rejected'; errorName: string }
  | { result: 'domain_unverified' }
  | { result: 'disabled' } // no key at all: the secret is missing
  | { result: 'unknown' }; // Resend didn't answer; says nothing either way

/** Errors that mean the key itself is bad. A good key check clears them. */
export const KEY_ERRORS = ['invalid_api_key', 'missing_api_key', 'no_api_key'];

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const utcMonth = (ms: number) => new Date(ms).toISOString().slice(0, 7);
const isRecent = (at: number | undefined, now: number) => at !== undefined && now - at < HEALTH_LIMITS.recentMs;

const worst = (levels: Level[]): Level =>
  levels.includes('fail') ? 'fail' : levels.includes('warn') ? 'warn' : 'ok';

export function evaluateEmail(s: EmailState = {}, key: KeyCheck, now: number): Level {
  const levels: Level[] = [];

  if (key.result === 'rejected' || key.result === 'domain_unverified' || key.result === 'disabled') levels.push('fail');

  // Quota, from Resend's own counts, when read today / this month.
  if (s.quotaReadAt !== undefined) {
    if (s.dailyUsed !== undefined && utcDay(s.quotaReadAt) === utcDay(now)) {
      if (s.dailyUsed >= HEALTH_LIMITS.emailDaily) levels.push('fail');
      else if (s.dailyUsed >= HEALTH_LIMITS.emailDailyWarn) levels.push('warn');
    }
    if (s.monthlyUsed !== undefined && utcMonth(s.quotaReadAt) === utcMonth(now)) {
      if (s.monthlyUsed >= HEALTH_LIMITS.emailMonthly) levels.push('fail');
      else if (s.monthlyUsed >= HEALTH_LIMITS.emailMonthlyWarn) levels.push('warn');
    }
  }

  // Failed sends. A key error is over once the key checks out again (rotated),
  // without waiting for the next email to prove it.
  const keyFixed = key.result === 'ok' && KEY_ERRORS.includes(s.lastErrorName ?? '');
  const failedLast = s.lastFailureAt !== undefined && (s.lastSuccessAt ?? 0) < s.lastFailureAt;
  if (!keyFixed && isRecent(s.lastFailureAt, now)) {
    const quotaHitToday =
      failedLast && s.lastErrorName === 'daily_quota_exceeded' && utcDay(s.lastFailureAt!) === utcDay(now);
    const quotaHitThisMonth =
      failedLast && s.lastErrorName === 'monthly_quota_exceeded' && utcMonth(s.lastFailureAt!) === utcMonth(now);
    if (quotaHitToday || quotaHitThisMonth) levels.push('fail');
    else if ((s.consecutiveFailures ?? 0) >= HEALTH_LIMITS.failuresInARow) levels.push('fail');
    else levels.push('warn');
  }

  return worst(levels);
}

export function evaluatePush(s: PushState = {}, now: number): Level {
  const levels: Level[] = [];
  if (isRecent(s.lastFailureAt, now)) {
    levels.push((s.consecutiveFailures ?? 0) >= HEALTH_LIMITS.failuresInARow ? 'fail' : 'warn');
  }
  // Most phones refused: more than the usual few parents who deleted the app.
  const tickets = s.lastTickets ?? 0;
  if (isRecent(s.lastSuccessAt, now) && tickets >= 2 && (s.lastTicketErrors ?? 0) * 2 > tickets) {
    levels.push('warn');
  }
  // Delivery, from Apple and Google, via Expo's receipts.
  if (isRecent(s.receiptsCheckedAt, now)) {
    const receipts = s.lastReceipts ?? 0;
    if (RECEIPT_FAIL_ERRORS.includes(s.lastReceiptError ?? '')) levels.push('fail');
    else if (receipts >= 2 && (s.lastReceiptErrors ?? 0) * 2 > receipts) levels.push('warn');
  }
  return worst(levels);
}

/** A scheduled job, from when it last finished a run. Never ran: warn. */
export function evaluateJob(lastRunAt: number | undefined, now: number): Level {
  if (lastRunAt === undefined) return 'warn';
  const age = now - lastRunAt;
  if (age > HEALTH_LIMITS.jobFailMs) return 'fail';
  if (age > HEALTH_LIMITS.jobWarnMs) return 'warn';
  return 'ok';
}

export interface HealthReport {
  status: Level;
  checks: { database: CheckLevel; email: CheckLevel; push: CheckLevel; jobs: CheckLevel };
  checkedAt: string;
}

/** The public answer: one level per part, nothing else. */
export function buildReport(
  input: { email?: EmailState; push?: PushState; jobRunAt?: number; key: KeyCheck } | 'database_unreadable',
  now: number
): HealthReport {
  const checkedAt = new Date(now).toISOString();
  if (input === 'database_unreadable') {
    return { status: 'fail', checks: { database: 'fail', email: 'unknown', push: 'unknown', jobs: 'unknown' }, checkedAt };
  }
  const checks = {
    database: 'ok' as const,
    email: evaluateEmail(input.email, input.key, now),
    push: evaluatePush(input.push, now),
    jobs: evaluateJob(input.jobRunAt, now),
  };
  return { status: worst([checks.email, checks.push, checks.jobs]), checks, checkedAt };
}
