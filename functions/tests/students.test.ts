/**
 * Editing a student: name and parents, for a class's teachers and its
 * school's admins, invoked for real against the Firestore emulator (see
 * triggers.test.ts for how to run them).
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

type Name = 'getSchoolStudent' | 'updateStudentName' | 'saveParent' | 'removeParent' | 'getClassTeachers' | 'deleteStudentData';
type Wrapped = (req: unknown) => Promise<any>;
const call = (name: Name, uid: string | null, data: object = {}) =>
  (test.wrap(fns[name] as never) as unknown as Wrapped)({
    data: { classId: 'c1', studentId: 's1', ...data }, auth: uid ? { uid, token: {} } : undefined,
  });
const code = (p: Promise<unknown>) =>
  p.then(() => { throw new Error('expected a refusal'); }, (e: { code?: string }) => e.code);
const get = async (path: string) => (await db.doc(path).get()).data();
const invites = async () => (await db.collection('invites').get()).docs.map((d) => d.data().email).sort();

beforeAll(async () => {
  const admin = await import('firebase-admin');
  fns = await import('../src/index');
  db = admin.firestore();
});
afterAll(() => test.cleanup());

/** School X: c1 (omar, co-teacher cara), c2 (bilal). s1 is in both, and in dan's class outside the school. */
beforeEach(async () => {
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc('organizations/X').set({ memberUserIds: ['head'] });
  await db.doc('organizations/Y').set({ memberUserIds: ['other-head'] });
  for (const t of ['omar', 'cara', 'bilal', 'dan', 'head']) {
    await db.doc(`users/${t}`).set({ role: 'teacher', firstName: t, lastName: 'T', email: `${t}@x.co`, expoPushToken: 'secret' });
  }
  await db.doc('classes/c1').set({
    name: 'Hifz', teacherId: 'omar', orgId: 'X', studentCount: 7,
    admins: [{ email: 'cara@x.co', userId: 'cara', inviteStatus: 'accepted' }, { email: 'zed@x.co', inviteStatus: 'pending' }],
  });
  await db.doc('classes/c2').set({ name: 'Arabic', teacherId: 'bilal', orgId: 'X', admins: [], studentCount: 1 });
  await db.doc('classes/own').set({ name: 'Private', teacherId: 'dan', admins: [], studentCount: 1 });
  await db.doc('students/s1').set({
    firstName: 'A', lastName: 'K', classId: 'c1', classIds: ['c1', 'c2', 'own'], teacherId: 'omar', invitedTeacherIds: ['omar', 'cara', 'bilal', 'dan'],
    parents: [
      { firstName: 'Mum', lastName: 'K', email: 'mum@x.co', userId: 'mum', inviteStatus: 'accepted' },
      { firstName: 'Dad', lastName: 'K', email: 'dad@x.co', inviteStatus: 'pending' },
    ],
    parentUserIds: ['mum'],
  });
  for (const c of ['c1', 'c2', 'own']) await db.doc(`enrollments/s1_${c}`).set({ studentId: 's1', classId: c, active: true });
  await db.doc('users/mum').set({ role: 'parent', firstName: 'Mariam', lastName: 'K', email: 'mum@x.co', studentIds: ['s1', 'sib'] });
  for (const email of ['mum@x.co', 'dad@x.co']) await db.collection('invites').add({ email, studentId: 's1', status: 'pending' });
  await db.collection('invites').add({ email: 'mum@x.co', studentId: 'sib', status: 'accepted' });
  await db.doc('homework/h1').set({ classId: 'c1', studentId: 's1', parentUserIds: ['mum'] });
  await db.doc('attendance/a1').set({ classId: 'own', studentId: 's1', parentUserIds: ['mum'] });
  await db.doc('homework/sib').set({ classId: 'c1', studentId: 'sib', parentUserIds: ['mum'] });
});

