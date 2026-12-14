/**
 * The health check's ok / warn / fail rules (healthCore.ts). Pure, no emulator.
 */
import { describe, expect, it } from 'vitest';
import { buildReport, evaluateEmail, evaluateJob, evaluatePush, type KeyCheck } from '../src/healthCore';

const NOW = Date.parse('2026-12-14T15:00:00Z');
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const ok: KeyCheck = { result: 'ok' };
const unknown: KeyCheck = { result: 'unknown' };

describe('evaluateEmail', () => {
  it('is ok with nothing recorded and a good key', () => {
    expect(evaluateEmail({}, ok, NOW)).toBe('ok');
    expect(evaluateEmail(undefined, unknown, NOW)).toBe('ok');
  });

  it('fails on a rejected key, an unverified domain or a missing key', () => {
    expect(evaluateEmail({}, { result: 'rejected', errorName: 'invalid_api_key' }, NOW)).toBe('fail');
    expect(evaluateEmail({}, { result: 'domain_unverified' }, NOW)).toBe('fail');
    expect(evaluateEmail({}, { result: 'disabled' }, NOW)).toBe('fail');
  });

  it('warns at 80 today and fails at 100, counting only today (UTC)', () => {
    const at = NOW - HOUR;
    expect(evaluateEmail({ dailyUsed: 79, quotaReadAt: at }, ok, NOW)).toBe('ok');
    expect(evaluateEmail({ dailyUsed: 80, quotaReadAt: at }, ok, NOW)).toBe('warn');
    expect(evaluateEmail({ dailyUsed: 100, quotaReadAt: at }, ok, NOW)).toBe('fail');
    // Read yesterday: the daily count has reset since.
    expect(evaluateEmail({ dailyUsed: 100, quotaReadAt: Date.parse('2026-12-13T23:59:00Z') }, ok, NOW)).toBe('ok');
  });

  it('warns at 2,400 this month and fails at 3,000, counting only this month', () => {
    const at = NOW - HOUR;
    expect(evaluateEmail({ monthlyUsed: 2400, quotaReadAt: at }, ok, NOW)).toBe('warn');
    expect(evaluateEmail({ monthlyUsed: 3000, quotaReadAt: at }, ok, NOW)).toBe('fail');
    expect(evaluateEmail({ monthlyUsed: 3000, quotaReadAt: Date.parse('2026-11-30T12:00:00Z') }, ok, NOW)).toBe('ok');
  });

  it('warns on a recent failure, fails on three in a row, forgets after 24 hours', () => {
    expect(evaluateEmail({ lastFailureAt: NOW - HOUR, lastErrorName: 'internal_server_error', consecutiveFailures: 1 }, ok, NOW)).toBe('warn');
    expect(evaluateEmail({ lastFailureAt: NOW - HOUR, lastErrorName: 'internal_server_error', consecutiveFailures: 3 }, ok, NOW)).toBe('fail');
    expect(evaluateEmail({ lastFailureAt: NOW - 25 * HOUR, consecutiveFailures: 5 }, ok, NOW)).toBe('ok');
  });

  it('still warns when a failure was followed by a success the same day', () => {
    expect(
      evaluateEmail({ lastFailureAt: NOW - 2 * HOUR, lastSuccessAt: NOW - HOUR, consecutiveFailures: 0, lastErrorName: 'exception' }, ok, NOW)
    ).toBe('warn');
  });

  it('fails until midnight UTC once Resend says the daily quota is used up', () => {
    const s = { lastFailureAt: NOW - HOUR, lastErrorName: 'daily_quota_exceeded', consecutiveFailures: 1 };
    expect(evaluateEmail(s, ok, NOW)).toBe('fail');
    expect(evaluateEmail(s, ok, Date.parse('2026-12-15T00:30:00Z'))).toBe('warn'); // new day, still within 24h
    // A send that worked after the refusal: no longer used up.
    expect(evaluateEmail({ ...s, lastSuccessAt: NOW - MIN }, ok, NOW)).toBe('warn');
  });

  it('clears a key error as soon as the key checks out again (rotated)', () => {
    const s = { lastFailureAt: NOW - HOUR, lastErrorName: 'invalid_api_key', consecutiveFailures: 4 };
    expect(evaluateEmail(s, unknown, NOW)).toBe('fail');
    expect(evaluateEmail(s, ok, NOW)).toBe('ok');
  });
});

