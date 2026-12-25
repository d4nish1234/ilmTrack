/**
 * One student in two classes with the same teacher: each class shows, counts
 * and clears only its own homework and attendance. Runs the real services
 * against the emulator, with the security rules on.
 */
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, setDoc, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { readdirSync, readFileSync } from 'fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const holder = vi.hoisted(() => ({ firestore: null as any }));

// The services make their collection references when first imported, so the
// client has to exist by then: they are imported in beforeAll.
vi.mock('../src/config/firebase', () => ({
  get firestore() {
    return holder.firestore;
  },
  functions: {},
}));

let testEnv: RulesTestEnvironment;
let homework: typeof import('../src/services/homework.service');
let attendance: typeof import('../src/services/attendance.service');
let enrollment: typeof import('../src/services/enrollment.service');

const TEACHER = 't1';
const today = new Date();

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'ilmtrack-class-scope-test',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: Number(process.env.FIRESTORE_TEST_PORT ?? 8280) },
  });
  holder.firestore = testEnv.authenticatedContext(TEACHER).firestore();
  homework = await import('../src/services/homework.service');
  attendance = await import('../src/services/attendance.service');
  enrollment = await import('../src/services/enrollment.service');
});
afterAll(() => testEnv.cleanup());

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const access = { teacherId: TEACHER, invitedTeacherIds: [TEACHER], parentUserIds: [] };
    await setDoc(doc(db, 'students', 's1'), { ...access, lastName: 'S', classId: 'a', classIds: ['a', 'b'] });
    for (const classId of ['a', 'b']) {
      await setDoc(doc(db, 'classes', classId), { teacherId: TEACHER, admins: [], adminUserIds: [TEACHER] });
      await setDoc(doc(db, 'enrollments', `s1_${classId}`), { studentId: 's1', classId, active: true });
      const record = { ...access, studentId: 's1', classId, createdAt: Timestamp.fromDate(today) };
      await setDoc(doc(db, 'homework', `hw-${classId}`), { ...record, status: 'assigned' });
      await setDoc(doc(db, 'attendance', `att-${classId}`), {
        ...record, date: Timestamp.fromDate(today), status: classId === 'a' ? 'present' : 'absent',
      });
    }
  });
});

const first = <T>(subscribe: (ok: (v: T) => void, fail: (e: Error) => void) => () => void) =>
  new Promise<T>((resolve, reject) => {
    const stop = subscribe((v) => { resolve(v); setTimeout(() => stop()); }, reject);
  });