describe('who may', () => {
  const PARENT = { firstName: 'N', lastName: 'K', email: 'n@x.co' };
  it("refuses strangers, parents, another school's admin and other classes", async () => {
    for (const [name, data] of [['updateStudentName', { firstName: 'Z', lastName: 'Z' }], ['saveParent', PARENT], ['removeParent', { email: 'dad@x.co' }], ['getSchoolStudent', {}]] as const) {
      for (const uid of ['mum', 'other-head', 'dan', 'nobody']) expect(await code(call(name, uid, data))).toBe('permission-denied');
      expect(await code(call(name, null, data))).toBe('unauthenticated');
      // Their own class, but the student isn't in it; and one that isn't there.
      await db.doc('classes/empty').set({ name: 'E', teacherId: 'omar', orgId: 'X' });
      for (const at of [{ classId: 'empty' }, { classId: 'gone' }, { studentId: 'gone' }, { classId: 'a/b' }]) {
        expect(await code(call(name, 'omar', { ...data, ...at }))).toBe('permission-denied');
      }
    }
    expect((await get('students/s1'))!.parents).toHaveLength(2);
  });

  it("lets the owner, a co-teacher and the school's admin rename", async () => {
    for (const uid of ['omar', 'cara', 'head']) {
      await call('updateStudentName', uid, { firstName: ` ${uid} `, lastName: 'New' });
      expect(await get('students/s1')).toMatchObject({ firstName: uid, lastName: 'New' });
    }
    expect(await code(call('updateStudentName', 'omar', { firstName: ' ', lastName: 'New' }))).toBe('invalid-argument');
  });
});

describe('getSchoolStudent', () => {
  it("shows the school's classes only, and parents by the name they signed up with", async () => {
    expect(await call('getSchoolStudent', 'head')).toEqual({
      firstName: 'A', lastName: 'K',
      parents: [
        { firstName: 'Mariam', lastName: 'K', email: 'mum@x.co', inviteStatus: 'accepted' },
        { firstName: 'Dad', lastName: 'K', email: 'dad@x.co', inviteStatus: 'pending' },
      ],
      classes: [{ id: 'c2', name: 'Arabic', teacherName: 'bilal T' }, { id: 'c1', name: 'Hifz', teacherName: 'omar T' }],
    });
  });
  it('is not for its teachers', async () => {
    expect(await code(call('getSchoolStudent', 'omar'))).toBe('permission-denied');
  });
});

