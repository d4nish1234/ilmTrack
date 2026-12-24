/**
 * Who teaches a class: co-teachers, handing a class to another teacher, and a
 * teacher closing their account.
 *
 * These run here, not in the app, because each one looks someone up by email
 * or writes to another person's documents, and firestore.rules lets no client
 * do either (see "Who can read what" in CLAUDE.md).
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { deleteInChunks, inGroups, otherClassesOf, syncStudentClasses, syncStudentsInClass, unlinkParents } from './studentClasses';

const REGION = 'us-central1';
const db = () => getFirestore();
const BATCH_LIMIT = 450;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CoTeacher {
  email: string;
  userId?: string;
  inviteStatus: string;
  inviteSentAt?: Timestamp;
  acceptedAt?: Timestamp;
}

interface ClassDoc {
  name: string;
  teacherId: string;
  orgId?: string;
  admins?: CoTeacher[];
}

export const emailOf = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const accepted = (cls: ClassDoc) => (cls.admins ?? []).filter((a) => a.userId && a.inviteStatus === 'accepted');
/** Owner and accepted co-teachers. */
export const teacherIdsOf = (cls: ClassDoc): string[] => [
  ...new Set([cls.teacherId, ...accepted(cls).map((a) => a.userId as string)]),
];

export function signedIn(request: { auth?: { uid: string } }): string {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  return request.auth.uid;
}

export async function isOrgAdmin(uid: string, orgId: unknown): Promise<boolean> {
  if (typeof orgId !== 'string' || !orgId || orgId.includes('/')) return false;
  const org = await db().collection('organizations').doc(orgId).get();
  return ((org.data()?.memberUserIds as string[] | undefined) ?? []).includes(uid);
}

async function classFor(id: unknown): Promise<{ ref: FirebaseFirestore.DocumentReference; cls: ClassDoc } | null> {
  if (typeof id !== 'string' || !id || id.includes('/')) return null;
  const snap = await db().collection('classes').doc(id).get();
  return snap.exists ? { ref: snap.ref, cls: snap.data() as ClassDoc } : null;
}

/** A class whose teachers the caller may change: its owner, or its school's admins. Missing and not-yours read the same. */
async function managedClass(uid: string, id: unknown) {
  const found = await classFor(id);
  if (!found || !(found.cls.teacherId === uid || (await isOrgAdmin(uid, found.cls.orgId)))) {
    throw new HttpsError('permission-denied', "Only the class owner or the school's admins can do this.");
  }
  return found;
}

const teacherProfile = async (uid: string) => {
  const user = (await db().collection('users').doc(uid).get()).data();
  return user?.role === 'teacher' ? user : null;
};

/**
 * The teacher account for this address, if its owner has proved it is theirs.
 * Anyone can sign up under any address, so an unverified account must not be
 * given a class; it waits as an invite until they verify.
 */
async function teacherByEmail(email: string): Promise<string | null> {
  try {
    const account = await getAuth().getUserByEmail(email);
    return account.emailVerified && (await teacherProfile(account.uid)) ? account.uid : null;
  } catch (err) {
    if ((err as { code?: string }).code === 'auth/user-not-found') return null;
    throw err;
  }
}

async function updateAll(
  docs: FirebaseFirestore.QueryDocumentSnapshot[],
  data: (d: FirebaseFirestore.DocumentData) => FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>
) {
  for (let i = 0; i < docs.length; i += BATCH_LIMIT) {
    const batch = db().batch();
    for (const d of docs.slice(i, i + BATCH_LIMIT)) batch.update(d.ref, data(d.data()));
    await batch.commit();
  }
}

/** Homework and attendance of a class. Its students follow from syncStudentsInClass. */
async function recordsOf(classId: string) {
  const snaps = await Promise.all(
    ['homework', 'attendance'].map((name) => db().collection(name).where('classId', '==', classId).get())
  );
  return snaps.flatMap((s) => s.docs);
}