const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("a student in two of a teacher's classes", () => {
  it('is on both rosters', async () => {
    expect(idsOf(await enrollment.getStudentsInClass('a'))).toEqual(['s1']);
    expect(idsOf(await enrollment.getStudentsInClass('b'))).toEqual(['s1']);
  });

  it('the live roster follows a child joining, a new name, and leaving', async () => {
    const admin = (write: (db: any) => Promise<unknown>) =>
      testEnv.withSecurityRulesDisabled(async (ctx) => { await write(ctx.firestore()); });
    let latest: string[] | null = null;
    const shows = (names: string[]) => vi.waitFor(() => expect(latest).toEqual(names), 4000);
    const stop = enrollment.subscribeToEnrolledStudents(
      'b',
      (list) => { latest = list.map((s) => s.lastName); },
      (e) => { throw e; }
    );
    // s1 is filed under a, and still shows in b.
    await shows(['S']);

    // As enrollInClass writes it: another teacher's student, both at once.
    const other = { teacherId: 'x', invitedTeacherIds: ['x'], parentUserIds: [], lastName: 'Z', classId: 'elsewhere' };
    await admin((db) => setDoc(doc(db, 'students', 's2'), { ...other, classIds: ['elsewhere'] }));
    await admin(async (db) => {
      const batch = writeBatch(db);
      batch.update(doc(db, 'students', 's2'), { classIds: ['elsewhere', 'b'], invitedTeacherIds: ['x', TEACHER] });
      batch.set(doc(db, 'enrollments', 's2_b'), { studentId: 's2', classId: 'b', active: true });
      await batch.commit();
    });
    await shows(['S', 'Z']);

    await admin((db) => updateDoc(doc(db, 'students', 's2'), { lastName: 'A' }));
    await shows(['A', 'S']);

    await admin((db) => deleteDoc(doc(db, 'enrollments', 's2_b')));
    await shows(['S']);
    stop();
  });

  it('no screen lists a class by the one class a student is filed under', () => {
    const files = readdirSync('app', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
    const bad = files.filter((f) => /collection\(firestore, 'students'\)/.test(readFileSync(`app/${f}`, 'utf8')));
    expect(bad).toEqual([]);
  });

  it("homework: each class sees its own", async () => {
    for (const c of ['a', 'b']) {
      expect(idsOf((await homework.getHomeworkPaginatedAsTeacher('s1', c, TEACHER)).data)).toEqual([`hw-${c}`]);
      expect(idsOf(await homework.getRecentPendingHomeworkAsTeacher('s1', c, TEACHER))).toEqual([`hw-${c}`]);
      expect(idsOf(await homework.getHomeworkAssignedToday('s1', c, TEACHER, today))).toEqual([`hw-${c}`]);
      expect(idsOf(await first((ok, fail) => homework.subscribeToHomeworkAsTeacher('s1', c, TEACHER, ok, fail)))).toEqual([`hw-${c}`]);
    }
  });

  it('attendance: each class sees its own', async () => {
    for (const c of ['a', 'b']) {
      expect(idsOf((await attendance.getAttendancePaginatedAsTeacher('s1', c, TEACHER)).data)).toEqual([`att-${c}`]);
      expect((await attendance.getStudentAttendanceForDate('s1', c, TEACHER, today))?.id).toBe(`att-${c}`);
      expect(idsOf(await first((ok, fail) => attendance.subscribeToAttendanceAsTeacher('s1', c, TEACHER, ok, fail)))).toEqual([`att-${c}`]);
    }
  });

  it("marking and clearing one class leaves the other's attendance alone", async () => {
    await attendance.setAttendanceForDate('s1', 'a', TEACHER, today, 'absent', [], [TEACHER]);
    expect((await attendance.getStudentAttendanceForDate('s1', 'a', TEACHER, today))?.status).toBe('absent');

    await attendance.clearAttendanceForDate('s1', 'b', TEACHER, today);
    expect(await attendance.getStudentAttendanceForDate('s1', 'b', TEACHER, today)).toBeNull();
    expect((await attendance.getStudentAttendanceForDate('s1', 'a', TEACHER, today))?.id).toBe('att-a');
  });

  it("marking a class with no record yet creates one, not an edit of the other class's", async () => {
    await attendance.clearAttendanceForDate('s1', 'b', TEACHER, today);
    await attendance.setAttendanceForDate('s1', 'b', TEACHER, today, 'present', [], [TEACHER]);
    expect((await attendance.getStudentAttendanceForDate('s1', 'b', TEACHER, today))?.status).toBe('present');
    expect((await attendance.getAttendancePaginatedAsTeacher('s1', 'a', TEACHER)).data).toHaveLength(1);
  });
});

describe('a big class', () => {
  /** 45 students in class `big`, each filed under a different class of someone else's. */
  const seedBig = (named: boolean) =>
    testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, 'classes', 'big'), { teacherId: 'x', adminUserIds: ['x', TEACHER] });
      await Promise.all(
        Array.from({ length: 45 }, async (_, i) => {
          await setDoc(doc(db, 'classes', `home${i}`), { teacherId: 'x', adminUserIds: ['x'] });
          await setDoc(doc(db, 'students', `big${i}`), {
            lastName: String(i).padStart(2, '0'), classId: `home${i}`, classIds: [`home${i}`, 'big'],
            teacherId: 'x', parentUserIds: [], invitedTeacherIds: named ? ['x', TEACHER] : ['x'],
          });
          await setDoc(doc(db, 'enrollments', `big${i}_big`), { studentId: `big${i}`, classId: 'big', active: true });
        })
      );
    });

  it('shows everyone, with or without the teacher named on each student', async () => {
    for (const named of [true, false]) {
      await seedBig(named);
      const roster = await enrollment.getStudentsInClass('big');
      expect(roster).toHaveLength(45);
      expect(roster[0].id).toBe('big0');
      expect(roster[44].id).toBe('big44');
    }
  });

  it('leaves out a student who is gone instead of showing no one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await testEnv.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'enrollments', 'ghost_a'), { studentId: 'ghost', classId: 'a', active: true })
    );
    expect(idsOf(await enrollment.getStudentsInClass('a'))).toEqual(['s1']);
  });
});