describe('saveParent', () => {
  it('adds a second parent and invites them, but never a third', async () => {
    await call('removeParent', 'omar', { email: 'dad@x.co' });
    expect(await call('saveParent', 'head', { firstName: 'New', lastName: 'K', email: ' New@X.co ' })).toEqual({ status: 'invited' });
    expect((await get('students/s1'))!.parents[1]).toEqual({ firstName: 'New', lastName: 'K', email: 'new@x.co', inviteStatus: 'pending' });
    expect((await get('students/s1'))!.parentUserIds).toEqual(['mum']);
    expect(await invites()).toEqual(['mum@x.co', 'mum@x.co', 'new@x.co']);
    expect(await code(call('saveParent', 'omar', { firstName: 'T', lastName: 'K', email: 't@x.co' }))).toBe('failed-precondition');
  });

  it('renames someone who has only been invited, with no new email', async () => {
    expect(await call('saveParent', 'omar', { replaces: 'dad@x.co', firstName: 'Father', lastName: 'K', email: 'DAD@x.co' })).toEqual({ status: 'saved' });
    expect((await get('students/s1'))!.parents[1]).toMatchObject({ firstName: 'Father', inviteStatus: 'pending' });
    expect((await invites()).filter((e) => e === 'dad@x.co')).toHaveLength(1);
  });

  it("doesn't rename someone who has signed up", async () => {
    await call('saveParent', 'omar', { replaces: 'mum@x.co', firstName: 'Hacked', lastName: 'K', email: 'mum@x.co' });
    expect((await get('students/s1'))!.parents[0]).toMatchObject({ firstName: 'Mum', userId: 'mum', inviteStatus: 'accepted' });
  });

  it('a new email takes the old parent off everything of this child, and nothing else', async () => {
    expect(await call('saveParent', 'omar', { replaces: 'mum@x.co', firstName: 'Aunt', lastName: 'K', email: 'aunt@x.co' })).toEqual({ status: 'invited' });
    const s = (await get('students/s1'))!;
    expect(s.parents.map((p: { email: string }) => p.email)).toEqual(['aunt@x.co', 'dad@x.co']);
    expect(s.parents[0]).not.toHaveProperty('userId');
    expect(s.parentUserIds).toEqual([]);
    expect((await get('homework/h1'))!.parentUserIds).toEqual([]);
    expect((await get('attendance/a1'))!.parentUserIds).toEqual([]);
    expect((await get('homework/sib'))!.parentUserIds).toEqual(['mum']);
    expect((await get('users/mum'))!.studentIds).toEqual(['sib']);
    expect(await invites()).toEqual(['aunt@x.co', 'dad@x.co', 'mum@x.co']);
  });

  it('refuses the other parent’s email, one no longer listed, and a bad one, changing nothing', async () => {
    const p = { firstName: 'X', lastName: 'K' };
    expect(await code(call('saveParent', 'omar', { ...p, replaces: 'mum@x.co', email: 'dad@x.co' }))).toBe('already-exists');
    expect(await code(call('saveParent', 'omar', { ...p, replaces: 'gone@x.co', email: 'x@x.co' }))).toBe('not-found');
    expect(await code(call('saveParent', 'omar', { ...p, email: 'nope' }))).toBe('invalid-argument');
    expect((await get('homework/h1'))!.parentUserIds).toEqual(['mum']);
    expect((await get('users/mum'))!.studentIds).toEqual(['s1', 'sib']);
  });
});

describe('removeParent', () => {
  it('takes away access, is safe to repeat, and keeps the last one', async () => {
    for (let i = 0; i < 2; i++) expect(await call('removeParent', 'head', { email: 'mum@x.co' })).toEqual({ status: 'removed' });
    expect((await get('students/s1'))!.parentUserIds).toEqual([]);
    expect((await get('homework/h1'))!.parentUserIds).toEqual([]);
    expect(await invites()).toEqual(['dad@x.co', 'mum@x.co']);
    expect(await code(call('removeParent', 'omar', { email: 'dad@x.co' }))).toBe('failed-precondition');
  });

  it('works when the parent has deleted their account', async () => {
    await db.doc('users/mum').delete();
    expect(await call('removeParent', 'omar', { email: 'mum@x.co' })).toEqual({ status: 'removed' });
  });
});

describe('getClassTeachers', () => {
  it('names the owner and signed-up co-teachers, and nothing private', async () => {
    for (const uid of ['omar', 'cara', 'head']) {
      const { teachers } = await call('getClassTeachers', uid);
      expect(teachers).toEqual([
        { uid: 'omar', firstName: 'omar', lastName: 'T', email: 'omar@x.co' },
        { uid: 'cara', firstName: 'cara', lastName: 'T', email: 'cara@x.co' },
      ]);
    }
    for (const uid of ['bilal', 'mum', 'other-head']) expect(await code(call('getClassTeachers', uid))).toBe('permission-denied');
  });
});

describe('deleteStudentData for a school admin', () => {
  it('takes the student out of this class and counts who is left', async () => {
    expect(await code(call('deleteStudentData', 'other-head'))).toBe('permission-denied');
    expect(await call('deleteStudentData', 'head', { recount: true })).toMatchObject({ studentDeleted: false, deletedHomework: 1 });
    expect((await get('classes/c1'))!.studentCount).toBe(0);
    expect(await get('attendance/a1')).toBeTruthy();
  });
  it('leaves the count to apps that take one off themselves', async () => {
    await call('deleteStudentData', 'omar');
    expect((await get('classes/c1'))!.studentCount).toBe(7);
  });
});