/** `users.classIds` / `adminClassIds` are lookup hints: a missing account is fine. */
async function hint(uid: string, data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>) {
  await db().collection('users').doc(uid).update(data).catch((err) => console.warn(`No profile for ${uid}:`, err));
}

export const addCoTeacher = onCall({ region: REGION }, async (request): Promise<{ status: 'accepted' | 'pending' }> => {
  const uid = signedIn(request);
  const { ref, cls } = await managedClass(uid, request.data?.classId);
  const email = emailOf(request.data?.email);
  if (!EMAIL.test(email)) throw new HttpsError('invalid-argument', 'Enter a valid email.');
  const teacherId = await teacherByEmail(email);
  if (teacherId === cls.teacherId) throw new HttpsError('already-exists', 'This teacher already owns the class');
  // Records first: the co-teacher's lists fill the moment the class appears.
  if (teacherId) await updateAll(await recordsOf(ref.id), () => ({ invitedTeacherIds: FieldValue.arrayUnion(teacherId) }));

  const now = Timestamp.now();
  await db().runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data() as ClassDoc | undefined;
    if (!fresh || fresh.teacherId !== cls.teacherId) throw new HttpsError('aborted', 'This class just changed. Please try again.');
    if ((fresh.admins ?? []).some((a) => emailOf(a.email) === email)) {
      throw new HttpsError('already-exists', 'This teacher already has access');
    }
    const added: CoTeacher = {
      email,
      inviteStatus: teacherId ? 'accepted' : 'pending',
      inviteSentAt: now,
      ...(teacherId ? { userId: teacherId, acceptedAt: now } : {}),
    };
    const next = { ...fresh, admins: [...(fresh.admins ?? []), added] };
    t.update(ref, { admins: next.admins, adminUserIds: teacherIdsOf(next), updatedAt: FieldValue.serverTimestamp() });
    // Emails them, through sendTeacherInviteEmail. userId stops the app from
    // accepting it again at their next sign-in.
    t.create(db().collection('adminInvites').doc(), {
      email,
      classId: ref.id,
      status: added.inviteStatus,
      ...(teacherId ? { userId: teacherId } : {}),
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  if (teacherId) {
    await syncStudentsInClass(ref.id);
    await hint(teacherId, { adminClassIds: FieldValue.arrayUnion(ref.id) });
  }
  return { status: teacherId ? 'accepted' : 'pending' };
});

/** Take co-teachers matching `who` off a class, with their invites. onTeacherRemoved takes them off its records. */
async function dropCoTeachers(ref: FirebaseFirestore.DocumentReference, who: (a: CoTeacher) => boolean): Promise<CoTeacher[]> {
  const gone = await db().runTransaction(async (t) => {
    const cls = (await t.get(ref)).data() as ClassDoc | undefined;
    const leaving = (cls?.admins ?? []).filter(who);
    if (!cls || leaving.length === 0) return [];
    const next = { ...cls, admins: (cls.admins ?? []).filter((a) => !who(a)) };
    t.update(ref, { admins: next.admins, adminUserIds: teacherIdsOf(next), updatedAt: FieldValue.serverTimestamp() });
    return leaving;
  });
  for (const a of gone) {
    const invites = await db().collection('adminInvites').where('email', '==', emailOf(a.email)).where('classId', '==', ref.id).get();
    await deleteInChunks(invites.docs.map((d) => d.ref));
    if (a.userId) await hint(a.userId, { adminClassIds: FieldValue.arrayRemove(ref.id) });
  }
  return gone;
}

export const removeCoTeacher = onCall({ region: REGION }, async (request): Promise<{ removed: boolean }> => {
  const { ref } = await managedClass(signedIn(request), request.data?.classId);
  const email = emailOf(request.data?.email);
  if (!email) throw new HttpsError('invalid-argument', 'Missing email.');
  return { removed: (await dropCoTeachers(ref, (a) => emailOf(a.email) === email)).length > 0 };
});

/**
 * Make `toId` the owner of a class. Records first, the class last but one:
 * stopped before it, run it again; after it, onTeacherRemoved does the rest.
 */
async function giveClass(ref: FirebaseFirestore.DocumentReference, from: string, toId: string, keepPrevious: boolean) {
  const previous = (await db().collection('users').doc(from).get()).data();
  const staying = keepPrevious && !!previous?.email;
  await updateAll(await recordsOf(ref.id), (d) => ({
    invitedTeacherIds: [
      ...new Set([...((d.invitedTeacherIds as string[] | undefined) ?? []), toId]),
    ].filter((id) => staying || id !== from),
    ...(!staying && d.teacherId === from ? { teacherId: toId } : {}),
  }));

  const now = Timestamp.now();
  const newEmail = emailOf((await db().collection('users').doc(toId).get()).data()?.email);
  await db().runTransaction(async (t) => {
    const fresh = (await t.get(ref)).data() as ClassDoc | undefined;
    if (!fresh || fresh.teacherId !== from) throw new HttpsError('aborted', 'This class just changed. Please try again.');
    const others = (fresh.admins ?? []).filter((a) => a.userId !== toId && a.userId !== from && emailOf(a.email) !== newEmail);
    const next = {
      ...fresh,
      teacherId: toId,
      admins: [
        ...others,
        ...(staying
          ? [{ email: emailOf(previous!.email), userId: from, inviteStatus: 'accepted', inviteSentAt: now, acceptedAt: now }]
          : []),
      ],
    };
    t.update(ref, {
      teacherId: toId,
      admins: next.admins,
      adminUserIds: teacherIdsOf(next),
      updatedAt: FieldValue.serverTimestamp(),
    });
  });

  await syncStudentsInClass(ref.id);
  await hint(toId, { classIds: FieldValue.arrayUnion(ref.id), adminClassIds: FieldValue.arrayRemove(ref.id) });
  await hint(from, {
    classIds: FieldValue.arrayRemove(ref.id),
    adminClassIds: staying ? FieldValue.arrayUnion(ref.id) : FieldValue.arrayRemove(ref.id),
  });
  // An invite left over for the new owner would list them as a co-teacher again.
  const old = await db().collection('adminInvites').where('email', '==', newEmail).where('classId', '==', ref.id).get();
  await deleteInChunks(old.docs.map((d) => d.ref));
}

/**
 * Make another teacher the owner of a school's class. Only an admin of that
 * school, and only to someone at it (`toUserId`: they teach one of its classes
 * or administer it). Everything in the class stays, and the teacher it had
 * becomes a co-teacher; removeCoTeacher takes them off if they are leaving.
 */
export const transferClass = onCall({ region: REGION }, async (request): Promise<{ status: 'transferred' }> => {
  const uid = signedIn(request);
  const found = await classFor(request.data?.classId);
  if (!found || !(await isOrgAdmin(uid, found.cls.orgId))) {
    throw new HttpsError('permission-denied', "Only the school's admins can change who owns its classes.");
  }
  const { ref, cls } = found;
  const to: unknown = request.data?.toUserId;
  if (typeof to !== 'string' || !to || to.includes('/')) throw new HttpsError('invalid-argument', 'Choose a teacher.');
  if (to === cls.teacherId) throw new HttpsError('failed-precondition', 'They already own this class.');
  const atSchool = (await isOrgAdmin(to, cls.orgId)) || (await orgTeacherIds(cls.orgId!)).has(to);
  if (!atSchool || !(await teacherProfile(to))) throw new HttpsError('not-found', "That teacher isn't at this school.");

  await giveClass(ref, cls.teacherId, to, true);
  console.log(`transferClass: ${ref.id} from ${cls.teacherId} to ${to} by ${uid}`);
  return { status: 'transferred' };
});

/** Everyone who teaches one of the school's classes. */
export async function orgTeacherIds(orgId: string): Promise<Set<string>> {
  const classes = await db().collection('classes').where('orgId', '==', orgId).get();
  return new Set(classes.docs.flatMap((d) => teacherIdsOf(d.data() as ClassDoc)));
}

/**
 * Delete a class with its homework and attendance, and every student (with
 * parent/invite links) who isn't also in another class.
 */
export async function deleteClassAndRecords(classDoc: FirebaseFirestore.DocumentSnapshot) {
  const classId = classDoc.id;
  const cls = classDoc.data() as ClassDoc;

  // 1. Everyone in the class: enrolled in it, or filed under it with the
  // enrolment not written yet. Students also in another class only leave this
  // one; the rest are deleted, and taken off their parents' accounts.
  const [enrollmentSnapshot, filedSnapshot] = await Promise.all([
    db().collection('enrollments').where('classId', '==', classId).get(),
    db().collection('students').where('classId', '==', classId).get(),
  ]);
  const students = new Map<string, FirebaseFirestore.DocumentSnapshot>(filedSnapshot.docs.map((d) => [d.id, d]));
  const enrolledElsewhere = [
    ...new Set(enrollmentSnapshot.docs.map((d) => d.data().studentId as string)),
  ].filter((id) => id && !students.has(id));
  if (enrolledElsewhere.length > 0) {
    const docs = await db().getAll(...enrolledElsewhere.map((id) => db().collection('students').doc(id)));
    for (const d of docs) if (d.exists) students.set(d.id, d);
  }

  const staying: string[] = [];
  const leaving: FirebaseFirestore.DocumentReference[] = [];
  await inGroups([...students.values()], async (student) => {
    if ((await otherClassesOf(student, classId)).length > 0) {
      staying.push(student.id);
    } else {
      leaving.push(student.ref);
      await unlinkParents(student);
    }
  });

  // 2. Every teacher's records, then the enrolments (one left behind would
  // name a class that no longer exists). The class itself goes last, so an
  // interrupted run can be run again.
  const [homework, attendance] = await Promise.all(
    ['homework', 'attendance'].map((name) => db().collection(name).where('classId', '==', classId).get())
  );
  await deleteInChunks([
    ...homework.docs.map((d) => d.ref),
    ...attendance.docs.map((d) => d.ref),
    ...leaving,
    ...enrollmentSnapshot.docs.map((d) => d.ref),
    classDoc.ref,
  ]);
  await inGroups(staying, syncStudentClasses);

  // 3. The lookup hints on its teachers' accounts.
  await hint(cls.teacherId, { classIds: FieldValue.arrayRemove(classId) });
  for (const a of cls.admins ?? []) if (a.userId) await hint(a.userId, { adminClassIds: FieldValue.arrayRemove(classId) });

  return { deletedStudents: leaving.length, deletedHomework: homework.size, deletedAttendance: attendance.size };
}

interface OrgMember {
  userId: string;
  email: string;
  role: 'owner' | 'admin';
}

const membersOf = (org: FirebaseFirestore.DocumentSnapshot) => (org.data()?.members as OrgMember[] | undefined) ?? [];

/** Those of `uids` who still have a teacher account, in the same order. */
async function stillTeachers(uids: string[]): Promise<string[]> {
  if (uids.length === 0) return [];
  const docs = await db().getAll(...uids.map((id) => db().collection('users').doc(id)));
  return docs.filter((d) => d.data()?.role === 'teacher').map((d) => d.id);
}

/**
 * Who a school's class goes to when its teacher leaves: the school's admin,
 * its owner first. Without one, a co-teacher of the class, then anyone who
 * teaches there. Null when nobody else is at the school.
 */
async function heirOf(cls: ClassDoc, leaving: string): Promise<string | null> {
  const members = membersOf(await db().collection('organizations').doc(cls.orgId!).get());
  const inOrder = [
    ...members.filter((m) => m.role === 'owner').map((m) => m.userId),
    ...members.map((m) => m.userId),
    ...teacherIdsOf(cls),
    ...(await orgTeacherIds(cls.orgId!)),
  ];
  return (await stillTeachers([...new Set(inOrder)].filter((id) => id !== leaving)))[0] ?? null;
}

/**
 * A teacher closing their account. Their own classes are deleted, they leave
 * the ones they co-teach, and their profile goes; the app then deletes the
 * sign-in itself. Never refused because of a class (the stores require that
 * people can always delete their account): a school's class goes to the
 * school's admin, with its students and records.
 *
 * A school keeps an admin. Its only one names the next in `nextAdmins`
 * ({orgId: uid}), someone who teaches there; without that nothing changes and
 * it is refused, unless nobody else is at the school. Safe to run again.
 */
export const closeTeacherAccount = onCall({ region: REGION, timeoutSeconds: 300 }, async (request): Promise<{ status: 'closed' }> => {
  const uid = signedIn(request);
  const user = (await db().collection('users').doc(uid).get()).data();
  if (user && user.role !== 'teacher') throw new HttpsError('failed-precondition', 'Only teacher accounts use this.');
  const nextAdmins = (request.data?.nextAdmins ?? {}) as Record<string, unknown>;

  // 1. Every school they administer has someone to take over, before anything changes.
  const orgs = await db().collection('organizations').where('memberUserIds', 'array-contains', uid).get();
  const plans = await Promise.all(
    orgs.docs.map(async (org) => {
      const teachers = await orgTeacherIds(org.id);
      const others = await stillTeachers(
        [...new Set([...membersOf(org).map((m) => m.userId), ...teachers])].filter((id) => id !== uid)
      );
      const admins = others.filter((id) => membersOf(org).some((m) => m.userId === id));
      const next = nextAdmins[org.id];
      if (admins.length === 0 && others.length > 0 && !(typeof next === 'string' && others.includes(next))) {
        throw needsAdmin(org.data().name, org.id);
      }
      // Admins whose accounts are gone, so they don't count as one.
      const gone = membersOf(org).map((m) => m.userId).filter((id) => !others.includes(id));
      return { org, others, gone, next: admins.length === 0 && others.length > 0 ? (next as string) : null };
    })
  );
  for (const { org, others, gone, next } of plans) {
    const nextEmail = next ? emailOf((await db().collection('users').doc(next).get()).data()?.email) : '';
    await db().runTransaction(async (t) => {
      const fresh = await t.get(org.ref);
      const members = membersOf(fresh).filter((m) => m.userId !== uid && !gone.includes(m.userId));
      if (members.length === 0 && next) members.push({ userId: next, email: nextEmail, role: 'owner' });
      // The other admin left while this ran.
      if (members.length === 0 && others.length > 0) throw needsAdmin(org.data().name, org.id);
      if (members.length > 0 && !members.some((m) => m.role === 'owner')) members[0] = { ...members[0], role: 'owner' };
      t.update(org.ref, { members, memberUserIds: members.map((m) => m.userId), updatedAt: FieldValue.serverTimestamp() });
    });
  }

  // 2. Their classes: a school's to its admin, the rest deleted.
  const owned = await db().collection('classes').where('teacherId', '==', uid).get();
  for (const d of owned.docs) {
    const cls = d.data() as ClassDoc;
    const heir = cls.orgId ? await heirOf(cls, uid) : null;
    if (heir) {
      await giveClass(d.ref, uid, heir, false);
      console.log(`closeTeacherAccount: ${d.id} from ${uid} to ${heir}`);
    } else {
      await deleteClassAndRecords(d);
    }
  }

  // 3. What they co-teach, and their profile.
  const coTaught = await db().collection('classes').where('adminUserIds', 'array-contains', uid).get();
  for (const d of coTaught.docs) await dropCoTeachers(d.ref, (a) => a.userId === uid);

  await db().collection('users').doc(uid).delete();
  return { status: 'closed' };
});

const needsAdmin = (name: string, orgId: string) =>
  new HttpsError('failed-precondition', `You are the only admin of ${name}. Choose who should be its admin next.`, { orgId });