describe('evaluatePush', () => {
  it('warns on a failed request and fails on three in a row', () => {
    expect(evaluatePush({}, NOW)).toBe('ok');
    expect(evaluatePush({ lastFailureAt: NOW - HOUR, consecutiveFailures: 1 }, NOW)).toBe('warn');
    expect(evaluatePush({ lastFailureAt: NOW - HOUR, consecutiveFailures: 3 }, NOW)).toBe('fail');
    expect(evaluatePush({ lastFailureAt: NOW - 25 * HOUR, consecutiveFailures: 3 }, NOW)).toBe('ok');
  });

  it('warns when most phones in the last send were refused, not when a few were', () => {
    expect(evaluatePush({ lastSuccessAt: NOW - HOUR, lastTickets: 4, lastTicketErrors: 1 }, NOW)).toBe('ok');
    expect(evaluatePush({ lastSuccessAt: NOW - HOUR, lastTickets: 4, lastTicketErrors: 3 }, NOW)).toBe('warn');
    // One phone is too few to judge.
    expect(evaluatePush({ lastSuccessAt: NOW - HOUR, lastTickets: 1, lastTicketErrors: 1 }, NOW)).toBe('ok');
  });
});

describe('evaluatePush: delivery receipts', () => {
  it('fails when Apple or Google refuse the push setup itself', () => {
    expect(evaluatePush({ receiptsCheckedAt: NOW - HOUR, lastReceipts: 3, lastReceiptErrors: 3, lastReceiptError: 'InvalidCredentials' }, NOW)).toBe('fail');
    expect(evaluatePush({ receiptsCheckedAt: NOW - HOUR, lastReceipts: 1, lastReceiptErrors: 1, lastReceiptError: 'DeveloperError' }, NOW)).toBe('fail');
  });

  it('warns when most phones were not delivered to, not for one uninstalled app', () => {
    expect(evaluatePush({ receiptsCheckedAt: NOW - HOUR, lastReceipts: 4, lastReceiptErrors: 3, lastReceiptError: 'DeviceNotRegistered' }, NOW)).toBe('warn');
    expect(evaluatePush({ receiptsCheckedAt: NOW - HOUR, lastReceipts: 4, lastReceiptErrors: 1, lastReceiptError: 'DeviceNotRegistered' }, NOW)).toBe('ok');
  });

  it('forgets receipts after 24 hours', () => {
    expect(evaluatePush({ receiptsCheckedAt: NOW - 25 * HOUR, lastReceipts: 3, lastReceiptErrors: 3, lastReceiptError: 'InvalidCredentials' }, NOW)).toBe('ok');
  });
});

describe('evaluateJob', () => {
  it('is ok within 15 minutes, warns after, fails after an hour, warns if it never ran', () => {
    expect(evaluateJob(NOW - 5 * MIN, NOW)).toBe('ok');
    expect(evaluateJob(NOW - 16 * MIN, NOW)).toBe('warn');
    expect(evaluateJob(NOW - 61 * MIN, NOW)).toBe('fail');
    expect(evaluateJob(undefined, NOW)).toBe('warn');
  });
});

describe('buildReport', () => {
  it('takes the worst level, and shows levels only', () => {
    const r = buildReport({ email: { dailyUsed: 85, quotaReadAt: NOW }, push: {}, jobRunAt: NOW, key: ok }, NOW);
    expect(r).toEqual({
      status: 'warn',
      checks: { database: 'ok', email: 'warn', push: 'ok', jobs: 'ok' },
      checkedAt: '2026-12-14T15:00:00.000Z',
    });
  });

  it('fails, and knows nothing else, when the database is unreadable', () => {
    expect(buildReport('database_unreadable', NOW)).toEqual({
      status: 'fail',
      checks: { database: 'fail', email: 'unknown', push: 'unknown', jobs: 'unknown' },
      checkedAt: '2026-12-14T15:00:00.000Z',
    });
  });
});
