/**
 * importStudents: add many students to one class at once, from a CSV the
 * console (ilmTrack Admin) uploads. The console only reads the file and shows
 * the result; every rule lives here.
 *
 * Each new student is written the way addStudent (enrollment.ts) writes one:
 * the same student fields, one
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
 * A child who is already in another class of the school (or one the caller
 * teaches), with the same name and a shared parent, is enrolled in this one:
 * one child, one record, as in the app's Add Student (enrollment.ts).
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
import { childrenOf, mayAddTo, setStudentCount, type ClassDoc } from './enrollment';
import { looksLikeSameChild, sameName } from './enrollmentCore';
import { parentsWithAccounts } from './people';
import { enrollInClass, inGroups } from './studentClasses';
import { IMPORT_LIMITS, planImport, type ExistingStudent, type RowResult } from './importStudentsCore';

const REGION = 'us-central1';
/** Students written at once. Each is its own batch. */
const STUDENTS_AT_ONCE = 10;
/** How long an import holds its class's lock before another may take it over. */
const LOCK_MS = 10 * 60 * 1000;

const db = () => getFirestore();

export type ImportRowResult =
  | Exclude<RowResult, { status: 'ready' }>
  | ({ row: number; status: 'ready'; firstName: string; lastName: string; parentCount: number } & KnownChild)
  | ({ row: number; status: 'created'; studentId: string; firstName: string; lastName: string; parentCount: number } & KnownChild);

/** What the school already knows about a row's child, by a shared parent. */
interface KnownChild {
  /** Already in another class here, same name: enrolled in this one, not added again. Their parents get no new invite. */
  joins?: boolean;
  /** A child of the same parent with a name this close. Added as a new child; the preview points it out. */
  similarTo?: string;
}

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
  if (!classSnap.exists || !(await mayAddTo(uid, classSnap.data() as ClassDoc))) {
    throw new HttpsError('permission-denied', 'You cannot add students to this class.');
  }
  const cls = classSnap.data() as ClassDoc;

  if (!dryRun && !(await takeLock(classId, uid))) {
    throw new HttpsError('failed-precondition', 'Another import into this class is running. Try again in a few minutes.');
  }
  try {
    return await runImport(uid, classId, cls, data.students, dryRun);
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

interface Match {
  studentId?: string;
  similarTo?: string;
}

/** For each row to add: the child the school already has, if any (see KnownChild). */
async function matchKnownChildren(uid: string, classId: string, cls: ClassDoc, plan: RowResult[]): Promise<Map<number, Match>> {
  const ready = plan.flatMap((r) => (r.status === 'ready' ? [r] : []));
  const byEmail = new Map<string, Awaited<ReturnType<typeof childrenOf>>>();
  await inGroups([...new Set(ready.flatMap((r) => r.student.parents.map((p) => p.email)))], async (email) => {
    byEmail.set(email, await childrenOf(email, uid, classId, cls));
  });
  const matches = new Map<number, Match>();
  for (const { row, student } of ready) {
    const known = student.parents.flatMap((p) => byEmail.get(p.email) ?? []);
    const same = known.find((c) => sameName(c.data, student));
    const close = known.find((c) => looksLikeSameChild(c.data, student));
    if (same) matches.set(row, { studentId: same.id });
    else if (close) matches.set(row, { similarTo: `${close.data.firstName} ${close.data.lastName}` });
  }
  return matches;
}

async function runImport(uid: string, classId: string, cls: ClassDoc, students: unknown[], dryRun: boolean): Promise<ImportResult> {
  const existing = await studentsInClass(classId);
  const plan = planImport(students, existing);
  const matches = await matchKnownChildren(uid, classId, cls, plan);

  const summarize = (rows: ImportRowResult[]): ImportResult => {
    const added = rows.filter((r) => r.status === 'ready' || r.status === 'created');
    return {
      dryRun,
      rows,
      added: added.length,
      skipped: rows.filter((r) => r.status === 'duplicate').length,
      invalid: rows.filter((r) => r.status === 'invalid').length,
      invites: added.reduce((n, r) => n + ('joins' in r && r.joins ? 0 : (r as { parentCount: number }).parentCount), 0),
    };
  };

  const known = (row: number): KnownChild => {
    const m = matches.get(row);
    return { ...(m?.studentId ? { joins: true } : {}), ...(m?.similarTo ? { similarTo: m.similarTo } : {}) };
  };
  const shown = (r: RowResult): ImportRowResult =>
    r.status === 'ready'
      ? { row: r.row, status: 'ready', firstName: r.student.firstName, lastName: r.student.lastName, parentCount: r.student.parents.length, ...known(r.row) }
      : r;

  if (dryRun) return summarize(plan.map(shown));

  // The same list addStudent stores: owner plus accepted co-teachers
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
        const joining = matches.get(r.row)?.studentId;
        if (joining) {
          await enrollInClass(joining, classId, cls);
          results[i] = {
            row: r.row, status: 'created', studentId: joining, firstName: student.firstName, lastName: student.lastName,
            parentCount: student.parents.length, joins: true,
          };
          return;
        }
        const studentRef = db().collection('students').doc();
        const batch = db().batch();

        // Field for field what addStudent writes. The invite's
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
          ...known(r.row),
        };
      })
    );
  }

  // The same email sendParentInviteEmail sends, naming the class owner.
  const owner = (await db().collection('users').doc(cls.teacherId).get()).data();
  const teacherName = owner ? `${owner.firstName} ${owner.lastName}` : 'Your teacher';
  const invited = ready
    .filter(({ r }) => !matches.get(r.row)?.studentId)
    .flatMap(({ r }) =>
      r.student.parents.map((p) => ({ email: p.email, studentName: `${r.student.firstName} ${r.student.lastName}` }))
    );
  const accounts = await parentsWithAccounts(invited.map((i) => i.email));
  const messages: EmailMessage[] = invited.map((i) =>
    parentInviteEmail({ ...i, teacherName, hasAccount: accounts.has(i.email.trim().toLowerCase()) })
  );
  const emails = await sendEmailBatch(messages, `import-${classId}-${randomUUID()}`);

  // A real count rather than an increment, so it is right even after a
  // re-run or an earlier drift.
  if (ready.length > 0) await setStudentCount(classId);

  return { ...summarize(results), emails };
}
