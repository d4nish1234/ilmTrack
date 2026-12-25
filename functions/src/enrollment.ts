/**
 * Adding a child to a class: look for them by a parent's email, enrol the
 * child who is already there, or add a new one. One child has one record
 * inside a school, however many of its teachers add them.
 *
 *   findChildren   parent email -> that parent's children the caller may see
 *   enrollStudent  put one of those children in this class too
 *   addStudent     a new child; asks first if one already looks the same
 *
 * What a caller is told: names of children who are in a class they teach or
 * in a class of the same school (mayOffer), and nothing else. Not which class,
 * not that anyone was left out, and not whether an email has an account.
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { checkRow } from './importStudentsCore';
import { looksLikeSameChild, mayOffer, type ScopeClass } from './enrollmentCore';
import { enrollInClass } from './studentClasses';

const REGION = 'us-central1';
const db = () => getFirestore();

const ID = /^[A-Za-z0-9_-]{1,128}$/;
/** Bounds the reads one email can cause; no family comes close. */
const MAX_CHILDREN = 50;

export interface ClassDoc {
  teacherId: string;
  orgId?: string;
  admins?: { userId?: string; inviteStatus?: string }[];
}

interface ParentEntry {
  firstName?: string;
  lastName?: string;
  email?: string;
  userId?: string;
  inviteStatus?: string;
}

interface StudentDoc {
  firstName: string;
  lastName: string;
  classId?: string;
  parents?: ParentEntry[];
}

export interface FoundChild {
  studentId: string;
  firstName: string;
  lastName: string;
  /** Already in the class being added to. */
  inClass: boolean;
}

export const teaches = (uid: string, cls: ClassDoc): boolean =>
  cls.teacherId === uid || (cls.admins ?? []).some((a) => a.userId === uid && a.inviteStatus === 'accepted');

/** Owner, accepted co-teacher, or an admin of the class's organization. */
export async function mayAddTo(uid: string, cls: ClassDoc): Promise<boolean> {
  if (teaches(uid, cls)) return true;
  if (!cls.orgId) return false;
  const org = await db().collection('organizations').doc(cls.orgId).get();
  return ((org.data()?.memberUserIds as string[] | undefined) ?? []).includes(uid);
}

/** The class's size, counted from its enrolments, so it can't drift. */
export async function setStudentCount(classId: string): Promise<void> {
  const classRef = db().collection('classes').doc(classId);
  await db().runTransaction(async (t) => {
    const enrolled = await t.get(
      db().collection('enrollments').where('classId', '==', classId).where('active', '==', true).count()
    );
    t.update(classRef, { studentCount: enrolled.data().count });
  });
}

const emailOf = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const hasParent = (s: StudentDoc, email: string) => (s.parents ?? []).some((p) => emailOf(p.email) === email);

/** The signed-in caller and a class they may add to; refuses anyone else. */
async function callerAndClass(request: { auth?: { uid: string }; data?: unknown }) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  const data = (request.data ?? {}) as Record<string, unknown>;
  if (typeof data.classId !== 'string' || !ID.test(data.classId)) {
    throw new HttpsError('invalid-argument', 'Missing classId.');
  }
  const snap = await db().collection('classes').doc(data.classId).get();
  // Missing and not-yours read the same, so a class id can't be probed.
  if (!snap.exists || !(await mayAddTo(request.auth.uid, snap.data() as ClassDoc))) {
    throw new HttpsError('permission-denied', 'You cannot add students to this class.');
  }
  return { uid: request.auth.uid, data, classId: data.classId, cls: snap.data() as ClassDoc };
}

/**
 * This parent's children that the caller may be shown.
 *
 * Students can't be queried by a parent's email (parents are objects in an
 * array), so candidates come from the invites sent to it and from the
 * accounts registered under it. Those are only leads: a child counts when
 * their own record names this email as a parent.
 */
