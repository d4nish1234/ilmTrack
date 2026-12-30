/**
 * A long history: screens load only what they show, newest first. Records are
 * written in shuffled order, so nothing passes by reading them as stored. Runs
 * the real services against the emulator, with the security rules on.
 *
 * The emulator doesn't enforce composite indexes. Each query here needs one in
 * firestore.indexes.json, deployed before the app that asks.
 */
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, setDoc, Timestamp } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ firestore: null as any }));
vi.mock('../src/config/firebase', () => ({
  get firestore() {
    return holder.firestore;
  },
  functions: {},
}));

let testEnv: RulesTestEnvironment;
let homework: typeof import('../src/services/homework.service');
let attendance: typeof import('../src/services/attendance.service');

// Both the class's teacher and a parent of the student, so one client can ask as either.
const ME = 'me';
const COUNT = 25;
/** Day n of the history: r24 is the newest. */
const dayOf = (n: number) => new Date(2026, 0, 1 + n, 12);
const newest = (count: number, from = COUNT - 1) => Array.from({ length: count }, (_, i) => `r${from - i}`);
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'ilmtrack-long-history-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: Number(process.env.FIRESTORE_TEST_PORT ?? 8280) },
  });
  holder.firestore = testEnv.authenticatedContext(ME).firestore();
  homework = await import('../src/services/homework.service');
  attendance = await import('../src/services/attendance.service');
});
afterAll(() => testEnv.cleanup());

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'classes', 'a'), { teacherId: ME, admins: [], adminUserIds: [ME] });
    await Promise.all(
      Array.from({ length: COUNT }, (_, i) => (i * 7) % COUNT).map(async (n) => {
        const at = Timestamp.fromDate(dayOf(n));
        const record = { studentId: 's1', classId: 'a', teacherId: ME, parentUserIds: [ME], createdAt: at };
        await setDoc(doc(db, 'homework', `r${n}`), { ...record, status: 'completed' });
        await setDoc(doc(db, 'attendance', `r${n}`), { ...record, date: at, status: 'present' });
      })
    );
  });
});

const asks = [
  ['homework, teacher', (size: number, last?: any) => homework.getHomeworkPaginatedAsTeacher('s1', 'a', size, last)],
  ['homework, parent', (size: number, last?: any) => homework.getHomeworkPaginatedForParent(ME, size, last)],
  ['attendance, parent', (size: number, last?: any) => attendance.getAttendancePaginatedForParent(ME, size, last)],
] as const;

describe.each(asks)('%s', (_name, ask) => {
  it('the newest five of more than twenty', async () => {
    const page = await ask(5);
    expect(ids(page.data)).toEqual(newest(5));
    expect(page.hasMore).toBe(true);
  });

  it('every page once, in order, then stops', async () => {
    const one = await ask(10);
    const two = await ask(10, one.lastDoc);
    const three = await ask(10, two.lastDoc);
    expect([one, two, three].map((p) => p.data.length)).toEqual([10, 10, 5]);
    expect(ids([...one.data, ...two.data, ...three.data])).toEqual(newest(COUNT));
    expect([one, two, three].map((p) => p.hasMore)).toEqual([true, true, false]);
  });

  it('a last page that is exactly full offers no more', async () => {
    expect((await ask(COUNT)).hasMore).toBe(false);
  });

  it('carries on from a record deleted since', async () => {
    const one = await ask(10);
    const last = one.lastDoc!;
    await testEnv.withSecurityRulesDisabled((ctx) => deleteDoc(doc(ctx.firestore(), last.ref.path)));
    expect(ids((await ask(5, last)).data)).toEqual(newest(5, COUNT - 11));
  });
});

describe.each([
  ['homework', (size: number, last: any, of: string[] | null) => homework.getHomeworkPaginatedForParent(ME, size, last, of)],
  ['attendance', (size: number, last: any, of: string[] | null) => attendance.getAttendancePaginatedForParent(ME, size, last, of)],
] as const)('one child of several: %s', (name, ask) => {
  // Older than all of s1's, so the newest page of every child has none of them.
  beforeEach(() =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      const add = (id: string, studentId: string, n: number, parentUserIds = [ME]) => {
        const at = Timestamp.fromDate(dayOf(n));
        return setDoc(doc(ctx.firestore(), name, id), { studentId, classId: 'a', teacherId: 'other', parentUserIds, createdAt: at, date: at });
      };
      await Promise.all([
        add('x1', 's2', -1), add('x2', 's2-other-class', -2), add('x3', 's2', -3), add('x4', 's3', -4), add('not-mine', 's2', -1, []),
      ]);
    })
  );

  it('has that child, in both their classes, a page at a time', async () => {
    expect(ids((await ask(10, null, null)).data)).toEqual(newest(10));
    const one = await ask(2, null, ['s2', 's2-other-class']);
    expect(ids(one.data)).toEqual(['x1', 'x2']);
    expect(one.hasMore).toBe(true);
    const two = await ask(2, one.lastDoc, ['s2', 's2-other-class']);
    expect(ids(two.data)).toEqual(['x3']);
    expect(two.hasMore).toBe(false);
  });
});

describe('attendance between two dates', () => {
  // Days 10 to 14, from the first moment of one to the last of the other.
  const start = new Date(Math.min(+dayOf(10), +dayOf(14)));
  const end = new Date(Math.max(+dayOf(10), +dayOf(14)));

  it('is only those days, newest first, for a teacher and for a parent', async () => {
    const all = ids((await attendance.getAttendancePaginatedForParent(ME, COUNT)).data);
    const wanted = all.filter((id) => ['r10', 'r11', 'r12', 'r13', 'r14'].includes(id));
    expect(wanted).toHaveLength(5);
    expect(ids(await attendance.getAttendanceBetweenAsTeacher('s1', 'a', start, end))).toEqual(wanted);
    expect(ids(await attendance.getAttendanceBetweenForParent(ME, start, end))).toEqual(wanted);
    expect(ids(await attendance.getAttendanceBetweenForParent(ME, start, end, ['s1']))).toEqual(wanted);
    expect(await attendance.getAttendanceBetweenForParent(ME, start, end, ['s2'])).toEqual([]);
  });
});

describe("a student's page", () => {
  it('loads only the newest few, and a new one takes its place', async () => {
    let hw: string[] = [];
    let att: string[] = [];
    const fail = (e: Error) => { throw e; };
    const stops = [
      homework.subscribeToRecentHomeworkAsTeacher('s1', 'a', 3, (rows) => { hw = ids(rows); }, fail),
      attendance.subscribeToRecentAttendanceAsTeacher('s1', 'a', 5, (rows) => { att = ids(rows); }, fail),
    ];
    await vi.waitFor(() => { expect(hw).toEqual(newest(3)); expect(att).toEqual(newest(5)); }, 4000);

    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'homework', 'new'), {
        studentId: 's1', classId: 'a', teacherId: ME, parentUserIds: [], status: 'assigned', createdAt: Timestamp.fromDate(dayOf(40)),
      })
    );
    await vi.waitFor(() => expect(hw).toEqual(['new', ...newest(2)]), 4000);
    stops.forEach((stop) => stop());
  });
});

describe('a report', () => {
  it('has the days chosen, first and last included, and no others', async () => {
    const start = new Date(2026, 0, 6);
    const end = new Date(2026, 0, 8, 23, 59, 59, 999);
    const days = ['r5', 'r6', 'r7'];
    expect(ids(await attendance.getClassAttendanceBetween('a', start, end)).sort()).toEqual(days);
    expect(ids(await homework.getClassHomeworkBetween('a', start, end)).sort()).toEqual(days);
  });
});
