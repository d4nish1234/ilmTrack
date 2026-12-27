/**
 * importStudents, invoked for real against the Firestore emulator (see
 * timeclock.test.ts for how to run them).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import functionsTest from 'firebase-functions-test';

// Firebase Auth isn't emulated here. The real email code runs; its batch is watched.
const { getUsers, batchSpy } = vi.hoisted(() => ({ getUsers: vi.fn(), batchSpy: vi.fn() }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUsers }) }));
vi.mock('../src/email', async (importActual) => {
  const actual = await importActual<typeof import('../src/email')>();
  return {
    ...actual,
    sendEmailBatch: (...args: Parameters<typeof actual.sendEmailBatch>) => {
      batchSpy(...args);
      return actual.sendEmailBatch(...args);
    },
  };
});
beforeEach(() => {
  batchSpy.mockReset();
  getUsers.mockReset().mockResolvedValue({ users: [] });
});

const PROJECT_ID = 'ilmtrack-functions-test';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const test = functionsTest({ projectId: PROJECT_ID });

let fns: typeof import('../src/index');
let db: FirebaseFirestore.Firestore;

const OWNER = 'owner-uid';
const CO = 'co-uid';
const PENDING_CO = 'pending-co-uid';
const ORG_ADMIN = 'org-admin-uid';
const STRANGER = 'stranger-uid';

type Wrapped = (req: unknown) => Promise<unknown>;
const call = (uid: string, data: object) =>
  (test.wrap(fns.importStudents as never) as unknown as Wrapped)({ data, auth: { uid, token: {} } }) as Promise<{
    added: number;
    skipped: number;
    invalid: number;
    invites: number;
    emails?: { sent: number; failed: number; disabled: boolean };
    rows: { row: number; status: string; studentId?: string }[];
  }>;

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (err) {
    return (err as { code?: string }).code;
  }
  throw new Error('expected a refusal');
}

const parent = (email: string) => ({ firstName: 'Zainab', lastName: 'Ali', email });
const students = [
  { firstName: 'Fatima', lastName: 'Ali', parents: [parent('zainab@x.co')] },
  { firstName: 'Ibrahim', lastName: 'Ali', parents: [parent('zainab@x.co'), { firstName: 'Omar', lastName: 'Ali', email: 'omar@x.co' }] },
  { firstName: '', lastName: 'Nobody', parents: [parent('n@x.co')] },
];

beforeAll(async () => {
  const admin = await import('firebase-admin');
  fns = await import('../src/index');
  db = admin.firestore();
});

beforeEach(async () => {
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await db.collection('organizations').doc('org1').set({ name: 'School', memberUserIds: [ORG_ADMIN] });
  await db.collection('classes').doc('c1').set({
    name: 'Hifz A',
    teacherId: OWNER,
    orgId: 'org1',
    studentCount: 0,
    admins: [
      { email: 'co@x.co', userId: CO, inviteStatus: 'accepted' },
      { email: 'p@x.co', userId: PENDING_CO, inviteStatus: 'pending' },
    ],
  });
});

afterAll(() => test.cleanup());

describe('importStudents', () => {
  it('a dry run reports every row and writes nothing', async () => {
    const result = await call(OWNER, { classId: 'c1', students, dryRun: true });
    expect(result).toMatchObject({ added: 2, skipped: 0, invalid: 1, invites: 3 });
    expect(result.rows.map((r) => r.status)).toEqual(['ready', 'ready', 'invalid']);
    expect((await db.collection('students').get()).size).toBe(0);
  });

  it('writes students, enrolments and invites the way the app does', async () => {
    const result = await call(OWNER, { classId: 'c1', students });
    expect(result).toMatchObject({ added: 2, invalid: 1, invites: 3 });

    const id = result.rows[1].studentId!;
    const student = (await db.collection('students').doc(id).get()).data()!;
    expect(student).toMatchObject({
      firstName: 'Ibrahim',
      classId: 'c1',
      teacherId: OWNER,
      parentUserIds: [],
      invitedTeacherIds: [OWNER, CO],
    });
    expect(student.parents.map((p: { inviteStatus: string }) => p.inviteStatus)).toEqual(['pending', 'pending']);

    expect((await db.collection('enrollments').doc(`${id}_c1`).get()).data()).toMatchObject({ studentId: id, classId: 'c1', active: true });
    const invites = await db.collection('invites').where('studentId', '==', id).get();
    expect(invites.docs.map((d) => d.data()).map((i) => [i.email, i.teacherId, i.status]).sort()).toEqual([
      ['omar@x.co', OWNER, 'pending'],
      ['zainab@x.co', OWNER, 'pending'],
    ]);
    expect((await db.collection('classes').doc('c1').get()).data()!.studentCount).toBe(2);
  });

  it('words each invite by whether that parent has an account', async () => {
    await db.collection('users').doc('zainab-uid').set({ role: 'parent', email: 'zainab@x.co' });
    getUsers.mockResolvedValue({ users: [{ uid: 'zainab-uid', email: 'zainab@x.co', emailVerified: true }] });
    await call(OWNER, { classId: 'c1', students });
    const messages = batchSpy.mock.calls[0][0] as { to: string; html: string }[];
    const opens = (to: string) => messages.filter((m) => m.to === to).map((m) => m.html.includes('Open the ilmTrack app'));
    expect(opens('zainab@x.co')).not.toContain(false);
    expect(opens('zainab@x.co').length).toBeGreaterThan(0);
    expect(opens('omar@x.co')).toEqual([false]);
  });

  it('sends the invite emails itself, so the per-invite trigger skips them', async () => {
    const result = await call(OWNER, { classId: 'c1', students });
    const invites = await db.collection('invites').get();
    expect(invites.docs.every((d) => d.data().emailBatched === true)).toBe(true);
    // No Resend key under test: reported, not thrown.
    expect(result.emails).toEqual({ sent: 0, failed: 3, disabled: true });
    expect((await db.collection('importLocks').doc('c1').get()).exists).toBe(false);
  });

  it('refuses a second import while one is running in the class', async () => {
    const { Timestamp } = await import('firebase-admin/firestore');
    await db.collection('importLocks').doc('c1').set({ uid: CO, expiresAt: Timestamp.fromMillis(Date.now() + 60_000) });
    expect(await refusal(call(OWNER, { classId: 'c1', students }))).toBe('failed-precondition');
    expect((await db.collection('students').get()).size).toBe(0);
    // A dry run only reads, so it is never blocked.
    expect((await call(OWNER, { classId: 'c1', students, dryRun: true })).added).toBe(2);
  });

  it('takes over a lock left behind by a run that died', async () => {
    const { Timestamp } = await import('firebase-admin/firestore');
    await db.collection('importLocks').doc('c1').set({ uid: CO, expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    expect((await call(OWNER, { classId: 'c1', students })).added).toBe(2);
  });

  it('running the same file again adds nobody twice', async () => {
    await call(OWNER, { classId: 'c1', students });
    const again = await call(OWNER, { classId: 'c1', students });
    expect(again).toMatchObject({ added: 0, skipped: 2, invites: 0 });
    expect((await db.collection('students').get()).size).toBe(2);
    expect((await db.collection('invites').get()).size).toBe(3);
    expect((await db.collection('classes').doc('c1').get()).data()!.studentCount).toBe(2);
  });

  it('counts a student enrolled in the class from another class as already there', async () => {
    await db.collection('students').doc('s-other').set({
      firstName: 'Fatima', lastName: 'Ali', classId: 'other', parents: [{ ...parent('zainab@x.co'), inviteStatus: 'accepted' }],
    });
    await db.collection('enrollments').doc('s-other_c1').set({ studentId: 's-other', classId: 'c1', active: true });
    const result = await call(OWNER, { classId: 'c1', students: students.slice(0, 1), dryRun: true });
    expect(result.rows[0]).toMatchObject({ status: 'duplicate', studentId: 's-other' });
  });

  it.each([
    ['an accepted co-teacher', CO],
    ['an admin of the class organization', ORG_ADMIN],
  ])('lets %s import', async (_, uid) => {
    expect((await call(uid, { classId: 'c1', students: students.slice(0, 1) })).added).toBe(1);
  });

  it.each([
    ['a stranger', STRANGER],
    ['a co-teacher who has not accepted', PENDING_CO],
  ])('refuses %s', async (_, uid) => {
    expect(await refusal(call(uid, { classId: 'c1', students }))).toBe('permission-denied');
  });

  it('refuses a class that does not exist the same way', async () => {
    expect(await refusal(call(OWNER, { classId: 'nope', students }))).toBe('permission-denied');
  });

  it('refuses an empty or oversized file', async () => {
    expect(await refusal(call(OWNER, { classId: 'c1', students: [] }))).toBe('invalid-argument');
    const many = Array.from({ length: 201 }, (_, i) => ({ firstName: `S${i}`, lastName: 'X', parents: [parent('z@x.co')] }));
    expect(await refusal(call(OWNER, { classId: 'c1', students: many }))).toBe('invalid-argument');
  });
});

describe('importStudents and children the school already has', () => {
  const child = async (id: string, classId: string, firstName: string) => {
    await db.doc(`students/${id}`).set({
      firstName, lastName: 'Ali', classId, teacherId: 'other', parents: [{ ...parent('zainab@x.co'), inviteStatus: 'accepted', userId: 'z' }],
      parentUserIds: ['z'], invitedTeacherIds: ['other'],
    });
    await db.doc(`enrollments/${id}_${classId}`).set({ studentId: id, classId, active: true });
    await db.collection('invites').add({ email: 'zainab@x.co', studentId: id, status: 'accepted' });
  };

  beforeEach(async () => {
    await db.doc('classes/c2').set({ name: 'Other class', teacherId: 'other', orgId: 'org1', admins: [] });
    await db.doc('classes/far').set({ name: 'Other school', teacherId: 'else', orgId: 'org2', admins: [] });
  });

  it('enrols the same child instead of adding them again, and emails nobody about it', async () => {
    await child('known', 'c2', 'Fatima');
    const preview = await call(OWNER, { classId: 'c1', students, dryRun: true });
    expect(preview).toMatchObject({ added: 2, invites: 2 });
    expect(preview.rows[0]).toMatchObject({ status: 'ready', joins: true });
    expect(await db.collection('enrollments').get().then((s) => s.size)).toBe(1);

    const result = await call(OWNER, { classId: 'c1', students });
    expect(result.rows[0]).toMatchObject({ status: 'created', studentId: 'known', joins: true });
    const known = (await db.doc('students/known').get()).data()!;
    expect(known.classIds).toEqual(['c2', 'c1']);
    expect(known.parentUserIds).toEqual(['z']);
    expect((await db.collection('students').get()).size).toBe(2);
    expect((await db.doc('classes/c1').get()).data()!.studentCount).toBe(2);
    // Again: both are in the class now.
    expect(await call(OWNER, { classId: 'c1', students })).toMatchObject({ added: 0, skipped: 2 });
  });

  it('points out a close name, but adds the child', async () => {
    await child('known', 'c2', 'Fatimah');
    const result = await call(OWNER, { classId: 'c1', students });
    expect(result.rows[0]).toMatchObject({ status: 'created', similarTo: 'Fatimah Ali' });
    expect(result.rows[0].studentId).not.toBe('known');
  });

  it('says nothing about another school\'s child', async () => {
    await child('theirs', 'far', 'Fatima');
    const { rows } = await call(OWNER, { classId: 'c1', students, dryRun: true });
    expect(rows[0]).not.toHaveProperty('joins');
    expect(rows[0]).not.toHaveProperty('similarTo');
  });
});
