/**
 * sendEmailBatch and the shared parent invite, with Resend replaced.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newTeacherEmail, parentInviteEmail, sendEmail, sendEmailBatch, teacherInviteEmail, welcomeEmail } from '../src/email';

// vi.mock is hoisted above the imports, so these replace Resend and the recorder.

const send = vi.fn();
const sendOne = vi.fn();
vi.mock('resend', () => ({ Resend: vi.fn(function () { return { batch: { send }, emails: { send: sendOne } }; }) }));
const recordEmailResult = vi.fn();
vi.mock('../src/systemStatus', async (importActual) => ({
  ...(await importActual<typeof import('../src/systemStatus')>()),
  recordEmailResult: (...a: unknown[]) => recordEmailResult(...a),
}));


const message = (i: number) => ({ to: `p${i}@x.co`, subject: 's', html: 'h' });

beforeEach(() => {
  send.mockReset();
  sendOne.mockReset();
  recordEmailResult.mockReset();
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

describe('recording for the health check', () => {
  const quota = { 'x-resend-daily-quota': '12', 'x-resend-monthly-quota': '340' };

  it('records a sent email with Resend\'s quota headers', async () => {
    sendOne.mockResolvedValue({ data: { id: 'e1' }, error: null, headers: quota });
    await sendEmail(message(0));
    expect(recordEmailResult).toHaveBeenCalledWith({ ok: true, errorName: undefined, headers: quota });
  });

  it('records a refused email by its error name', async () => {
    sendOne.mockResolvedValue({ data: null, error: { name: 'invalid_api_key', message: 'x', statusCode: 401 }, headers: null });
    await sendEmail(message(0));
    expect(recordEmailResult).toHaveBeenCalledWith({ ok: false, errorName: 'invalid_api_key', headers: null });
  });

  it('records a thrown send as an exception, and a missing key as no_api_key', async () => {
    sendOne.mockRejectedValue(new Error('network'));
    await sendEmail(message(0));
    expect(recordEmailResult).toHaveBeenLastCalledWith({ ok: false, errorName: 'exception' });
    process.env.RESEND_API_KEY = '';
    await sendEmail(message(0));
    expect(recordEmailResult).toHaveBeenLastCalledWith({ ok: false, errorName: 'no_api_key' });
  });

  it('records each batch once: a success despite refused addresses, or its final error', async () => {
    send.mockResolvedValueOnce({ data: { data: [{ id: 'a' }], errors: [{ index: 1, message: 'bad' }] }, error: null, headers: quota });
    await sendEmailBatch([message(0), message(1)], 'k');
    expect(recordEmailResult).toHaveBeenCalledTimes(1);
    expect(recordEmailResult).toHaveBeenLastCalledWith({ ok: true, headers: quota });

    send.mockResolvedValueOnce({ data: null, error: { name: 'daily_quota_exceeded', message: 'q', statusCode: 429 }, headers: null });
    await sendEmailBatch([message(0)], 'k2');
    expect(recordEmailResult).toHaveBeenLastCalledWith({ ok: false, errorName: 'daily_quota_exceeded' });
  });
});

describe('logging', () => {
  it('logs a bad address as a warning, so the error-log alert ignores it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    sendOne.mockResolvedValue({ data: null, error: { name: 'validation_error', message: 'bad to', statusCode: 422 }, headers: null });
    await sendEmail(message(0));
    expect(warn).toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();

    sendOne.mockResolvedValue({ data: null, error: { name: 'internal_server_error', message: 'x', statusCode: 500 }, headers: null });
    await sendEmail(message(0));
    expect(error).toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });
});

describe('parentInviteEmail', () => {
  it('escapes names in the HTML but not the subject', () => {
    const m = parentInviteEmail({ email: 'z@x.co', studentName: 'Ali <b>', teacherName: 'A & B', hasAccount: false });
    expect(m.html).toContain('Ali &lt;b&gt;');
    expect(m.html).toContain('A &amp; B has added you');
    expect(m.subject).toBe("You've been invited to view Ali <b>'s progress on ilmTrack");
    expect(m.to).toBe('z@x.co');
    expect(m.html).toContain('Download for iOS');
  });

  it('tells a parent with an account to open the app', () => {
    const m = parentInviteEmail({ email: 'z@x.co', studentName: 'Ali <b>', teacherName: 'A', hasAccount: true });
    expect(m.html).toContain("see Ali &lt;b&gt;'s homework");
    expect(m.html).not.toMatch(/Download|sign up/);
  });
});

describe('welcomeEmail', () => {
  it('tells a teacher how to start, and to reply about a school', () => {
    const m = welcomeEmail({ email: 't@x.co', firstName: 'Ali <b>', role: 'teacher' });
    expect(m.html).toContain('Assalamu Alaikum Ali &lt;b&gt;,');
    expect(m.html).toContain('create your first class');
    expect(m.html).toContain('school or an organization');
    expect(m.replyTo).toBe('info@youngmomins.com');
  });

  it('tells a parent which address the teacher needs', () => {
    const m = welcomeEmail({ email: 'p@x.co', role: 'parent' });
    expect(m.html).toContain('Assalamu Alaikum,');
    expect(m.html).toContain('<strong>p@x.co</strong>');
    expect(m.html).not.toContain('create your first class');
  });

  it('passes the reply address and the key to Resend', async () => {
    sendOne.mockResolvedValue({ data: { id: 'e1' }, error: null, headers: null });
    await sendEmail(welcomeEmail({ email: 'p@x.co', role: 'parent' }), 'welcome-u1');
    expect(sendOne).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'p@x.co', replyTo: 'info@youngmomins.com' }),
      { idempotencyKey: 'welcome-u1' }
    );
  });
});

describe('teacherInviteEmail', () => {
  const p = { email: 't@x.co', className: '<a href="http://bad">Hifz</a>', ownerName: 'A <b>' };

  it('tells someone new to download the app and sign up', () => {
    const m = teacherInviteEmail({ ...p, hasAccount: false });
    expect(m.html).toContain('sign up as a Teacher with this email address (<strong>t@x.co</strong>)');
    expect(m.html).toContain('Download for iOS');
  });

  it('tells someone with an account where the class is', () => {
    const m = teacherInviteEmail({ ...p, hasAccount: true });
    expect(m.html).toContain('Classes tab');
    expect(m.html).not.toMatch(/Download|sign up/);
  });

  it.each([true, false])('escapes typed names (has an account: %s)', (hasAccount) => {
    const m = teacherInviteEmail({ ...p, hasAccount });
    expect(m.html).not.toContain('<a href="http://bad">');
    expect(m.html).toContain('&lt;a href=&quot;http://bad&quot;&gt;Hifz');
    expect(m.html).toContain('A &lt;b&gt;');
  });
});

describe('newTeacherEmail', () => {
  it('escapes the name', () => {
    expect(newTeacherEmail({ to: 'me@x.co', name: '<b>A</b>', email: 't@x.co' }).html).toContain('&lt;b&gt;A&lt;/b&gt;');
  });
});