export async function childrenOf(email: string, uid: string, classId: string, cls: ClassDoc) {
  const [invites, accounts] = await Promise.all([
    db().collection('invites').where('email', '==', email).get(),
    db().collection('users').where('email', '==', email).limit(5).get(),
  ]);
  const linked = await Promise.all(
    accounts.docs.map((a) => db().collection('students').where('parentUserIds', 'array-contains', a.id).get())
  );
  const ids = [
    ...new Set([...invites.docs.map((d) => d.data().studentId as string), ...linked.flatMap((s) => s.docs.map((d) => d.id))]),
  ].filter(Boolean).slice(0, MAX_CHILDREN);
  if (ids.length === 0) return [];

  const students = (await db().getAll(...ids.map((id) => db().collection('students').doc(id)))).filter(
    (s) => s.exists && hasParent(s.data() as StudentDoc, email)
  );

  const enrolledIn = new Map<string, string[]>();
  await Promise.all(
    students.map(async (s) => {
      const rows = await db().collection('enrollments').where('studentId', '==', s.id).where('active', '==', true).get();
      // classId too, for a student whose enrolment the create trigger hasn't written yet.
      const all = [...rows.docs.map((d) => d.data().classId as string), (s.data() as StudentDoc).classId];
      enrolledIn.set(s.id, [...new Set(all.filter((id): id is string => !!id))]);
    })
  );
  const classIds = [...new Set([...enrolledIn.values()].flat())];
  if (classIds.length === 0) return [];
  const classes = new Map<string, ScopeClass>();
  for (const c of await db().getAll(...classIds.map((id) => db().collection('classes').doc(id)))) {
    if (!c.exists) continue;
    const data = c.data() as ClassDoc;
    classes.set(c.id, { id: c.id, orgId: data.orgId, teaches: teaches(uid, data) });
  }

  const target: ScopeClass = { id: classId, orgId: cls.orgId, teaches: teaches(uid, cls) };
  return students.flatMap((s) => {
    const own = enrolledIn.get(s.id)!.flatMap((id) => classes.get(id) ?? []);
    const inClass = own.some((c) => c.id === classId);
    return inClass || mayOffer(target, own) ? [{ id: s.id, data: s.data() as StudentDoc, inClass }] : [];
  });
}

const shown = (c: { id: string; data: StudentDoc; inClass: boolean }): FoundChild => ({
  studentId: c.id,
  firstName: c.data.firstName,
  lastName: c.data.lastName,
  inClass: c.inClass,
});

export interface FoundParent {
  firstName: string;
  lastName: string;
  /** The name is the one on their own account, so theirs to change. */
  signedUp: boolean;
}

export const findChildren = onCall(
  { region: REGION },
  async (request): Promise<{ children: FoundChild[]; parent: FoundParent | null }> => {
    const { uid, data, classId, cls } = await callerAndClass(request);
    const email = emailOf(data.email);
    if (!email) throw new HttpsError('invalid-argument', 'Missing email.');

    const found = await childrenOf(email, uid, classId, cls);
    // Only from those children's records, and the account linked to them: never
    // by looking the email up, or any email could be turned into a name.
    const entries = found.flatMap((c) => c.data.parents ?? []).filter((p) => emailOf(p.email) === email);
    const linked = entries.find((p) => p.userId && p.inviteStatus === 'accepted')?.userId;
    const account = linked ? (await db().collection('users').doc(linked).get()).data() : undefined;
    const signedUp = !!account?.firstName && !!account.lastName;
    const name = signedUp ? account : entries.find((p) => p.firstName && p.lastName);
    return {
      children: found.map(shown).sort((a, b) => a.firstName.localeCompare(b.firstName)),
      parent: name ? { firstName: name.firstName as string, lastName: name.lastName as string, signedUp } : null,
    };
  }
);

