/**
 * A student in two classes: deleting them from one, deleting a class, and
 * keeping the student document in step with enrollments. Invoked for real
 * against the Firestore emulator (see triggers.test.ts for how to run them).
 * No trigger fires by itself here; each is called where the test needs it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import functionsTest from 'firebase-functions-test';

const PROJECT_ID = 'ilmtrack-functions-test';
const EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8280';
process.env.FIRESTORE_EMULATOR_HOST = EMULATOR;
process.env.GCLOUD_PROJECT = PROJECT_ID;

const test = functionsTest({ projectId: PROJECT_ID });

let fns: typeof import('../src/index');
let core: typeof import('../src/studentClasses');
let db: FirebaseFirestore.Firestore;

type Wrapped = (req: unknown) => Promise<unknown>;
const call = (fn: unknown, uid: string, data: object) =>
  (test.wrap(fn as never) as unknown as Wrapped)({ data, auth: { uid, token: {} } });

const removeFrom = (classId: string, uid: string, studentId = 'both') =>
  call(fns.deleteStudentData, uid, { studentId, classId });

const get = async (path: string) => (await db.doc(path).get()).data();
const ids = async (col: string) => (await db.collection(col).get()).docs.map((d) => d.id).sort();

const enrol = (studentId: string, classId: string) =>
  db.doc(`enrollments/${studentId}_${classId}`).set({ studentId, classId, active: true });

const accepted = (uid: string) => ({ email: `${uid}@x.co`, userId: uid, inviteStatus: 'accepted' });

/** Classes a (ownerA + coA) and b (ownerB). `both` is in both, `onlyA` in a. */
beforeEach(async () => {
  await fetch(`http://${EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, { method: 'DELETE' });
  await db.doc('classes/a').set({ name: 'A', teacherId: 'ownerA', admins: [accepted('coA')], studentCount: 2 });
  await db.doc('classes/b').set({ name: 'B', teacherId: 'ownerB', admins: [], studentCount: 1 });
  for (const uid of ['ownerA', 'coA', 'ownerB']) await db.doc(`users/${uid}`).set({ role: 'teacher', classIds: ['a', 'b'] });
  await db.doc('users/mum').set({ role: 'parent', studentIds: ['both', 'onlyA'] });

  const mum = { firstName: 'M', lastName: 'P', email: 'mum@x.co', userId: 'mum', inviteStatus: 'accepted' };
  const dad = { firstName: 'D', lastName: 'P', email: 'dad@x.co', inviteStatus: 'pending' };
  // As the migration left it: filed under a, no classIds yet.
  await db.doc('students/both').set({
    firstName: 'B', lastName: 'P', classId: 'a', teacherId: 'ownerA', parents: [mum, dad],
    parentUserIds: ['mum'], invitedTeacherIds: ['ownerA', 'coA', 'ownerB'],
  });
  await db.doc('students/onlyA').set({
    firstName: 'O', lastName: 'P', classId: 'a', teacherId: 'ownerA', parents: [mum],
    parentUserIds: ['mum'], invitedTeacherIds: ['ownerA', 'coA'],
  });
  await enrol('both', 'a');
  await enrol('both', 'b');
  await enrol('onlyA', 'a');
  for (const col of ['homework', 'attendance']) {
    await db.doc(`${col}/both-a`).set({ studentId: 'both', classId: 'a' });
    await db.doc(`${col}/both-b`).set({ studentId: 'both', classId: 'b' });
    await db.doc(`${col}/onlyA-a`).set({ studentId: 'onlyA', classId: 'a' });
  }
  await db.doc('invites/both-mum').set({ email: 'mum@x.co', studentId: 'both', status: 'accepted' });
  await db.doc('invites/both-dad').set({ email: 'dad@x.co', studentId: 'both', status: 'pending' });
  await db.doc('invites/onlyA-mum').set({ email: 'mum@x.co', studentId: 'onlyA', status: 'accepted' });
});

beforeAll(async () => {
  const admin = await import('firebase-admin');
  fns = await import('../src/index');
  core = await import('../src/studentClasses');
  db = admin.firestore();
});
afterAll(() => test.cleanup());

describe('deleteStudentData', () => {
  it("someone in another class only leaves this one: the other class's records stay", async () => {
    expect(await removeFrom('a', 'ownerA')).toEqual({ deletedHomework: 1, deletedAttendance: 1, studentDeleted: false });

    expect(await ids('homework')).toEqual(['both-b', 'onlyA-a']);
    expect(await ids('attendance')).toEqual(['both-b', 'onlyA-a']);
    expect(await ids('enrollments')).toEqual(['both_b', 'onlyA_a']);
  });

  it('they move to the class they stay in, and the class they left loses access', async () => {
    await removeFrom('a', 'coA');
    expect(await get('students/both')).toMatchObject({
      classId: 'b', classIds: ['b'], teacherId: 'ownerB', invitedTeacherIds: ['ownerB'], parentUserIds: ['mum'],
    });
  });

  it('works from the class they are not filed under too', async () => {
    await removeFrom('b', 'ownerB');
    expect(await ids('homework')).toEqual(['both-a', 'onlyA-a']);
    expect(await get('students/both')).toMatchObject({
      classId: 'a', classIds: ['a'], teacherId: 'ownerA', invitedTeacherIds: ['ownerA', 'coA'],
    });
  });

  it('their parents keep them', async () => {
    await removeFrom('a', 'ownerA');
    expect((await get('users/mum'))!.studentIds.sort()).toEqual(['both', 'onlyA']);
    expect(await ids('invites')).toEqual(['both-dad', 'both-mum', 'onlyA-mum']);
  });

  it('puts parents back when an older build unlinked them first', async () => {
    // What builds up to 1.16 do before calling this.
    await db.doc('users/mum').update({ studentIds: ['onlyA'] });
    await db.doc('invites/both-mum').delete();
    await db.doc('invites/both-dad').delete();

    await removeFrom('a', 'ownerA');

    expect((await get('users/mum'))!.studentIds.sort()).toEqual(['both', 'onlyA']);
    const invites = (await db.collection('invites').where('studentId', '==', 'both').get()).docs.map((d) => d.data());
    // Dad hasn't signed up, so he needs his invite; not a second email.
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({ email: 'dad@x.co', status: 'pending', emailBatched: true, teacherId: 'ownerB' });
  });

  it('their only class: the student, records, invites and parent link all go', async () => {
    expect(await removeFrom('a', 'ownerA', 'onlyA')).toMatchObject({ studentDeleted: true });
    expect(await get('students/onlyA')).toBeUndefined();
    expect(await ids('homework')).toEqual(['both-a', 'both-b']);
    expect(await ids('enrollments')).toEqual(['both_a', 'both_b']);
    expect(await ids('invites')).toEqual(['both-dad', 'both-mum']);
    expect((await get('users/mum'))!.studentIds).toEqual(['both']);
  });

  it('leaving both classes, one after the other, deletes them', async () => {
    await removeFrom('a', 'ownerA');
    expect(await removeFrom('b', 'ownerB')).toMatchObject({ studentDeleted: true });
    expect(await get('students/both')).toBeUndefined();
    expect(await ids('homework')).toEqual(['onlyA-a']);
    expect((await get('users/mum'))!.studentIds).toEqual(['onlyA']);
  });

  it('an enrolment left by a deleted class does not keep a student alive', async () => {
    await enrol('onlyA', 'gone');
    expect(await removeFrom('a', 'ownerA', 'onlyA')).toMatchObject({ studentDeleted: true });
    expect(await ids('enrollments')).toEqual(['both_a', 'both_b']);
  });

  it('deletes more records than one batch holds', async () => {
    const writer = db.bulkWriter();
    for (let i = 0; i < 520; i++) writer.set(db.doc(`attendance/x${i}`), { studentId: 'onlyA', classId: 'a' });
    await writer.close();
    expect(await removeFrom('a', 'ownerA', 'onlyA')).toMatchObject({ deletedAttendance: 521 });
    expect(await ids('attendance')).toEqual(['both-a', 'both-b']);
  });

  it("refuses another class's teacher, and a class the student isn't in", async () => {
    await expect(removeFrom('a', 'ownerB')).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(removeFrom('b', 'ownerB', 'onlyA')).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(await ids('students')).toEqual(['both', 'onlyA']);
  });
});

describe('deleteClassData', () => {
  it('deletes its own students and keeps the ones in another class', async () => {
    expect(await call(fns.deleteClassData, 'ownerA', { classId: 'a' })).toEqual({
      deletedStudents: 1, deletedHomework: 2, deletedAttendance: 2,
    });
    expect(await ids('students')).toEqual(['both']);
    expect(await ids('homework')).toEqual(['both-b']);
    expect(await ids('enrollments')).toEqual(['both_b']);
    expect(await get('students/both')).toMatchObject({ classId: 'b', classIds: ['b'], teacherId: 'ownerB', invitedTeacherIds: ['ownerB'] });
    expect((await get('users/mum'))!.studentIds).toEqual(['both']);
    expect(await get('classes/a')).toBeUndefined();
  });

  it('the class they are not filed under: they stay where they are', async () => {
    await call(fns.deleteClassData, 'ownerB', { classId: 'b' });
    expect(await ids('students')).toEqual(['both', 'onlyA']);
    expect(await ids('homework')).toEqual(['both-a', 'onlyA-a']);
    expect(await get('students/both')).toMatchObject({ classId: 'a', classIds: ['a'], invitedTeacherIds: ['ownerA', 'coA'] });
  });

  it('deleting both classes, as deleting a teacher account does, leaves nothing behind', async () => {
    await call(fns.deleteClassData, 'ownerA', { classId: 'a' });
    await call(fns.deleteClassData, 'ownerB', { classId: 'b' });
    for (const col of ['students', 'homework', 'attendance', 'enrollments', 'invites', 'classes']) {
      expect(await ids(col), col).toEqual([]);
    }
  });
});

describe('syncStudentClasses', () => {
  const enrolmentWritten = (studentId: string) =>
    (test.wrap(fns.syncStudentClassesOnEnrollment as never) as unknown as Wrapped)({
      data: test.makeChange(
        test.firestore.makeDocumentSnapshot({}, `enrollments/${studentId}_b`),
        test.firestore.makeDocumentSnapshot({ studentId, classId: 'b', active: true }, `enrollments/${studentId}_b`)
      ),
      params: { enrollmentId: `${studentId}_b` },
    });

  it('a second enrolment adds the class and its teachers, and keeps the first class first', async () => {
    await enrol('onlyA', 'b');
    await enrolmentWritten('onlyA');
    expect(await get('students/onlyA')).toMatchObject({
      classId: 'a', classIds: ['a', 'b'], teacherId: 'ownerA', invitedTeacherIds: ['ownerA', 'coA', 'ownerB'],
      firstName: 'O', parentUserIds: ['mum'],
    });
  });

  it("corrects a copied student that still named the other class's owner", async () => {
    await db.doc('students/copy').set({ classId: 'b', teacherId: 'ownerA', invitedTeacherIds: ['ownerB'] });
    await enrol('copy', 'b');
    await enrolmentWritten('copy');
    expect(await get('students/copy')).toMatchObject({ teacherId: 'ownerB', invitedTeacherIds: ['ownerB'] });
  });

  it('leaves a student with no enrolment, or no document, alone', async () => {
    await db.doc('enrollments/onlyA_a').delete();
    const before = await get('students/onlyA');
    await core.syncStudentClasses('onlyA');
    expect(await get('students/onlyA')).toEqual(before);
    await expect(core.syncStudentClasses('nobody')).resolves.toBeUndefined();
    expect(await get('students/nobody')).toBeUndefined();
  });

  const teachersChanged = async (classId: string, before: unknown[], after: unknown[]) => {
    const cls = (await get(`classes/${classId}`))!;
    await db.doc(`classes/${classId}`).update({ admins: after });
    const snap = (admins: unknown[]) => test.firestore.makeDocumentSnapshot({ ...cls, admins } as never, `classes/${classId}`);
    await (test.wrap(fns.onTeacherRemoved as never) as unknown as Wrapped)({
      data: test.makeChange(snap(before), snap(after)), params: { classId },
    });
  };

  it('a new co-teacher reaches a student filed under another class', async () => {
    await teachersChanged('b', [], [accepted('coB')]);
    expect((await get('students/both'))!.invitedTeacherIds).toContain('coB');
  });

  it('a removed co-teacher loses that student too, unless they teach their other class', async () => {
    await teachersChanged('b', [], [accepted('coB'), accepted('coA')]);
    await teachersChanged('b', [accepted('coB'), accepted('coA')], []);
    expect((await get('students/both'))!.invitedTeacherIds).toEqual(['ownerA', 'coA', 'ownerB']);
  });
});
