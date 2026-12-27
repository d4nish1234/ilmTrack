/**
 * sendWelcomeEmail: who gets the welcome, and when. Firebase Auth and the
 * sending are replaced, so no emulator is needed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import functionsTest from 'firebase-functions-test';

process.env.GCLOUD_PROJECT = 'ilmtrack-welcome-test';
const test = functionsTest({ projectId: 'ilmtrack-welcome-test' });

const { getUser, sendEmail } = vi.hoisted(() => ({ getUser: vi.fn(), sendEmail: vi.fn() }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser }) }));
vi.mock('../src/email', async (importActual) => ({
  ...(await importActual<typeof import('../src/email')>()),
  sendEmail,
}));

import { sendWelcomeEmail } from '../src/index';

const profile = { role: 'teacher', firstName: 'Ali', email: 'ali@x.co' };

const update = (before: object, after: object) =>
  test.wrap(sendWelcomeEmail)({
    data: test.makeChange(
      test.firestore.makeDocumentSnapshot(before, 'users/u1'),
      test.firestore.makeDocumentSnapshot(after, 'users/u1')
    ),
    params: { userId: 'u1' },
  } as never);

beforeEach(() => {
  sendEmail.mockReset();
  getUser.mockReset().mockResolvedValue({ email: 'ali@x.co', emailVerified: true });
});

describe('sendWelcomeEmail', () => {
  it.each(['teacher', 'parent'])('welcomes a %s once their email is verified', async (role) => {
    await update({ ...profile, role }, { ...profile, role, emailVerified: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe('ali@x.co');
    expect(sendEmail.mock.calls[0][0].html).toContain(`ilmTrack ${role} account is ready`);
    expect(sendEmail.mock.calls[0][1]).toBe('welcome-u1');
  });

  it('stays quiet before that, and on later profile changes', async () => {
    await update(profile, { ...profile, firstName: 'Omar' });
    await update({ ...profile, emailVerified: true }, { ...profile, emailVerified: true, firstName: 'Omar' });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does not take the profile\'s word that the address is verified', async () => {
    getUser.mockResolvedValue({ email: 'ali@x.co', emailVerified: false });
    await update(profile, { ...profile, emailVerified: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('does not throw when the account is gone', async () => {
    getUser.mockRejectedValue(new Error('auth/user-not-found'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await update(profile, { ...profile, emailVerified: true });
    expect(sendEmail).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
