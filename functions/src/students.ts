/**
 * Editing a student: their name and their parents, for the teachers of a
 * class they're in and the admins of its school. One call does all of it, so
 * a parent is never half added or half removed.
 *
 *   getSchoolStudent    what a school's admin sees of a student
 *   updateStudentName
 *   saveParent          add a parent, or change one
 *   removeParent
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { emailOf, isOrgAdmin, signedIn } from './classTeachers';
import { mayAddTo, type ClassDoc } from './enrollment';
import { profiles } from './people';

const REGION = 'us-central1';
const db = () => getFirestore();
const BATCH_LIMIT = 450;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 100;
const MAX_PARENTS = 2;

interface ParentEntry {
  firstName: string;
  lastName: string;
  email: string;
  userId?: string;
  inviteStatus: string;
}

interface StudentDoc {
  firstName: string;
  lastName: string;
  classId?: string;
  parents?: ParentEntry[];
}

type Request = { auth?: { uid: string }; data?: unknown };

/**
 * The caller, and a student in a class they teach or whose school they
 * administer. Missing and not-yours read the same.
 */
async function studentInClass(request: Request) {
  const uid = signedIn(request);
  const data = (request.data ?? {}) as Record<string, unknown>;
  const { classId, studentId } = data;
  const refused = new HttpsError('permission-denied', 'Not authorized for this student.');
  if (typeof classId !== 'string' || !ID.test(classId) || typeof studentId !== 'string' || !ID.test(studentId)) throw refused;

  const [cls, student, enrollment] = await db().getAll(
    db().collection('classes').doc(classId),
    db().collection('students').doc(studentId),
    db().collection('enrollments').doc(`${studentId}_${classId}`)
  );
  if (!cls.exists || !student.exists) throw refused;
  // classId too, for a student whose enrolment the create trigger hasn't written yet.
  const inClass = enrollment.data()?.active === true || student.data()!.classId === classId;
  if (!inClass || !(await mayAddTo(uid, cls.data() as ClassDoc))) throw refused;
  return { uid, data, classId, cls: cls.data() as ClassDoc, ref: student.ref, student: student.data() as StudentDoc };
}

const nameIn = (value: unknown, label: string): string => {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > MAX_NAME) throw new HttpsError('invalid-argument', `${label} is required.`);
  return name;
};

export interface SchoolStudent {
  firstName: string;
  lastName: string;
  parents: { firstName: string; lastName: string; email: string; inviteStatus: string }[];
  /** Their classes at this school, by name. Never one outside it. */
  classes: { id: string; name: string; teacherName: string }[];
}

