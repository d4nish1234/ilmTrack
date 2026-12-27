/**
 * The recorders (systemStatus.ts) and GET /health (health.ts), against the
 * Firestore emulator, with Resend replaced.
 *
 *   cd .. && firebase emulators:start --only firestore
 *   cd functions && npm test
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const PROJECT_ID = 'ilmtrack-functions-test';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const listDomains = vi.fn();
vi.mock('resend', () => ({ Resend: vi.fn(function () { return { domains: { list: listDomains } }; }) }));

let fns: typeof import('../src/index');
let status: typeof import('../src/systemStatus');
let health: typeof import('../src/health');
let db: FirebaseFirestore.Firestore;

async function clear() {
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
}

/** Calls the HTTP function with a fake request and response. */
async function call(method = 'GET') {
  const res = {
    code: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(c: number) { this.code = c; return this; },
    set(k: string, v: string) { this.headers[k] = v; return this; },
    json(b: unknown) { this.body = b; return this; },
    end() { return this; },
  };
  await (fns.health as unknown as (req: unknown, res: unknown) => Promise<void>)({ method }, res);
  return res;
}

const verified = { data: { data: [{ name: 'youngmomins.com', status: 'verified' }], has_more: false }, error: null, headers: null };

beforeAll(async () => {
  fns = await import('../src/index');
  status = await import('../src/systemStatus');
  health = await import('../src/health');
  const { getFirestore } = await import('firebase-admin/firestore');
  db = getFirestore();
});

afterAll(clear);

beforeEach(async () => {
  await clear();
  health.resetHealthCache();
  listDomains.mockReset().mockResolvedValue(verified);
  process.env.RESEND_API_KEY = 'test-key';
  process.env.RESEND_FROM_EMAIL = 'info@youngmomins.com';
});

describe('recorders', () => {
  it('records email outcomes, failures in a row, and Resend\'s counts', async () => {
    await status.recordEmailResult({ ok: false, errorName: 'internal_server_error' });
    await status.recordEmailResult({ ok: false, errorName: 'internal_server_error' });
    let email = (await db.doc('system/email').get()).data()!;
    expect(email.consecutiveFailures).toBe(2);
    expect(email.lastErrorName).toBe('internal_server_error');

    await status.recordEmailResult({ ok: true, headers: { 'X-Resend-Daily-Quota': '7', 'x-resend-monthly-quota': '90' } });
    email = (await db.doc('system/email').get()).data()!;
    expect(email.consecutiveFailures).toBe(0);
    expect(email.dailyUsed).toBe(7);
    expect(email.monthlyUsed).toBe(90);
    expect(email.quotaReadAt).toBeDefined();
  });

  it('ignores errors about one message, like a mistyped address', async () => {
    await status.recordEmailResult({ ok: false, errorName: 'validation_error' });
    expect((await db.doc('system/email').get()).exists).toBe(false);
  });

  it('drops a stale daily count when only the monthly one comes back', async () => {
    await status.recordEmailResult({ ok: true, headers: { 'x-resend-daily-quota': '7', 'x-resend-monthly-quota': '90' } });
    await status.recordEmailResult({ ok: true, headers: { 'x-resend-monthly-quota': '91' } });
    const email = (await db.doc('system/email').get()).data()!;
    expect(email.dailyUsed).toBeUndefined();
    expect(email.monthlyUsed).toBe(91);
  });

  it('records push outcomes and job runs', async () => {
    await status.recordPushResult({ ok: true, tickets: 3, ticketErrors: 1 });
    await status.recordJobRun('closeFinishedShifts');
    expect((await db.doc('system/push').get()).data()).toMatchObject({ lastTickets: 3, lastTicketErrors: 1, consecutiveFailures: 0 });
    expect((await db.doc('system/jobs').get()).data()!.closeFinishedShifts.lastRunAt).toBeDefined();
  });
});

describe('in the local emulator', () => {
  afterAll(() => { delete process.env.FUNCTIONS_EMULATOR; });

  it('treats the missing Resend key as expected, not a fault', async () => {
    process.env.FUNCTIONS_EMULATOR = 'true';
    process.env.RESEND_API_KEY = '';
    await status.recordEmailResult({ ok: false, errorName: 'no_api_key' });
    expect((await db.doc('system/email').get()).exists).toBe(false);
    expect(await health.checkResendKey()).toEqual({ result: 'unknown' });
    delete process.env.FUNCTIONS_EMULATOR;
    expect(await health.checkResendKey()).toEqual({ result: 'disabled' });
  });
});

