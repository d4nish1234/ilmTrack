/**
 * Which wording each invite email gets: a co-teacher's from the invite's
 * status, a parent's from whether they have an account. Firebase Auth,
 * Firestore and the sending are replaced, so no emulator is needed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import functionsTest from 'firebase-functions-test';

process.env.GCLOUD_PROJECT = 'ilmtrack-invite-test';
const test = functionsTest({ projectId: 'ilmtrack-invite-test' });

const { docs, getUsers, sendEmail } = vi.hoisted(() => ({
  docs: {
    'classes/c1': { name: 'Hifz A', teacherId: 'o1' },
    'users/o1': { firstName: 'Amina', lastName: 'Ali' },
    'students/s1': { firstName: 'Yusuf', lastName: 'Khan' },
    'users/p1': { role: 'parent' },
    'users/t1': { role: 'teacher' },
  } as Record<string, object>,
  getUsers: vi.fn(),
  sendEmail: vi.fn(),
}));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUsers }) }));
vi.mock('firebase-admin/firestore', async (importActual) => ({
  ...(await importActual<typeof import('firebase-admin/firestore')>()),
  getFirestore: () => {
    const doc = (col: string, id: string) => ({
      get: async () => ({ id, exists: `${col}/${id}` in docs, data: () => docs[`${col}/${id}`] }),
    });
    return {
      collection: (col: string) => ({ doc: (id: string) => doc(col, id) }),
      getAll: (...refs: ReturnType<typeof doc>[]) => Promise.all(refs.map((r) => r.get())),
    };
  },
}));
vi.mock('../src/email', async (importActual) => ({
  ...(await importActual<typeof import('../src/email')>()),
  sendEmail,
}));

import { sendParentInviteEmail, sendTeacherInviteEmail } from '../src/index';

beforeEach(() => {
  sendEmail.mockReset();
  getUsers.mockReset().mockResolvedValue({ users: [] });
});

it.each([
  ['pending', 'Download for iOS'],
  ['accepted', 'Classes tab'],
])('a %s invite says "%s"', async (status, text) => {
  const invite = { email: 't@x.co', classId: 'c1', status };
  await test.wrap(sendTeacherInviteEmail)({
    data: test.firestore.makeDocumentSnapshot(invite, 'adminInvites/i1'),
    params: { inviteId: 'i1' },
  } as never);
  expect(sendEmail).toHaveBeenCalledTimes(1);
  expect(sendEmail.mock.calls[0][0].html).toContain(text);
  expect(sendEmail.mock.calls[0][0].html).toContain('Amina Ali');
});

describe('sendParentInviteEmail', () => {
  const send = async () => {
    await test.wrap(sendParentInviteEmail)({
      data: test.firestore.makeDocumentSnapshot({ email: 'p@x.co', studentId: 's1', teacherId: 'o1', status: 'pending' }, 'invites/i1'),
      params: { inviteId: 'i1' },
    } as never);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    return sendEmail.mock.calls[0][0].html as string;
  };

  it('tells a parent with a verified account to open the app', async () => {
    getUsers.mockResolvedValue({ users: [{ uid: 'p1', email: 'p@x.co', emailVerified: true }] });
    expect(await send()).toContain('Open the ilmTrack app');
    expect(getUsers).toHaveBeenCalledWith([{ email: 'p@x.co' }]);
  });

  it.each([
    ['no account', []],
    ['an unverified account', [{ uid: 'p1', email: 'p@x.co', emailVerified: false }]],
    ['a teacher account', [{ uid: 't1', email: 'p@x.co', emailVerified: true }]],
  ])('gives the full instructions with %s', async (_, users) => {
    getUsers.mockResolvedValue({ users });
    expect(await send()).toContain('Download for iOS');
  });

  it('still sends, with the full instructions, when the check fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getUsers.mockRejectedValue(new Error('down'));
    expect(await send()).toContain('Download for iOS');
    warn.mockRestore();
  });
});