/** For the admins of the class's school. A parent who has signed up is shown under the name they gave. */
export const getSchoolStudent = onCall({ region: REGION }, async (request): Promise<SchoolStudent> => {
  const { uid, cls, ref, student } = await studentInClass(request);
  if (!(await isOrgAdmin(uid, cls.orgId))) throw new HttpsError('permission-denied', "Only the school's admins can see this.");

  const enrolled = await db().collection('enrollments').where('studentId', '==', ref.id).where('active', '==', true).get();
  const ids = [...new Set([...enrolled.docs.map((d) => d.data().classId as string), student.classId])].filter((id): id is string => !!id);
  const classes = (await db().getAll(...ids.map((id) => db().collection('classes').doc(id)))).filter(
    (c) => c.exists && c.data()!.orgId === cls.orgId
  );
  const parents = student.parents ?? [];
  const people = new Map(
    (await profiles([
      ...new Set([...classes.map((c) => c.data()!.teacherId as string), ...parents.flatMap((p) => p.userId ?? [])]),
    ])).map((p) => [p.uid, p])
  );
  return {
    firstName: student.firstName,
    lastName: student.lastName,
    parents: parents.map((p) => {
      const account = p.userId ? people.get(p.userId) : undefined;
      return {
        firstName: account?.firstName || p.firstName,
        lastName: account?.lastName || p.lastName,
        email: p.email,
        inviteStatus: p.inviteStatus,
      };
    }),
    classes: classes
      .map((c) => {
        const teacher = people.get(c.data()!.teacherId);
        return { id: c.id, name: c.data()!.name as string, teacherName: teacher ? `${teacher.firstName} ${teacher.lastName}`.trim() : '' };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
});

export const updateStudentName = onCall({ region: REGION }, async (request): Promise<{ status: 'saved' }> => {
  const { data, ref } = await studentInClass(request);
  await ref.update({
    firstName: nameIn(data.firstName, 'First name'),
    lastName: nameIn(data.lastName, 'Last name'),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { status: 'saved' };
});

/**
 * Replace a student's list of parents with what `next` makes of it.
 *
 * Whoever drops off the list loses the child's records first, then, in one
 * step, their place on the student and their invite (signing in accepts
 * whatever invites are left, which would link them again). Stopped part-way,
 * the parent is still listed, so doing it again finishes it. Someone new gets
 * an invite, which emails them (sendParentInviteEmail).
 *
 * `next` runs twice, and throws to refuse: once before anything is touched.
 */
async function changeParents(
  { ref, student, cls }: { ref: FirebaseFirestore.DocumentReference; student: StudentDoc; cls: ClassDoc },
  next: (parents: ParentEntry[]) => ParentEntry[]
): Promise<{ invited: boolean }> {
  const has = (list: ParentEntry[], email: string) => list.some((p) => emailOf(p.email) === emailOf(email));
  const before = student.parents ?? [];
  const planned = next(before);

  for (const { userId } of before.filter((p) => !has(planned, p.email))) {
    if (!userId) continue;
    const records = await Promise.all(
      ['homework', 'attendance'].map((name) =>
        db().collection(name).where('studentId', '==', ref.id).where('parentUserIds', 'array-contains', userId).get()
      )
    );
    const docs = records.flatMap((s) => s.docs);
    for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
      const batch = db().batch();
      for (const d of docs.slice(i, i + BATCH_LIMIT)) batch.update(d.ref, { parentUserIds: FieldValue.arrayRemove(userId) });
      await batch.commit();
    }
    // Usually an account the parent has since deleted.
    await db().collection('users').doc(userId).update({ studentIds: FieldValue.arrayRemove(ref.id) })
      .catch((err) => console.warn(`Could not unlink parent ${userId} from ${ref.id}:`, err));
  }

  return db().runTransaction(async (t) => {
    const fresh = await t.get(ref);
    const invites = await t.get(db().collection('invites').where('studentId', '==', ref.id));
    if (!fresh.exists) throw new HttpsError('not-found', 'Student not found.');
    const current = (fresh.data() as StudentDoc).parents ?? [];
    const parents = next(current);
    // Someone whose records weren't cleared above: they signed up while this ran.
    const leaving = current.filter((p) => !has(parents, p.email));
    if (leaving.some((p) => p.userId && !before.some((b) => b.userId === p.userId))) {
      throw new HttpsError('aborted', 'This parent just signed up. Please try again.');
    }

    for (const d of invites.docs) if (leaving.some((p) => emailOf(p.email) === emailOf(d.data().email))) t.delete(d.ref);
    const added = parents.filter((p) => !has(current, p.email));
    for (const p of added) {
      t.create(db().collection('invites').doc(), {
        email: p.email,
        studentId: ref.id,
        teacherId: cls.teacherId,
        status: 'pending',
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    t.update(ref, {
      parents,
      parentUserIds: parents.filter((p) => p.userId && p.inviteStatus === 'accepted').map((p) => p.userId),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { invited: added.length > 0 };
  });
}

/**
 * Add a parent, or with `replaces` (the email they're listed under) change
 * one. A new email is a new person: the old one loses access and the new one
 * is invited. The name of a parent who has signed up is theirs to change.
 */
export const saveParent = onCall({ region: REGION }, async (request): Promise<{ status: 'saved' | 'invited' }> => {
  const found = await studentInClass(request);
  const { data } = found;
  const firstName = nameIn(data.firstName, 'First name');
  const lastName = nameIn(data.lastName, 'Last name');
  const email = emailOf(data.email);
  if (!EMAIL.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email.');
  const replaces = emailOf(data.replaces);

  const { invited } = await changeParents(found, (parents) => {
    const at = replaces ? parents.findIndex((p) => emailOf(p.email) === replaces) : -1;
    if (replaces && at < 0) throw new HttpsError('not-found', 'This parent is no longer listed. Go back and try again.');
    if (parents.some((p, i) => i !== at && emailOf(p.email) === email)) {
      throw new HttpsError('already-exists', 'Another parent already uses this email.');
    }
    if (at < 0) {
      if (parents.length >= MAX_PARENTS) throw new HttpsError('failed-precondition', 'A student can have up to two parents.');
      return [...parents, { firstName, lastName, email, inviteStatus: 'pending' }];
    }
    return parents.map((p, i) => {
      if (i !== at) return p;
      if (email !== replaces) return { firstName, lastName, email, inviteStatus: 'pending' };
      return p.inviteStatus === 'accepted' ? p : { ...p, firstName, lastName };
    });
  });
  return { status: invited ? 'invited' : 'saved' };
});

export const removeParent = onCall({ region: REGION }, async (request): Promise<{ status: 'removed' }> => {
  const found = await studentInClass(request);
  const email = emailOf(found.data.email);
  await changeParents(found, (parents) => {
    const left = parents.filter((p) => emailOf(p.email) !== email);
    // Already gone: a repeat of a call whose reply was lost.
    if (left.length === parents.length) return parents;
    if (left.length === 0) throw new HttpsError('failed-precondition', 'A student needs at least one parent.');
    return left;
  });
  return { status: 'removed' };
});
