/**
 * findChildren, enrollStudent and addStudent, invoked for real against the
 * Firestore emulator (see triggers.test.ts for how to run them).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import functionsTest from 'firebase-functions-test';

const PROJECT_ID = 'ilmtrack-functions-test';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const test = functionsTest({ projectId: PROJECT_ID });
let fns: typeof import('../src/index');
let db: FirebaseFirestore.Firestore;

type Wrapped = (req: unknown) => Promise<any>;
const call = (name: 'findChildren' | 'enrollStudent' | 'addStudent', uid: string | null, data: object) =>
  (test.wrap(fns[name] as never) as unknown as Wrapped)({ data, auth: uid ? { uid, token: {} } : undefined });
const code = (p: Promise<unknown>) =>
  p.then(() => { throw new Error('expected a refusal'); }, (e: { code?: string }) => e.code);

const get = async (path: string) => (await db.doc(path).get()).data();
const size = async (col: string) => (await db.collection(col).get()).size;
const names = (r: { children: { firstName: string }[] }) => r.children.map((c) => c.firstName);

const MUM = 'mum@x.co';
const mum = { firstName: 'Mariam', lastName: 'Khan', email: MUM, inviteStatus: 'pending' };

async function student(id: string, firstName: string, classIds: string[], parents: object[] = [mum], extra = {}) {
  await db.doc(`students/${id}`).set({
    firstName, lastName: 'Khan', classId: classIds[0], classIds, teacherId: 'x', parents, parentUserIds: [], invitedTeacherIds: [], ...extra,
  });
  for (const classId of classIds) {
    await db.doc(`enrollments/${id}_${classId}`).set({ studentId: id, classId, active: true });
  }
}
const invite = (studentId: string, email = MUM) => db.collection('invites').add({ email, studentId, status: 'accepted' });

const form = (firstName: string, extra: object = {}) => ({
  classId: 'x2',
  requestId: `req${firstName}`.padEnd(20, '0'),
  student: { firstName, lastName: 'Khan', parents: [{ firstName: 'Mariam', lastName: 'Khan', email: ' MUM@x.co ' }] },
  ...extra,
});

beforeAll(async () => {
  const admin = await import('firebase-admin');
  fns = await import('../src/index');
  db = admin.firestore();
});

/** School X: x1 (Aisha), x2 (Bilal, co-teacher Cara). School Y: y1 (Bilal too). solo (Dan) has no school. */
beforeEach(async () => {
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc('organizations/X').set({ memberUserIds: ['headX'] });
  await db.doc('organizations/Y').set({ memberUserIds: ['headY'] });
  const cls = (id: string, teacherId: string, orgId?: string, admins: object[] = []) =>
    db.doc(`classes/${id}`).set({ name: id, teacherId, admins, studentCount: 0, ...(orgId ? { orgId } : {}) });
  await cls('x1', 'aisha', 'X');
  await cls('x2', 'bilal', 'X', [
    { userId: 'cara', inviteStatus: 'accepted' },
    { userId: 'pending', inviteStatus: 'pending' },
  ]);
  await cls('y1', 'bilal', 'Y');
  await cls('solo', 'dan');
  await student('inX', 'Ahmed', ['x1']);
  await student('inY', 'Yusuf', ['y1']);
  await student('inSolo', 'Sana', ['solo']);
  for (const id of ['inX', 'inY', 'inSolo']) await invite(id);
});

afterAll(() => test.cleanup());

describe('findChildren', () => {
  it('shows only this school\'s children', async () => {
    const r = await call('findChildren', 'bilal', { classId: 'x2', email: ' Mum@X.co ' });
    expect(r).toEqual({
      children: [{ studentId: 'inX', firstName: 'Ahmed', lastName: 'Khan', inClass: false }],
      parent: { firstName: 'Mariam', lastName: 'Khan', signedUp: false },
    });
  });

  it('works for co-teachers and the school\'s admins', async () => {
    for (const uid of ['cara', 'headX']) {
      expect(names(await call('findChildren', uid, { classId: 'x2', email: MUM }))).toEqual(['Ahmed']);
    }
  });

  it('refuses everyone else, and a class that does not exist, the same way', async () => {
    for (const uid of ['aisha', 'pending', 'headY', 'stranger']) {
      expect(await code(call('findChildren', uid, { classId: 'x2', email: MUM }))).toBe('permission-denied');
    }
    expect(await code(call('findChildren', 'bilal', { classId: 'nope', email: MUM }))).toBe('permission-denied');
    expect(await code(call('findChildren', null, { classId: 'x2', email: MUM }))).toBe('unauthenticated');
  });

  it('says nothing about an email with an account but no child here', async () => {
    await db.doc('users/other').set({ email: 'other@x.co', firstName: 'Secret', lastName: 'Name' });
    await student('hidden', 'Hidden', ['y1'], [{ ...mum, email: 'other@x.co' }], { parentUserIds: ['other'] });
    expect(await call('findChildren', 'bilal', { classId: 'x2', email: 'other@x.co' })).toEqual({ children: [], parent: null });
  });

  it('finds a linked parent\'s child with no invite left', async () => {
    await db.doc('users/dad').set({ email: 'dad@x.co' });
    await student('dads', 'Hana', ['x1'], [{ ...mum, email: 'Dad@x.co', userId: 'dad' }], { parentUserIds: ['dad'] });
    expect(names(await call('findChildren', 'bilal', { classId: 'x2', email: 'dad@x.co' }))).toEqual(['Hana']);
  });

  it('gives a parent who has signed up the name on their own account', async () => {
    const link = (status: string) => db.doc('students/inX').update({ parents: [{ ...mum, userId: 'mum', inviteStatus: status }] });
    const parent = async () => (await call('findChildren', 'bilal', { classId: 'x2', email: MUM })).parent;
    const typed = { firstName: 'Mariam', lastName: 'Khan', signedUp: false };
    await db.doc('users/mum').set({ email: MUM, firstName: 'Maryam', lastName: 'Ali', pushToken: 'secret' });
    await link('pending');
    expect(await parent()).toEqual(typed);
    await link('accepted');
    expect(await parent()).toEqual({ firstName: 'Maryam', lastName: 'Ali', signedUp: true });
    await db.doc('users/mum').delete();
    expect(await parent()).toEqual(typed);
  });

  it('is not fooled by a user document claiming someone else\'s email', async () => {
    await db.doc('users/liar').set({ email: MUM });
    await student('liars', 'Liar', ['x1'], [{ ...mum, email: 'liar@x.co' }], { parentUserIds: ['liar'] });
    expect(names(await call('findChildren', 'bilal', { classId: 'x2', email: MUM }))).toEqual(['Ahmed']);
  });
});

