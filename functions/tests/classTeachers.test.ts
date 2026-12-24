/**
 * Co-teachers, handing a class over, closing an account, and the people
 * lookups, invoked for real against the Firestore emulator (see
 * triggers.test.ts for how to run them). Auth accounts are stubbed.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import functionsTest from 'firebase-functions-test';

const PROJECT_ID = 'ilmtrack-functions-test';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const accounts = vi.hoisted(() => new Map<string, { uid: string; emailVerified: boolean }>());
vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    getUserByEmail: async (email: string) => {
      const found = accounts.get(email);
      if (!found) throw Object.assign(new Error('none'), { code: 'auth/user-not-found' });
      return found;
    },
  }),
}));

const test = functionsTest({ projectId: PROJECT_ID });
let fns: typeof import('../src/index');
let db: FirebaseFirestore.Firestore;

type Name =
  | 'addCoTeacher' | 'removeCoTeacher' | 'transferClass' | 'closeTeacherAccount' | 'deleteClassData'
  | 'getOrgPeople' | 'getClassRoster' | 'getParentNames' | 'unlinkStudentParents';
type Wrapped = (req: unknown) => Promise<any>;
const call = (name: Name, uid: string | null, data: object = {}) =>
  (test.wrap(fns[name] as never) as unknown as Wrapped)({ data, auth: uid ? { uid, token: { email: `${uid}@x.co` } } : undefined });
const code = (p: Promise<unknown>) =>
  p.then(() => { throw new Error('expected a refusal'); }, (e: { code?: string }) => e.code);
const get = async (path: string) => (await db.doc(path).get()).data();
/** Run onTeacherRemoved for what a class was and is now, as production would. */
async function trigger(before: FirebaseFirestore.DocumentData) {
  const snap = (d: object) => test.firestore.makeDocumentSnapshot(d, 'classes/c1');
  await (test.wrap(fns.onTeacherRemoved as never) as unknown as Wrapped)({
    data: { before: snap(before), after: snap((await get('classes/c1'))!) }, params: { classId: 'c1' },
  });
}

const teacher = async (uid: string, extra: object = {}, verified = true) => {
  await db.doc(`users/${uid}`).set({ role: 'teacher', firstName: uid, lastName: 'T', email: `${uid}@x.co`, expoPushToken: 'secret', ...extra });
  accounts.set(`${uid}@x.co`, { uid, emailVerified: verified });
};
const co = (uid: string) => ({ email: `${uid}@x.co`, userId: uid, inviteStatus: 'accepted' });

beforeAll(async () => {
  const admin = await import('firebase-admin');
  fns = await import('../src/index');
  db = admin.firestore();
});
afterAll(() => test.cleanup());

/** School X: c1 (omar, co-teacher cara) and c2 (bilal). `solo` is dan's own class. */
beforeEach(async () => {
  accounts.clear();
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc('organizations/X').set({ memberUserIds: ['head'] });
  for (const t of ['omar', 'cara', 'bilal', 'dan', 'head']) await teacher(t);
  await teacher('new');
  await teacher('unproven', {}, false);
  await db.doc('users/omar').update({ classIds: ['c1'] });
  await db.doc('users/cara').update({ adminClassIds: ['c1'] });
  await db.doc('classes/c1').set({ name: 'Hifz', teacherId: 'omar', orgId: 'X', admins: [co('cara')], adminUserIds: ['omar', 'cara'], studentCount: 1 });
  await db.doc('classes/c2').set({ name: 'Arabic', teacherId: 'bilal', orgId: 'X', admins: [], adminUserIds: ['bilal'], studentCount: 0 });
  await db.doc('classes/solo').set({ name: 'Solo', teacherId: 'dan', admins: [], adminUserIds: ['dan'], studentCount: 0 });
  await db.doc('students/s1').set({
    firstName: 'A', lastName: 'K', classId: 'c1', classIds: ['c1'], teacherId: 'omar', invitedTeacherIds: ['omar', 'cara'],
    parents: [{ email: 'mum@x.co', userId: 'mum', inviteStatus: 'accepted' }, { email: 'dad@x.co', inviteStatus: 'pending' }], parentUserIds: ['mum'],
  });
  await db.doc('enrollments/s1_c1').set({ studentId: 's1', classId: 'c1', active: true });
  await db.doc('users/mum').set({ role: 'parent', firstName: 'Mariam', lastName: 'K', email: 'mum@x.co', studentIds: ['s1', 'other'] });
  await db.doc('homework/byOmar').set({ classId: 'c1', studentId: 's1', teacherId: 'omar', invitedTeacherIds: ['omar', 'cara'] });
  await db.doc('attendance/byCara').set({ classId: 'c1', studentId: 's1', teacherId: 'cara', invitedTeacherIds: ['omar', 'cara'] });
});

