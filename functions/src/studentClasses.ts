/**
 * Which classes a student is in, and what follows from it.
 *
 * `enrollments` is the source of truth. The student document carries copies,
 * because security rules can't query enrollments: `classIds` (every class),
 * `classId` (the first of them, which older builds and the console read),
 * `teacherId` (that class's owner) and `invitedTeacherIds` (every teacher of
 * every class). syncStudentClasses() works all four out from the enrolments
 * and the class documents and sets them outright, so running it again, or
 * twice at once, always ends in the same place. Never patch one by hand.
 */
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const db = () => getFirestore();

/** Firestore allows 500 writes per batch; leave headroom. */
const BATCH_LIMIT = 450;
/** Students handled at once when a whole class is affected. */
const AT_ONCE = 10;

interface ParentEntry {
  email?: string;
  userId?: string;
  inviteStatus?: string;
}

interface ClassData {
  teacherId: string;
  admins?: { userId?: string; inviteStatus?: string }[];
}

/** The class's owner and accepted co-teachers. */
function teachersOf(cls: ClassData): string[] {
  const accepted = (cls.admins ?? []).filter((a) => a.userId && a.inviteStatus === 'accepted');
  return [cls.teacherId, ...accepted.map((a) => a.userId as string)];
}

const unique = (ids: (string | undefined)[]) => [...new Set(ids.filter((id): id is string => !!id))];

/** Run `task` for every item, a few at a time. */
export async function inGroups<T>(items: T[], task: (item: T) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += AT_ONCE) {
    await Promise.all(items.slice(i, i + AT_ONCE).map(task));
  }
}

export async function deleteInChunks(refs: FirebaseFirestore.DocumentReference[]): Promise<void> {
  for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
    const batch = db().batch();
    for (const ref of refs.slice(i, i + BATCH_LIMIT)) batch.delete(ref);
    await batch.commit();
  }
}

const activeEnrollments = (studentId: string) =>
  db().collection('enrollments').where('studentId', '==', studentId).where('active', '==', true);

/**
 * Set a student's class fields from their enrolments. Leaves the student
 * alone if they're gone, or if they have no enrolment in a class that exists
 * (a create or delete part-way through).
 */
export async function syncStudentClasses(studentId: string): Promise<void> {
  const studentRef = db().collection('students').doc(studentId);

  await db().runTransaction(async (t) => {
    const student = await t.get(studentRef);
    if (!student.exists) return;

    const enrolled = unique((await t.get(activeEnrollments(studentId))).docs.map((d) => d.data().classId));
    if (enrolled.length === 0) return;

    const classes = (await t.getAll(...enrolled.map((id) => db().collection('classes').doc(id)))).filter(
      (c) => c.exists
    );
    if (classes.length === 0) return;

    // The class they were already filed under stays first while they're in it.
    const current = student.data()!.classId;
    classes.sort((a, b) => Number(b.id === current) - Number(a.id === current) || a.id.localeCompare(b.id));

    t.update(studentRef, {
      classId: classes[0].id,
      classIds: classes.map((c) => c.id),
      teacherId: classes[0].data()!.teacherId,
      invitedTeacherIds: unique(classes.flatMap((c) => teachersOf(c.data() as ClassData))),
    });
  });
}

/**
 * Put a student who already has a record in one more class. Safe to repeat.
 *
 * Their class and teacher lists are extended in the same write as the
 * enrolment: the app's roster reads each student the moment an enrolment
 * appears, and leaves out one the rules don't let it read yet.
 * Returns false if the student is gone.
 */