describe('push receipts', () => {
  const MIN = 60 * 1000;
  const NOW = Date.parse('2026-12-14T15:00:00Z');
  const expo = (receipts: Record<string, unknown>) => ({
    chunkPushNotificationReceiptIds: (ids: string[]) => [ids],
    getPushNotificationReceiptsAsync: vi.fn(async () => receipts),
  });

  it('keeps the ids of the latest send', async () => {
    await status.recordPushResult({ ok: true, tickets: 2, ticketErrors: 0, receiptIds: ['a', 'b'] });
    expect((await db.doc('system/push').get()).data()!.lastReceiptIds).toEqual(['a', 'b']);
  });

  it('waits 15 minutes, then checks once and records the worst error', async () => {
    const e = expo({
      a: { status: 'ok' },
      b: { status: 'error', message: 'x', details: { error: 'DeviceNotRegistered' } },
      c: { status: 'error', message: 'x', details: { error: 'InvalidCredentials' } },
    });
    expect(await health.checkPushReceipts(['a', 'b', 'c'], NOW - 5 * MIN, NOW, e as never)).toBeNull();
    expect(e.getPushNotificationReceiptsAsync).not.toHaveBeenCalled();

    await status.recordPushResult({ ok: true, tickets: 3, receiptIds: ['a', 'b', 'c'] });
    const result = await health.checkPushReceipts(['a', 'b', 'c'], NOW - 20 * MIN, NOW, e as never);
    expect(result).toMatchObject({ lastReceipts: 3, lastReceiptErrors: 2, lastReceiptError: 'InvalidCredentials' });
    const push = (await db.doc('system/push').get()).data()!;
    expect(push.lastReceiptIds).toBeUndefined();
    expect(push).toMatchObject({ lastReceipts: 3, lastReceiptErrors: 2, lastReceiptError: 'InvalidCredentials' });
  });

  it('tries again later when Expo does not answer, and gives up on expired ids', async () => {
    const failing = { chunkPushNotificationReceiptIds: (ids: string[]) => [ids], getPushNotificationReceiptsAsync: vi.fn(async () => { throw new Error('down'); }) };
    expect(await health.checkPushReceipts(['a'], NOW - 20 * MIN, NOW, failing as never)).toBeNull();
    const e = expo({});
    expect(await health.checkPushReceipts(['a'], NOW - 24 * 60 * MIN, NOW, e as never)).toMatchObject({ lastReceipts: 0 });
    expect(e.getPushNotificationReceiptsAsync).not.toHaveBeenCalled();
  });
});

describe('GET /health', () => {
  it('answers ok with levels only, and no-store', async () => {
    await status.recordJobRun('closeFinishedShifts');
    await status.recordEmailResult({ ok: true, headers: { 'x-resend-daily-quota': '3', 'x-resend-monthly-quota': '40' } });
    const res = await call();
    expect(res.code).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(res.body).toEqual({
      status: 'ok',
      checks: { database: 'ok', email: 'ok', push: 'ok', jobs: 'ok' },
      checkedAt: expect.any(String),
    });
    // Nothing from the records leaks out. The time is checked on its own: its
    // digits can contain the 40 looked for here.
    const { checkedAt, ...rest } = res.body as { checkedAt: string };
    expect(checkedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(JSON.stringify(rest)).not.toMatch(/40|youngmomins|Used|error/i);
  });

  it('warns when the job has never run', async () => {
    const res = await call();
    expect(res.code).toBe(200);
    expect(res.body).toMatchObject({ status: 'warn', checks: { jobs: 'warn' } });
  });

  it('answers 503 when Resend rejects the key', async () => {
    await status.recordJobRun('closeFinishedShifts');
    listDomains.mockResolvedValue({ data: null, error: { name: 'invalid_api_key', message: 'x', statusCode: 401 }, headers: null });
    const res = await call();
    expect(res.code).toBe(503);
    expect(res.body).toMatchObject({ status: 'fail', checks: { email: 'fail' } });
  });

  it('treats a sending-only key as valid, and fails an unverified domain', async () => {
    await status.recordJobRun('closeFinishedShifts');
    listDomains.mockResolvedValue({ data: null, error: { name: 'restricted_api_key', message: 'x', statusCode: 401 }, headers: null });
    expect((await call()).body).toMatchObject({ checks: { email: 'ok' } });

    health.resetHealthCache();
    listDomains.mockResolvedValue({ data: { data: [{ name: 'youngmomins.com', status: 'pending' }], has_more: false }, error: null, headers: null });
    expect((await call()).body).toMatchObject({ checks: { email: 'fail' } });
  });

  it('raises no alarm when the domain isn\'t listed or Resend\'s DNS check hiccups', async () => {
    await status.recordJobRun('closeFinishedShifts');
    listDomains.mockResolvedValue({ data: { data: [{ name: 'other.com', status: 'verified' }], has_more: false }, error: null, headers: null });
    expect((await call()).body).toMatchObject({ checks: { email: 'ok' } });

    health.resetHealthCache();
    listDomains.mockResolvedValue({ data: { data: [{ name: 'youngmomins.com', status: 'temporary_failure' }], has_more: false }, error: null, headers: null });
    expect((await call()).body).toMatchObject({ checks: { email: 'ok' } });
  });

  it('works the answer out once a minute, however often it is called', async () => {
    await Promise.all([call(), call(), call()]);
    await call();
    expect(listDomains).toHaveBeenCalledTimes(1);
  });

  it('refuses anything but GET and HEAD', async () => {
    expect((await call('POST')).code).toBe(405);
  });

  it('reads the domain from a plain or named from-address', () => {
    expect(health.domainOf('info@YoungMomins.com')).toBe('youngmomins.com');
    expect(health.domainOf('ilmTrack <noreply@ilmtrack.app>')).toBe('ilmtrack.app');
  });
});
