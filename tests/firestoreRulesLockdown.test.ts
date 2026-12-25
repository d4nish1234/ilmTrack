/**
 * The rules once every app is on 1.18 (appsBefore118 returning false): who can
 * read what about whom, and that the queries the app makes still work.
 * firestoreRules.test.ts covers the rules as they are deployed until then.
 */
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where, type Firestore } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;
const as = (uid: string, email = `${uid}@x.co`, email_verified = true) =>
  env.authenticatedContext(uid, { email, email_verified }).firestore() as unknown as Firestore;

beforeAll(async () => {
  const rules = readFileSync('firestore.rules', 'utf8');
  const strict = rules.replace(/(function appsBefore118\(\) \{\s*return )(true|false);/, '$1false;');
  expect(strict).toMatch(/function appsBefore118\(\) \{\s*return false;/);
  env = await initializeTestEnvironment({ projectId: 'ilmtrack-lockdown-test', firestore: { rules: strict, host: '127.0.0.1', port: Number(process.env.FIRESTORE_TEST_PORT ?? 8280) } });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    for (const uid of ['owner', 'co', 'head', 'stranger']) await setDoc(doc(db, 'users', uid), { role: 'teacher', email: `${uid}@x.co` });
    await setDoc(doc(db, 'users/mum'), { role: 'parent', email: 'mum@x.co', studentIds: ['s1'] });
    await setDoc(doc(db, 'organizations/X'), { memberUserIds: ['head'] });
    const cls = { name: 'Hifz', teacherId: 'owner', admins: [{ email: 'co@x.co', userId: 'co', inviteStatus: 'accepted' }], adminUserIds: ['owner', 'co'], studentCount: 1 };
    await setDoc(doc(db, 'classes/school'), { ...cls, orgId: 'X' });
    await setDoc(doc(db, 'classes/own'), cls);
    await setDoc(doc(db, 'students/s1'), { classId: 'school', classIds: ['school'], teacherId: 'owner', parents: [], parentUserIds: ['mum'], invitedTeacherIds: ['owner', 'co'] });
    await setDoc(doc(db, 'invites/i1'), { email: 'mum@x.co', studentId: 's1', status: 'pending' });
    await setDoc(doc(db, 'adminInvites/a1'), { email: 'co@x.co', classId: 'school', status: 'pending' });
  });
});

describe('accounts', () => {
  it('are read and changed only by their owner', async () => {
    await assertSucceeds(getDoc(doc(as('mum'), 'users/mum')));
    await assertSucceeds(updateDoc(doc(as('mum'), 'users/mum'), { firstName: 'M', emailVerified: true }));
    for (const uid of ['owner', 'head', 'stranger']) {
      await assertFails(getDoc(doc(as(uid), 'users/mum')));
      await assertFails(updateDoc(doc(as(uid), 'users/mum'), { studentIds: arrayUnion('x') }));
    }
    await assertFails(getDocs(collection(as('owner'), 'users')));
    await assertFails(getDocs(query(collection(as('owner'), 'users'), where('email', '==', 'mum@x.co'))));
  });
});

describe('classes', () => {
  it("are deleted by their owner, but not a school's", async () => {
    await assertFails(deleteDoc(doc(as('owner'), 'classes/school')));
    await assertFails(deleteDoc(doc(as('co'), 'classes/own')));
    await assertSucceeds(deleteDoc(doc(as('owner'), 'classes/own')));
  });

  it("are read by their teachers and their school's admins only", async () => {
    for (const uid of ['owner', 'co', 'head']) await assertSucceeds(getDoc(doc(as(uid), 'classes/school')));
    await assertFails(getDoc(doc(as('head'), 'classes/own')));
    for (const uid of ['stranger', 'mum']) {
      await assertFails(getDoc(doc(as(uid), 'classes/school')));
      await assertFails(getDocs(collection(as(uid), 'classes')));
      await assertFails(getDocs(query(collection(as(uid), 'classes'), where('orgId', '==', 'X'))));
    }
    await assertSucceeds(getDoc(doc(as('owner'), 'classes/deleted')));
  });

  it('answer the queries the app makes', async () => {
    const size = async (uid: string, field: string, op: '==' | 'array-contains', value: string) =>
      (await assertSucceeds(getDocs(query(collection(as(uid), 'classes'), where(field, op, value))))).size;
    expect(await size('owner', 'teacherId', '==', 'owner')).toBe(2);
    expect(await size('co', 'adminUserIds', 'array-contains', 'co')).toBe(2);
    expect(await size('head', 'orgId', '==', 'X')).toBe(1);
  });

  it("get a new name from their school's admins, who can change nothing else", async () => {
    await assertSucceeds(updateDoc(doc(as('head'), 'classes/school'), { name: 'New', description: 'D' }));
    for (const change of [{ teacherId: 'head' }, { adminUserIds: ['head'] }, { orgId: 'Y' }, { studentCount: 9 }]) {
      await assertFails(updateDoc(doc(as('head'), 'classes/school'), change));
    }
    await assertFails(updateDoc(doc(as('head'), 'classes/own'), { name: 'New' }));
  });

  it('change name by their teachers, but owner and co-teachers only by a function', async () => {
    await assertSucceeds(updateDoc(doc(as('owner'), 'classes/own'), { name: 'New' }));
    await assertSucceeds(updateDoc(doc(as('co'), 'classes/own'), { studentCount: 2 }));
    await assertFails(updateDoc(doc(as('owner'), 'classes/own'), { teacherId: 'co' }));
    await assertFails(updateDoc(doc(as('owner'), 'classes/own'), { admins: [] }));
    await assertFails(updateDoc(doc(as('owner'), 'classes/own'), { adminUserIds: ['owner', 'stranger'] }));
    await assertSucceeds(addDoc(collection(as('owner'), 'classes'), { name: 'N', teacherId: 'owner', admins: [] }));
  });
});