export async function enrollInClass(studentId: string, classId: string, cls: ClassData): Promise<boolean> {
  const studentRef = db().collection('students').doc(studentId);
  const enrollmentRef = db().collection('enrollments').doc(`${studentId}_${classId}`);
  const found = await db().runTransaction(async (t) => {
    const [student, enrollment] = await t.getAll(studentRef, enrollmentRef);
    if (!student.exists) return false;
    if (enrollment.data()?.active === true) return true;
    t.update(studentRef, {
      classIds: FieldValue.arrayUnion(classId),
      invitedTeacherIds: FieldValue.arrayUnion(...teachersOf(cls)),
    });
    t.set(enrollmentRef, {
      studentId,
      classId,
      active: true,
      joinedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  if (found) await syncStudentClasses(studentId);
  return found;
}

/** Keeps the student in step whenever an enrolment is added, changed or removed. */
export const syncStudentClassesOnEnrollment = onDocumentWritten(
  { document: 'enrollments/{enrollmentId}', region: 'us-central1' },
  async (event) => {
    const ids = unique([event.data?.before.data()?.studentId, event.data?.after.data()?.studentId]);
    for (const id of ids) await syncStudentClasses(id);
  }
);

/** After a class's teachers change: everyone enrolled in it. */
export async function syncStudentsInClass(classId: string): Promise<void> {
  const enrolled = await db()
    .collection('enrollments')
    .where('classId', '==', classId)
    .where('active', '==', true)
    .get();
  await inGroups(unique(enrolled.docs.map((d) => d.data().studentId)), syncStudentClasses);
}

/**
 * The classes a student is in other than `classId`. Only classes that still
 * exist: an enrolment left behind by a deleted class must not keep a student
 * alive. `students.classId` counts too, for a student whose enrolment
 * backfillEnrollmentOnStudentCreate hasn't written yet.
 */
export async function otherClassesOf(
  student: FirebaseFirestore.DocumentSnapshot,
  classId: string
): Promise<string[]> {
  const enrolled = (await activeEnrollments(student.id).get()).docs.map((d) => d.data().classId);
  const others = unique([...enrolled, student.data()?.classId]).filter((id) => id !== classId);
  if (others.length === 0) return [];
  const classes = await db().getAll(...others.map((id) => db().collection('classes').doc(id)));
  return classes.filter((c) => c.exists).map((c) => c.id);
}

/** Take a student who is being deleted off their parents' accounts, and withdraw their invites. */
export async function unlinkParents(student: FirebaseFirestore.DocumentSnapshot): Promise<void> {
  const parents = (student.data()?.parents ?? []) as ParentEntry[];
  const parentIds = unique([...parents.map((p) => p.userId), ...((student.data()?.parentUserIds ?? []) as string[])]);

  for (const uid of parentIds) {
    try {
      await db().collection('users').doc(uid).update({ studentIds: FieldValue.arrayRemove(student.id) });
    } catch (err) {
      // Usually an account the parent has since deleted.
      console.warn(`Could not unlink parent ${uid} from student ${student.id}:`, err);
    }
  }
  const invites = await db().collection('invites').where('studentId', '==', student.id).get();
  await deleteInChunks(invites.docs.map((d) => d.ref));
}

/**
 * Put back parent links for a student who stays in another class.
 *
 * Builds up to 1.16 unlink every parent *before* calling deleteStudentData,
 * which is right when the student is being deleted and wrong when they are
 * only leaving one of their classes. Does nothing when the links are intact.
 * Delete once the minimum app version is above 1.16.
 */
export async function restoreParents(studentId: string): Promise<void> {
  const student = await db().collection('students').doc(studentId).get();
  if (!student.exists) return;
  const parents = (student.data()!.parents ?? []) as ParentEntry[];
  const invites = await db().collection('invites').where('studentId', '==', studentId).get();
  const invited = new Set(invites.docs.map((d) => (d.data().email as string).toLowerCase()));

  for (const parent of parents) {
    if (parent.userId && parent.inviteStatus === 'accepted') {
      try {
        await db().collection('users').doc(parent.userId).update({ studentIds: FieldValue.arrayUnion(studentId) });
      } catch (err) {
        console.warn(`Could not relink parent ${parent.userId} to student ${studentId}:`, err);
      }
    } else if (parent.email && !invited.has(parent.email.toLowerCase())) {
      await db().collection('invites').doc().set({
        email: parent.email.toLowerCase(),
        studentId,
        teacherId: student.data()!.teacherId,
        status: 'pending',
        // They have had this email already: sendParentInviteEmail skips it.
        emailBatched: true,
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  }
}
