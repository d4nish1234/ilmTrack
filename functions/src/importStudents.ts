/**
 * importStudents: add many students to one class at once, from a CSV the
 * console (ilmTrack Admin) uploads. The console only reads the file and shows
 * the result; every rule lives here.
 *
 * Each student is written the way the app's createStudent()
 * (src/services/student.service.ts) writes one: the same student fields, one
 * `invites` document per parent (which emails them, through
 * sendParentInviteEmail), and an enrolment. Keep the two in step.
 *
 * Who may import:
 *   - the class owner and accepted co-teachers, who can add students in the
 *     app too;
 *   - admins of the class's organization. The app does not let them add
 *     students yet. Allowed here on purpose, so a school admin can onboard a
 *     whole school; recorded in the console's docs/differences-from-app.md.
 *
 * Call with `dryRun: true` first: it returns what would happen to every row
 * without writing, which the console shows as its preview. Then call again
 * without it.
 *
 * Safe to re-run. A row matching a student already in the class (same name
 * and a shared parent email) is skipped, so rows written by an interrupted
 * run are not added twice. The class's studentCount is set from a real count
 * at the end, not incremented.
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { randomUUID } from 'node:crypto';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { parentInviteEmail, resendApiKey, sendEmailBatch, type EmailMessage } from './email';
import { IMPORT_LIMITS, planImport, type ExistingStudent, type RowResult } from './importStudentsCore';

const REGION = 'us-central1';
/** Students written at once. Each is its own batch. */
const STUDENTS_AT_ONCE = 10;
/** How long an import holds its class's lock before another may take it over. */
const LOCK_MS = 10 * 60 * 1000;

const db = () => getFirestore();

interface ClassDoc {
  teacherId: string;
  orgId?: string;
  admins?: { userId?: string; inviteStatus?: string }[];
}

export type ImportRowResult =
  | Exclude<RowResult, { status: 'ready' }>
  | { row: number; status: 'ready'; firstName: string; lastName: string; parentCount: number }
  | { row: number; status: 'created'; studentId: string; firstName: string; lastName: string; parentCount: number };

export interface ImportResult {
  dryRun: boolean;
  rows: ImportRowResult[];
  /** Ready (dry run) or created (real run). */
  added: number;
  skipped: number;
  invalid: number;
  /** Invite emails this import sends, one per parent of each added student. */
  invites: number;
  /**
   * Real run only: what happened to the invite emails. `disabled` means no
   * email could be sent at all (no Resend key, as in the emulator).
   */
  emails?: { sent: number; failed: number; disabled: boolean };
}

/**
 * One import per class at a time: the duplicate check reads the class and
 * then writes, so two runs side by side would both add the same rows. The
 * lock is its own collection, readable by no client (rules default to deny).
 * Returns false if another import holds it.
 */
async function takeLock(classId: string, uid: string): Promise<boolean> {
  const ref = db().collection('importLocks').doc(classId);
  return db().runTransaction(async (t) => {
    const snap = await t.get(ref);
    const held = snap.exists && (snap.data()?.expiresAt as Timestamp).toMillis() > Date.now();
    if (held) return false;
    t.set(ref, { uid, expiresAt: Timestamp.fromMillis(Date.now() + LOCK_MS) });
    return true;
  });
}

/** Owner, accepted co-teacher, or an admin of the class's organization. */
async function mayImport(uid: string, cls: ClassDoc): Promise<boolean> {
  if (cls.teacherId === uid) return true;
  if ((cls.admins ?? []).some((a) => a.userId === uid && a.inviteStatus === 'accepted')) return true;
  if (!cls.orgId) return false;
  const org = await db().collection('organizations').doc(cls.orgId).get();
  return ((org.data()?.memberUserIds as string[] | undefined) ?? []).includes(uid);
}

export const importStudents = onCall({ region: REGION, timeoutSeconds: 300, secrets: [resendApiKey] }, async (request): Promise<ImportResult> => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const uid = request.auth.uid;
  const data = (request.data ?? {}) as { classId?: unknown; students?: unknown; dryRun?: unknown };

  if (typeof data.classId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(data.classId)) {
    throw new HttpsError('invalid-argument', 'Missing classId.');
  }
  const classId = data.classId;
  const dryRun = data.dryRun === true;

  if (!Array.isArray(data.students) || data.students.length === 0) {
    throw new HttpsError('invalid-argument', 'No students to import.');
  }
  if (data.students.length > IMPORT_LIMITS.maxRows) {
    throw new HttpsError('invalid-argument', `At most ${IMPORT_LIMITS.maxRows} students per import.`);
  }

  const classRef = db().collection('classes').doc(classId);
  const classSnap = await classRef.get();
  // Missing and not-yours read the same, so a class id can't be probed.
  if (!classSnap.exists || !(await mayImport(uid, classSnap.data() as ClassDoc))) {
    throw new HttpsError('permission-denied', 'You cannot add students to this class.');
  }
  const cls = classSnap.data() as ClassDoc;

  if (!dryRun && !(await takeLock(classId, uid))) {
    throw new HttpsError('failed-precondition', 'Another import into this class is running. Try again in a few minutes.');
  }
  try {
    return await runImport(classId, cls, data.students, dryRun);
  } finally {
    if (!dryRun) await db().collection('importLocks').doc(classId).delete();
  }
});

