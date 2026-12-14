/**
 * sendEmailBatch and the shared parent invite, with Resend replaced.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();
vi.mock('resend', () => ({ Resend: vi.fn(function () { return { batch: { send } }; }) }));

import { parentInviteEmail, sendEmailBatch } from '../src/email';

const message = (i: number) => ({ to: `p${i}@x.co`, subject: 's', html: 'h' });

beforeEach(() => {
  send.mockReset();
  process.env.RESEND_API_KEY = 'test-key';
});

describe('sendEmailBatch', () => {
  it('sends at most 100 per request, one request at a time', async () => {
    send.mockImplementation(async (payload: unknown[]) => ({ data: { data: payload.map(() => ({ id: 'x' })), errors: [] }, error: null }));
    const result = await sendEmailBatch(Array.from({ length: 250 }, (_, i) => message(i)), 'k');
    expect(send.mock.calls.map((c) => (c[0] as unknown[]).length)).toEqual([100, 100, 50]);
    expect(send.mock.calls.map((c) => c[1].idempotencyKey)).toEqual(['k-0', 'k-100', 'k-200']);
    expect(send.mock.calls[0][1].batchValidation).toBe('permissive');
    expect(result).toEqual({ sent: 250, failed: 0, disabled: false });
  });

  it('counts the addresses Resend refused, without failing the rest', async () => {
    send.mockResolvedValue({ data: { data: [{ id: 'a' }], errors: [{ index: 1, message: 'bad' }] }, error: null });
    expect(await sendEmailBatch([message(0), message(1)], 'k')).toEqual({ sent: 1, failed: 1, disabled: false });
  });

  it('retries with the same key when Resend says too fast', async () => {
    vi.useFakeTimers();
    send
      .mockResolvedValueOnce({ data: null, error: { name: 'rate_limit_exceeded', message: 'slow down', statusCode: 429 } })
      .mockResolvedValueOnce({ data: { data: [{ id: 'a' }], errors: [] }, error: null });
    const pending = sendEmailBatch([message(0)], 'k');
    await vi.runAllTimersAsync();
    expect(await pending).toEqual({ sent: 1, failed: 0, disabled: false });
    expect(send.mock.calls.map((c) => c[1].idempotencyKey)).toEqual(['k-0', 'k-0']);
    vi.useRealTimers();
  });

  it('gives up on other errors and reports them as failed', async () => {
    send.mockResolvedValue({ data: null, error: { name: 'daily_quota_exceeded', message: 'quota', statusCode: 429 } });
    expect(await sendEmailBatch([message(0), message(1)], 'k')).toEqual({ sent: 0, failed: 2, disabled: false });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('reports disabled, and sends nothing, without a key', async () => {
    process.env.RESEND_API_KEY = '';
    expect(await sendEmailBatch([message(0)], 'k')).toEqual({ sent: 0, failed: 1, disabled: true });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('parentInviteEmail', () => {
  it('escapes names in the HTML but not the subject', () => {
    const m = parentInviteEmail({ email: 'z@x.co', studentName: 'Ali <b>', teacherName: 'A & B' });
    expect(m.html).toContain('Ali &lt;b&gt;');
    expect(m.html).toContain('A &amp; B has added you');
    expect(m.subject).toBe("You've been invited to view Ali <b>'s progress on ilmTrack");
    expect(m.to).toBe('z@x.co');
  });
});