describe('addCoTeacher', () => {
  it('gives a teacher with an account the class and its records', async () => {
    expect(await call('addCoTeacher', 'omar', { classId: 'c1', email: ' New@x.co ' })).toEqual({ status: 'accepted' });
    expect((await get('classes/c1'))!.adminUserIds).toEqual(['omar', 'cara', 'new']);
    expect((await get('homework/byOmar'))!.invitedTeacherIds).toContain('new');
    expect((await get('students/s1'))!.invitedTeacherIds).toContain('new');
    expect((await get('users/new'))!.adminClassIds).toEqual(['c1']);
    expect((await db.collection('adminInvites').get()).docs.map((d) => d.data())).toMatchObject([{ email: 'new@x.co', status: 'accepted', userId: 'new' }]);
  });

  it('waits for someone with no account, an unverified one, or a parent account', async () => {
    accounts.set('mum@x.co', { uid: 'mum', emailVerified: true });
    for (const email of ['nobody@x.co', 'unproven@x.co', 'mum@x.co']) {
      expect(await call('addCoTeacher', 'omar', { classId: 'c1', email })).toEqual({ status: 'pending' });
    }
    expect((await get('classes/c1'))!.adminUserIds).toEqual(['omar', 'cara']);
  });

  it("refuses other teachers, the owner's own address, and someone already there", async () => {
    for (const uid of ['cara', 'dan']) {
      expect(await code(call('addCoTeacher', uid, { classId: 'c1', email: 'new@x.co' }))).toBe('permission-denied');
    }
    expect(await code(call('addCoTeacher', null, { classId: 'c1', email: 'new@x.co' }))).toBe('unauthenticated');
    expect(await code(call('addCoTeacher', 'omar', { classId: 'c1', email: 'omar@x.co' }))).toBe('already-exists');
    expect(await code(call('addCoTeacher', 'omar', { classId: 'c1', email: 'CARA@x.co' }))).toBe('already-exists');
    expect(await code(call('addCoTeacher', 'head', { classId: 'solo', email: 'new@x.co' }))).toBe('permission-denied');
  });

  it("lets the school's admin add a teacher, themselves included", async () => {
    for (const email of ['new@x.co', 'head@x.co']) {
      expect(await call('addCoTeacher', 'head', { classId: 'c1', email })).toEqual({ status: 'accepted' });
    }
    expect((await get('classes/c1'))!.adminUserIds).toEqual(['omar', 'cara', 'new', 'head']);
  });
});

describe('removeCoTeacher', () => {
  it('takes them off the class, its records and their invite', async () => {
    await db.collection('adminInvites').add({ email: 'cara@x.co', classId: 'c1', status: 'accepted', userId: 'cara' });
    const before = (await get('classes/c1'))!;
    expect(await call('removeCoTeacher', 'omar', { classId: 'c1', email: 'cara@x.co' })).toEqual({ removed: true });
    await trigger(before);
    expect((await get('classes/c1'))!.adminUserIds).toEqual(['omar']);
    expect((await get('homework/byOmar'))!.invitedTeacherIds).toEqual(['omar']);
    expect((await get('students/s1'))!.invitedTeacherIds).toEqual(['omar']);
    expect((await get('users/cara'))!.adminClassIds).toEqual([]);
    expect((await db.collection('adminInvites').get()).size).toBe(0);
    expect(await code(call('removeCoTeacher', 'cara', { classId: 'c1', email: 'omar@x.co' }))).toBe('permission-denied');
  });
});

describe('transferClass', () => {
  it('makes a co-teacher the owner and keeps the old one as co-teacher', async () => {
    const before = (await get('classes/c1'))!;
    await call('transferClass', 'head', { classId: 'c1', toUserId: 'cara' });
    await trigger(before);
    const cls = (await get('classes/c1'))!;
    expect(cls.teacherId).toBe('cara');
    expect(cls.admins).toMatchObject([{ email: 'omar@x.co', userId: 'omar', inviteStatus: 'accepted' }]);
    expect(cls.adminUserIds.sort()).toEqual(['cara', 'omar']);
    expect((await get('students/s1'))).toMatchObject({ teacherId: 'cara', classIds: ['c1'] });
    for (const path of ['homework/byOmar', 'attendance/byCara']) {
      expect((await get(path))!.invitedTeacherIds.sort()).toEqual(['cara', 'omar']);
    }
    expect((await get('homework/byOmar'))!.teacherId).toBe('omar');
    expect((await get('users/omar'))).toMatchObject({ classIds: [], adminClassIds: ['c1'] });
    expect((await get('users/cara'))).toMatchObject({ classIds: ['c1'], adminClassIds: [] });
  });

  it('then lets the admin take the old owner off, who keeps nothing', async () => {
    let before = (await get('classes/c1'))!;
    await call('transferClass', 'head', { classId: 'c1', toUserId: 'bilal' });
    await trigger(before);
    before = (await get('classes/c1'))!;
    await call('removeCoTeacher', 'head', { classId: 'c1', email: 'omar@x.co' });
    await trigger(before);
    expect((await get('classes/c1'))!.adminUserIds.sort()).toEqual(['bilal', 'cara']);
    expect(await get('homework/byOmar')).toMatchObject({ teacherId: 'bilal', invitedTeacherIds: ['cara', 'bilal'] });
    expect((await get('attendance/byCara'))!.teacherId).toBe('cara');
    expect((await get('students/s1'))!.invitedTeacherIds.sort()).toEqual(['bilal', 'cara']);
  });

  it("is only for the school's admins, their classes, and people at the school", async () => {
    for (const uid of ['omar', 'cara', 'dan']) {
      expect(await code(call('transferClass', uid, { classId: 'c1', toUserId: 'cara' }))).toBe('permission-denied');
    }
    expect(await code(call('transferClass', 'head', { classId: 'solo', toUserId: 'cara' }))).toBe('permission-denied');
    expect(await code(call('transferClass', 'head', { classId: 'c1', toUserId: 'dan' }))).toBe('not-found');
    expect(await code(call('transferClass', 'head', { classId: 'c1', toUserId: 'omar' }))).toBe('failed-precondition');
  });
});