/**
 * Who is already in the class, for the duplicate check. The app's roster
 * reads active enrolments (enrollment.service.ts); students.classId is read
 * too, so a student whose enrolment the backfill trigger hasn't written yet
 * still counts.
 */
async function studentsInClass(classId: string): Promise<ExistingStudent[]> {
  const [enrolled, byClassId] = await Promise.all([
    db().collection('enrollments').where('classId', '==', classId).where('active', '==', true).get(),
    db().collection('students').where('classId', '==', classId).get(),
  ]);
  const byId = new Map<string, FirebaseFirestore.DocumentSnapshot>(byClassId.docs.map((d) => [d.id, d]));
  const missing = [...new Set(enrolled.docs.map((d) => d.data().studentId as string))].filter((id) => id && !byId.has(id));
  if (missing.length > 0) {
    const docs = await db().getAll(...missing.map((id) => db().collection('students').doc(id)));
    for (const d of docs) if (d.exists) byId.set(d.id, d);
  }
  return [...byId.values()].map((d) => ({ id: d.id, ...(d.data() as Omit<ExistingStudent, 'id'>) }));
}

async function runImport(classId: string, cls: ClassDoc, students: unknown[], dryRun: boolean): Promise<ImportResult> {
  const classRef = db().collection('classes').doc(classId);
  const existing = await studentsInClass(classId);
  const plan = planImport(students, existing);

  const summarize = (rows: ImportRowResult[]): ImportResult => {
    const added = rows.filter((r) => r.status === 'ready' || r.status === 'created');
    return {
      dryRun,
      rows,
      added: added.length,
      skipped: rows.filter((r) => r.status === 'duplicate').length,
      invalid: rows.filter((r) => r.status === 'invalid').length,
      invites: added.reduce((n, r) => n + (r as { parentCount: number }).parentCount, 0),
    };
  };

  const shown = (r: RowResult): ImportRowResult =>
    r.status === 'ready'
      ? { row: r.row, status: 'ready', firstName: r.student.firstName, lastName: r.student.lastName, parentCount: r.student.parents.length }
      : r;

  if (dryRun) return summarize(plan.map(shown));

  // The same list createStudent() stores: owner plus accepted co-teachers
  // with an account. Goes away with the rest of the array in phase 4.
  const invitedTeacherIds = [
    cls.teacherId,
    ...(cls.admins ?? []).filter((a) => a.userId && a.inviteStatus === 'accepted').map((a) => a.userId as string),
  ];

  const results: ImportRowResult[] = plan.map(shown);
  const ready = plan.flatMap((r, i) => (r.status === 'ready' ? [{ r, i }] : []));

  for (let start = 0; start < ready.length; start += STUDENTS_AT_ONCE) {
    await Promise.all(
      ready.slice(start, start + STUDENTS_AT_ONCE).map(async ({ r, i }) => {
        const { student } = r;
        const studentRef = db().collection('students').doc();
        const batch = db().batch();

        // Field for field what createStudent() writes. The invite's
        // teacherId is the class owner, as in the app, so the email names them.
        batch.set(studentRef, {
          firstName: student.firstName,
          lastName: student.lastName,
          classId,
          teacherId: cls.teacherId,
          parents: student.parents.map((p) => ({ ...p, inviteStatus: 'pending' })),
          parentUserIds: [],
          invitedTeacherIds,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        // Written here rather than left to backfillEnrollmentOnStudentCreate,
        // so the roster shows them at once. Same id, so the bridge skips it.
        batch.set(db().collection('enrollments').doc(`${studentRef.id}_${classId}`), {
          studentId: studentRef.id,
          classId,
          active: true,
          joinedAt: FieldValue.serverTimestamp(),
          createdAt: FieldValue.serverTimestamp(),
        });
        for (const parent of student.parents) {
          // emailBatched: sendParentInviteEmail skips it; the email goes
          // out below, with the rest, in batches.
          batch.set(db().collection('invites').doc(), {
            email: parent.email,
            studentId: studentRef.id,
            teacherId: cls.teacherId,
            status: 'pending',
            emailBatched: true,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
        await batch.commit();

        results[i] = {
          row: r.row,
          status: 'created',
          studentId: studentRef.id,
          firstName: student.firstName,
          lastName: student.lastName,
          parentCount: student.parents.length,
        };
      })
    );
  }

  // The same email sendParentInviteEmail sends, naming the class owner.
  const owner = (await db().collection('users').doc(cls.teacherId).get()).data();
  const teacherName = owner ? `${owner.firstName} ${owner.lastName}` : 'Your teacher';
  const messages: EmailMessage[] = ready.flatMap(({ r }) =>
    r.student.parents.map((p) =>
      parentInviteEmail({ email: p.email, studentName: `${r.student.firstName} ${r.student.lastName}`, teacherName })
    )
  );
  const emails = await sendEmailBatch(messages, `import-${classId}-${randomUUID()}`);

  if (ready.length > 0) {
    // A real count rather than an increment, so it is right even after a
    // re-run or an earlier drift.
    await db().runTransaction(async (t) => {
      const count = await t.get(db().collection('students').where('classId', '==', classId).count());
      t.update(classRef, { studentCount: count.data().count });
    });
  }

  return { ...summarize(results), emails };
}