/** Safe to repeat: the enrolment's id comes from the student and the class. */
export const enrollStudent = onCall(
  { region: REGION },
  async (request): Promise<{ status: 'enrolled' | 'already-in-class' }> => {
    const { uid, data, classId, cls } = await callerAndClass(request);
    const email = emailOf(data.email);
    const studentId = data.studentId;
    if (!email || typeof studentId !== 'string') throw new HttpsError('invalid-argument', 'Missing student or email.');

    // Only a child findChildren would have shown them, asked again here.
    const child = (await childrenOf(email, uid, classId, cls)).find((c) => c.id === studentId);
    if (!child) throw new HttpsError('not-found', 'Student not found.');

    // On a repeat too: it finishes an earlier call that stopped part-way.
    if (!(await enrollInClass(studentId, classId, cls))) throw new HttpsError('not-found', 'Student not found.');
    await setStudentCount(classId);
    return { status: child.inClass ? 'already-in-class' : 'enrolled' };
  }
);

export type AddStudentResult =
  | { status: 'added'; studentId: string }
  /** Nothing written: one of these may be the same child. `email` is the typed parent they share, for enrollStudent. */
  | { status: 'similar'; children: (FoundChild & { email: string })[] };

/**
 * `requestId` is made once per form and becomes the student's id, so a retry
 * after a lost reply, or a double tap, doesn't add the child twice.
 * `differentFrom` lists the children the teacher has said this isn't.
 */
export const addStudent = onCall({ region: REGION }, async (request): Promise<AddStudentResult> => {
  const { uid, data, classId, cls } = await callerAndClass(request);
  const requestId = data.requestId;
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9]{20,40}$/.test(requestId)) {
    throw new HttpsError('invalid-argument', 'Missing requestId.');
  }
  const checked = checkRow(data.student);
  if ('message' in checked) throw new HttpsError('invalid-argument', checked.message);
  const { student } = checked;

  const studentRef = db().collection('students').doc(requestId);
  const earlier = await studentRef.get();
  if (!earlier.exists) {
    // Never itself: the other half of a double tap may have just written it.
    const differentFrom = new Set([requestId, ...(Array.isArray(data.differentFrom) ? data.differentFrom : [])]);
    const known = new Map<string, FoundChild & { email: string }>();
    for (const parent of student.parents) {
      for (const c of await childrenOf(parent.email, uid, classId, cls)) known.set(c.id, { ...shown(c), email: parent.email });
    }
    const similar = [...known.values()].filter((c) => !differentFrom.has(c.studentId) && looksLikeSameChild(c, student));
    if (similar.length > 0) return { status: 'similar', children: similar };
  } else if (earlier.data()!.classId !== classId) {
    throw new HttpsError('already-exists', 'That request was already used.');
  }

  await db().runTransaction(async (t) => {
    if ((await t.get(studentRef)).exists) return;
    // The fields the app's own create wrote before 1.17, and importStudents writes.
    t.create(studentRef, {
      firstName: student.firstName,
      lastName: student.lastName,
      classId,
      classIds: [classId],
      teacherId: cls.teacherId,
      parents: student.parents.map((p) => ({ ...p, inviteStatus: 'pending' })),
      parentUserIds: [],
      invitedTeacherIds: [
        cls.teacherId,
        ...(cls.admins ?? []).filter((a) => a.userId && a.inviteStatus === 'accepted').map((a) => a.userId as string),
      ],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    t.set(db().collection('enrollments').doc(`${requestId}_${classId}`), {
      studentId: requestId,
      classId,
      active: true,
      joinedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
    });
    // Each one emails its parent, through sendParentInviteEmail.
    for (const parent of student.parents) {
      t.create(db().collection('invites').doc(), {
        email: parent.email,
        studentId: requestId,
        teacherId: cls.teacherId,
        status: 'pending',
        createdAt: FieldValue.serverTimestamp(),
      });
    }
  });
  await setStudentCount(classId);
  return { status: 'added', studentId: requestId };
});