describe('closeTeacherAccount', () => {
  const members = async () => (await get('organizations/X'))!.members;
  beforeEach(() => db.doc('organizations/X').update({ members: [{ userId: 'head', email: 'head@x.co', role: 'owner' }] }));

  it("gives a school's class to its admin with everything in it, and deletes their own", async () => {
    await db.doc('classes/own').set({ name: 'Own', teacherId: 'omar', admins: [], studentCount: 0 });
    const before = (await get('classes/c1'))!;
    await call('closeTeacherAccount', 'omar');
    await trigger(before);
    expect(await get('classes/c1')).toMatchObject({ teacherId: 'head', orgId: 'X', adminUserIds: ['head', 'cara'] });
    expect(await get('homework/byOmar')).toMatchObject({ teacherId: 'head', invitedTeacherIds: ['cara', 'head'] });
    expect((await get('students/s1'))!.teacherId).toBe('head');
    expect((await get('users/mum'))!.studentIds).toContain('s1');
    expect(await get('classes/own')).toBeUndefined();
    expect(await get('users/omar')).toBeUndefined();
    expect(await call('closeTeacherAccount', 'omar')).toEqual({ status: 'closed' }); // safe to repeat
  });

  it("changes nothing until a school's only admin names the next, who then gets their classes", async () => {
    await db.doc('classes/c2').update({ teacherId: 'head', adminUserIds: ['head'] });
    for (const nextAdmins of [undefined, {}, { X: 'dan' }, { X: 'mum' }, { X: 'head' }]) {
      expect(await code(call('closeTeacherAccount', 'head', { nextAdmins }))).toBe('failed-precondition');
    }
    expect((await get('organizations/X'))!.memberUserIds).toEqual(['head']);
    expect(await get('users/head')).toBeDefined();
    await call('closeTeacherAccount', 'head', { nextAdmins: { X: 'cara' } });
    expect(await members()).toEqual([{ userId: 'cara', email: 'cara@x.co', role: 'owner' }]);
    expect((await get('organizations/X'))!.memberUserIds).toEqual(['cara']);
    expect((await get('classes/c2'))!.teacherId).toBe('cara');
  });

  it('asks nothing when the school has another admin, who becomes its owner', async () => {
    await db.doc('organizations/X').update({
      memberUserIds: ['head', 'bilal'], members: [...(await members()), { userId: 'bilal', email: 'bilal@x.co', role: 'admin' }],
    });
    await call('closeTeacherAccount', 'head');
    expect(await members()).toEqual([{ userId: 'bilal', email: 'bilal@x.co', role: 'owner' }]);
  });

  it("doesn't count an admin whose account is gone", async () => {
    await db.doc('organizations/X').update({
      memberUserIds: ['head', 'ghost'], members: [...(await members()), { userId: 'ghost', email: 'ghost@x.co', role: 'admin' }],
    });
    expect(await code(call('closeTeacherAccount', 'head'))).toBe('failed-precondition');
  });

  it('gives the class to a co-teacher when the school has no admin', async () => {
    await db.doc('organizations/X').update({ members: [], memberUserIds: [] });
    await call('closeTeacherAccount', 'omar');
    expect((await get('classes/c1'))!.teacherId).toBe('cara');
  });

  it('lets the last person at a school go, with its classes', async () => {
    await db.doc('organizations/Y').set({ name: 'Y', memberUserIds: ['dan'], members: [{ userId: 'dan', email: 'dan@x.co', role: 'owner' }] });
    await db.doc('classes/solo').update({ orgId: 'Y' });
    await call('closeTeacherAccount', 'dan');
    expect(await get('classes/solo')).toBeUndefined();
    expect((await get('organizations/Y'))!.members).toEqual([]);
  });

  it('deletes their own classes and leaves the ones they co-teach', async () => {
    await db.doc('classes/mine').set({ name: 'Mine', teacherId: 'cara', admins: [], studentCount: 0 });
    await call('closeTeacherAccount', 'cara');
    expect(await get('classes/mine')).toBeUndefined();
    expect((await get('classes/c1'))!.adminUserIds).toEqual(['omar']);
    expect(await get('users/cara')).toBeUndefined();
    expect(await get('students/s1')).toBeDefined();
  });

  it('is not for parents', async () => {
    expect(await code(call('closeTeacherAccount', 'mum'))).toBe('failed-precondition');
  });
});