describe('enrollStudent', () => {
  const enrol = (uid: string, studentId: string, classId = 'x2', email = MUM) =>
    call('enrollStudent', uid, { classId, studentId, email });

  it('puts the same child in both classes, with no copy and no new invite', async () => {
    const before = [await size('students'), await size('invites')];
    expect(await enrol('bilal', 'inX')).toEqual({ status: 'enrolled' });
    expect([await size('students'), await size('invites')]).toEqual(before);
    const s = (await get('students/inX'))!;
    expect(s.classIds.sort()).toEqual(['x1', 'x2']);
    expect(s.classId).toBe('x1');
    expect(s.invitedTeacherIds.sort()).toEqual(['aisha', 'bilal', 'cara']);
    expect((await get('classes/x2'))!.studentCount).toBe(1);
  });

  it('lets the class\'s teachers read the child from the moment the enrolment shows', async () => {
    // The live roster reads the student as soon as the enrolment arrives, and
    // skips one it may not read yet; so both have to arrive together.
    await enrol('bilal', 'inX');
    const appeared = (await db.doc('enrollments/inX_x2').get()).createTime!;
    const then = await db.runTransaction((t) => t.get(db.doc('students/inX')), { readOnly: true, readTime: appeared });
    expect(then.data()!.classIds).toContain('x2');
    expect(then.data()!.invitedTeacherIds).toEqual(expect.arrayContaining(['bilal', 'cara']));
  });

  it('is safe to repeat', async () => {
    await enrol('bilal', 'inX');
    expect(await enrol('bilal', 'inX')).toEqual({ status: 'already-in-class' });
    expect((await get('classes/x2'))!.studentCount).toBe(1);
  });

  it('refuses a guessed id, another school\'s child, and the wrong email', async () => {
    expect(await code(enrol('bilal', 'inY'))).toBe('not-found');
    expect(await code(enrol('bilal', 'inSolo'))).toBe('not-found');
    expect(await code(enrol('bilal', 'inX', 'x2', 'guess@x.co'))).toBe('not-found');
    expect(await code(enrol('stranger', 'inX'))).toBe('permission-denied');
    expect(await size('enrollments')).toBe(3);
  });
});

describe('addStudent', () => {
  it('adds a brother or sister straight away', async () => {
    const r = await call('addStudent', 'cara', form('Maryam'));
    expect(r.status).toBe('added');
    expect(await get(`students/${r.studentId}`)).toMatchObject({
      firstName: 'Maryam', classId: 'x2', classIds: ['x2'], teacherId: 'bilal', invitedTeacherIds: ['bilal', 'cara'],
      parentUserIds: [], parents: [{ email: MUM, inviteStatus: 'pending' }],
    });
    expect(await get(`enrollments/${r.studentId}_x2`)).toMatchObject({ active: true });
    expect((await get('classes/x2'))!.studentCount).toBe(1);
    expect(await size('invites')).toBe(4);
  });

  it('asks first when the name is close, and adds once told it is a different child', async () => {
    const asked = await call('addStudent', 'bilal', form('Ahmad'));
    expect(asked).toEqual({ status: 'similar', children: [{ studentId: 'inX', firstName: 'Ahmed', lastName: 'Khan', inClass: false, email: MUM }] });
    expect(await size('students')).toBe(3);
    expect((await call('addStudent', 'bilal', form('Ahmad', { differentFrom: ['inX'] }))).status).toBe('added');
  });

  it('does not hint that another school has the same child', async () => {
    expect((await call('addStudent', 'bilal', form('Yusuf'))).status).toBe('added');
  });

  it('adds one child when the same form is sent twice, even at once', async () => {
    const [a, b] = await Promise.all([call('addStudent', 'bilal', form('Maryam')), call('addStudent', 'bilal', form('Maryam'))]);
    const c = await call('addStudent', 'bilal', form('Maryam'));
    expect(c.status).toBe('added');
    expect(await size('students')).toBe(4);
    expect(await size('invites')).toBe(4);
    expect((await get('classes/x2'))!.studentCount).toBe(1);
    expect([a.status, b.status]).toEqual(['added', 'added']);
  });

  it('refuses strangers, bad input, and a used request id for another class', async () => {
    expect(await code(call('addStudent', 'aisha', form('Maryam')))).toBe('permission-denied');
    expect(await code(call('addStudent', 'bilal', form('Maryam', { requestId: '../users/me' })))).toBe('invalid-argument');
    expect(await code(call('addStudent', 'bilal', form('Maryam', { student: { firstName: 'A' } })))).toBe('invalid-argument');
    await call('addStudent', 'bilal', form('Maryam'));
    expect(await code(call('addStudent', 'bilal', form('Maryam', { classId: 'y1' })))).toBe('already-exists');
  });
});