describe('invites', () => {
  it('to parents are created by the teacher and read by no one', async () => {
    await assertSucceeds(addDoc(collection(as('co'), 'invites'), { email: 'dad@x.co', studentId: 's1', status: 'pending' }));
    for (const uid of ['owner', 'mum', 'stranger']) {
      await assertFails(getDoc(doc(as(uid), 'invites/i1')));
      await assertFails(deleteDoc(doc(as(uid), 'invites/i1')));
    }
  });

  it('to co-teach are read and accepted only by the person invited, once verified', async () => {
    const mine = (db: Firestore) => getDocs(query(collection(db, 'adminInvites'), where('email', '==', 'co@x.co')));
    await assertSucceeds(mine(as('co')));
    await assertFails(mine(as('stranger')));
    await assertFails(mine(as('fake', 'co@x.co', false)));
    await assertSucceeds(updateDoc(doc(as('co'), 'adminInvites/a1'), { status: 'accepted', userId: 'co' }));
    await assertFails(deleteDoc(doc(as('stranger'), 'adminInvites/a1')));
    await assertFails(addDoc(collection(as('owner'), 'adminInvites'), { email: 'z@x.co', classId: 'own' }));
  });
});

describe('students', () => {
  it('are added only by a function', async () => {
    await assertFails(setDoc(doc(as('owner'), 'students/s2'), { classId: 'own', teacherId: 'owner', parents: [], invitedTeacherIds: ['owner'] }));
    await assertSucceeds(getDoc(doc(as('mum'), 'students/s1')));
  });
});

describe("a school's admin and its students' records", () => {
  const records = (uid: string, name: string, classId: string) =>
    getDocs(query(collection(as(uid), name), where('studentId', '==', 's1'), where('classId', '==', classId)));

  beforeEach(() =>
    env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      for (const name of ['homework', 'attendance']) {
        for (const classId of ['school', 'own']) {
          await setDoc(doc(db, name, classId), { studentId: 's1', classId, teacherId: 'owner', invitedTeacherIds: ['owner', 'co'], parentUserIds: ['mum'] });
        }
      }
      await setDoc(doc(db, 'organizations/Y'), { memberUserIds: ['stranger'] });
    })
  );

  it("reads homework and attendance in the school's classes, and no others", async () => {
    for (const name of ['homework', 'attendance']) {
      expect((await assertSucceeds(records('head', name, 'school'))).size).toBe(1);
      await assertFails(records('head', name, 'own'));
      await assertFails(records('stranger', name, 'school'));
      await assertFails(getDocs(query(collection(as('head'), name), where('studentId', '==', 's1'))));
    }
  });

  it('writes none of it', async () => {
    for (const name of ['homework', 'attendance']) {
      await assertFails(updateDoc(doc(as('head'), name, 'school'), { status: 'late' }));
      await assertFails(deleteDoc(doc(as('head'), name, 'school')));
      await assertFails(addDoc(collection(as('head'), name), { studentId: 's1', classId: 'school', teacherId: 'head', invitedTeacherIds: ['head'] }));
    }
    await assertFails(updateDoc(doc(as('head'), 'students/s1'), { firstName: 'X' }));
  });
});