describe('deleteClassData', () => {
  it("lets only the school's admins delete its class", async () => {
    for (const uid of ['omar', 'cara', 'dan']) expect(await code(call('deleteClassData', uid, { classId: 'c1' }))).toBe('permission-denied');
    expect(await get('homework/byOmar')).toBeDefined();
    await call('deleteClassData', 'head', { classId: 'c1' });
    expect(await get('classes/c1')).toBeUndefined();
    expect(await get('students/s1')).toBeUndefined();
  });

  it('lets a teacher delete a class of their own, and no one else', async () => {
    expect(await code(call('deleteClassData', 'head', { classId: 'solo' }))).toBe('permission-denied');
    await call('deleteClassData', 'dan', { classId: 'solo' });
    expect(await get('classes/solo')).toBeUndefined();
  });
});

describe('getOrgPeople', () => {
  const names = (r: { people: { uid: string }[] }) => r.people.map((p) => p.uid).sort();
  it('gives admins the names of people at their school, and nothing else about them', async () => {
    const all = await call('getOrgPeople', 'head', { orgId: 'X', uids: ['head', 'dan', 'mum'], teachers: true });
    expect(names(all)).toEqual(['bilal', 'cara', 'head', 'omar']);
    expect(all.people[0]).toEqual({ uid: expect.any(String), firstName: expect.any(String), lastName: 'T', email: expect.any(String) });
  });
  it('includes someone who has left but has hours there', async () => {
    await db.collection('timeEntries').add({ orgId: 'X', teacherId: 'dan' });
    expect(names(await call('getOrgPeople', 'head', { orgId: 'X', uids: ['dan'] }))).toEqual(['dan']);
  });
  it('refuses everyone else', async () => {
    expect(await code(call('getOrgPeople', 'omar', { orgId: 'X' }))).toBe('permission-denied');
    expect(await code(call('getOrgPeople', 'head', { orgId: 'nope' }))).toBe('permission-denied');
  });
});

describe('getClassRoster', () => {
  it("gives the school's admins the names in its class, and no one else", async () => {
    expect(await call('getClassRoster', 'head', { classId: 'c1' })).toEqual({
      students: [{ id: 's1', firstName: 'A', lastName: 'K', parentCount: 2 }],
    });
    expect(await call('getClassRoster', 'head', { classId: 'c2' })).toEqual({ students: [] });
    for (const uid of ['omar', 'dan', 'mum']) expect(await code(call('getClassRoster', uid, { classId: 'c1' }))).toBe('permission-denied');
    for (const classId of ['solo', 'gone', undefined]) expect(await code(call('getClassRoster', 'head', { classId }))).toBe('permission-denied');
  });
});

describe('parents of a student', () => {
  it("shows the student's teachers the names parents signed up with", async () => {
    expect(await call('getParentNames', 'cara', { studentId: 's1' })).toEqual({ names: { mum: { firstName: 'Mariam', lastName: 'K' } } });
    for (const uid of ['bilal', 'mum']) expect(await code(call('getParentNames', uid, { studentId: 's1' }))).toBe('permission-denied');
  });

  it('unlinks only the parents named, and withdraws their invites', async () => {
    for (const email of ['mum@x.co', 'dad@x.co']) await db.doc(`invites/${email}`).set({ email, studentId: 's1' });
    await db.doc('invites/sibling').set({ email: 'mum@x.co', studentId: 'other' });
    expect(await call('unlinkStudentParents', 'cara', { studentId: 's1', emails: ['MUM@x.co', 'stranger@x.co'] })).toEqual({ unlinked: 1 });
    expect((await get('users/mum'))!.studentIds).toEqual(['other']);
    expect((await db.collection('invites').get()).docs.map((d) => d.id).sort()).toEqual(['dad@x.co', 'sibling']);
    expect(await code(call('unlinkStudentParents', 'bilal', { studentId: 's1', emails: ['dad@x.co'] }))).toBe('permission-denied');
  });
});
