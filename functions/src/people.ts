/**
 * Names of other people, for the few screens that show them. No client may
 * read another account's `users` document (it holds an email, a push token
 * and more), so each of these checks the caller's reason and returns only
 * what the screen shows.
 */
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { emailOf, isOrgAdmin, orgTeacherIds, signedIn, teacherIdsOf } from './classTeachers';
import { mayAddTo } from './enrollment';
import { deleteInChunks } from './studentClasses';

const REGION = 'us-central1';
const db = () => getFirestore();
/** More than any school has asked for at once; bounds the reads. */
const MAX_PEOPLE = 300;

const idsIn = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v): v is string => typeof v === 'string' && !!v && !v.includes('/')))].slice(0, MAX_PEOPLE)
    : [];

export interface Person {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
}

export async function profiles(uids: string[]): Promise<Person[]> {
  if (uids.length === 0) return [];
  const docs = await db().getAll(...uids.map((id) => db().collection('users').doc(id)));
  return docs
    .filter((d) => d.exists) // a deleted account leaves nothing to show
    .map((d) => ({ uid: d.id, firstName: d.get('firstName') ?? '', lastName: d.get('lastName') ?? '', email: d.get('email') ?? '' }));
}

/** The most addresses Firebase Auth looks up in one call. */
const AUTH_LOOKUP = 100;

/**
 * Which of these addresses already have a parent account, so an invite email
 * can skip "download and sign up". Only for wording an email to that address:
 * never tell a teacher. An unverified account doesn't count, since anyone can
 * sign up under any address. If the lookup fails nobody counts, and they all
 * get the full instructions.
 */
export async function parentsWithAccounts(emails: string[]): Promise<Set<string>> {
  try {
    const unique = [...new Set(emails.map(emailOf))];
    const found = new Set<string>();
    for (let i = 0; i < unique.length; i += AUTH_LOOKUP) {
      const { users } = await getAuth().getUsers(unique.slice(i, i + AUTH_LOOKUP).map((email) => ({ email })));
      const verified = new Map(users.filter((u) => u.emailVerified && u.email).map((u) => [u.uid, emailOf(u.email)]));
      if (verified.size === 0) continue;
      const docs = await db().getAll(...[...verified.keys()].map((id) => db().collection('users').doc(id)));
      for (const d of docs) if (d.data()?.role === 'parent') found.add(verified.get(d.id)!);
    }
    return found;
  } catch (err) {
    console.warn('Could not check which parents have accounts:', err);
    return new Set();
  }
}

/**
 * People at a school, for its admins: `uids`, or with `teachers` everyone who
 * teaches one of its classes too. Someone is at the school if they teach
 * there, administer it, or have shifts or hours in it (they may have left).
 */
export const getOrgPeople = onCall({ region: REGION }, async (request): Promise<{ people: Person[] }> => {
  const uid = signedIn(request);
  const orgId = request.data?.orgId;
  if (!(await isOrgAdmin(uid, orgId))) throw new HttpsError('permission-denied', "Only the school's admins can see this.");

  const [org, teachers] = await Promise.all([db().collection('organizations').doc(orgId).get(), orgTeacherIds(orgId)]);
  const here = new Set([...teachers, ...((org.data()?.memberUserIds as string[] | undefined) ?? [])]);
  const asked = idsIn(request.data?.uids);
  const left = await Promise.all(
    asked.filter((id) => !here.has(id)).map(async (id) => {
      const found = await Promise.all(
        ['timeEntries', 'schedules'].map((name) =>
          db().collection(name).where('orgId', '==', orgId).where('teacherId', '==', id).limit(1).get()
        )
      );
      return found.some((s) => !s.empty) ? [id] : [];
    })
  );
  const wanted = [...(request.data?.teachers === true ? teachers : []), ...asked.filter((id) => here.has(id)), ...left.flat()];
  return { people: await profiles([...new Set(wanted)]) };
});

export interface RosterStudent {
  id: string;
  firstName: string;
  lastName: string;
  parentCount: number;
}

/** Who is in one of the school's classes, for its admins: names only, by last name. Not the students' records. */
export const getClassRoster = onCall({ region: REGION }, async (request): Promise<{ students: RosterStudent[] }> => {
  const uid = signedIn(request);
  const classId = request.data?.classId;
  const cls = typeof classId === 'string' && classId && !classId.includes('/')
    ? (await db().collection('classes').doc(classId).get()).data()
    : undefined;
  if (!cls || !(await isOrgAdmin(uid, cls.orgId))) throw new HttpsError('permission-denied', "Only the school's admins can see this.");

  const enrolled = await db().collection('enrollments').where('classId', '==', classId).where('active', '==', true).get();
  const ids = [...new Set(enrolled.docs.map((d) => d.data().studentId as string))];
  const docs = ids.length > 0 ? await db().getAll(...ids.map((id) => db().collection('students').doc(id))) : [];
  const students = docs
    .filter((d) => d.exists)
    .map((d) => ({
      id: d.id,
      firstName: d.get('firstName') ?? '',
      lastName: d.get('lastName') ?? '',
      parentCount: ((d.get('parents') as unknown[] | undefined) ?? []).length,
    }));
  return { students: students.sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`)) };
});

/** The owner and signed-up co-teachers of a class, for its teachers and its school's admins. */
export const getClassTeachers = onCall({ region: REGION }, async (request): Promise<{ teachers: Person[] }> => {
  const uid = signedIn(request);
  const classId = request.data?.classId;
  const cls = typeof classId === 'string' && classId && !classId.includes('/')
    ? (await db().collection('classes').doc(classId).get()).data()
    : undefined;
  if (!cls || !(await mayAddTo(uid, cls as Parameters<typeof mayAddTo>[1]))) {
    throw new HttpsError('permission-denied', 'Not authorized for this class.');
  }
  return { teachers: await profiles(teacherIdsOf(cls as Parameters<typeof teacherIdsOf>[0])) };
});

/** The student and whether the caller teaches them. Missing and not-yours read the same. */
async function taughtStudent(uid: string, studentId: unknown) {
  const snap =
    typeof studentId === 'string' && studentId && !studentId.includes('/')
      ? await db().collection('students').doc(studentId).get()
      : null;
  const data = snap?.data();
  // classId too, for a student whose classIds hasn't been worked out yet.
  const classIds = data ? idsIn([data.classId, ...((data.classIds as string[] | undefined) ?? [])]) : [];
  const classes = classIds.length > 0 ? await db().getAll(...classIds.map((id) => db().collection('classes').doc(id))) : [];
  const teaches = classes.some((c) => c.exists && teacherIdsOf(c.data() as Parameters<typeof teacherIdsOf>[0]).includes(uid));
  if (!snap || !data || !teaches) throw new HttpsError('permission-denied', 'Not authorized for this student.');
  return { ref: snap.ref, data };
}

/** The names a student's parents gave when they signed up, for the student's teachers. */
export const getParentNames = onCall(
  { region: REGION },
  async (request): Promise<{ names: Record<string, { firstName: string; lastName: string }> }> => {
    const { data } = await taughtStudent(signedIn(request), request.data?.studentId);
    const uids = idsIn(((data.parents ?? []) as { userId?: string }[]).map((p) => p.userId));
    return {
      names: Object.fromEntries((await profiles(uids)).map((p) => [p.uid, { firstName: p.firstName, lastName: p.lastName }])),
    };
  }
);

/**
 * Before a teacher takes parents off a student: remove the student from those
 * parents' accounts and withdraw their invites, so signing in doesn't link
 * them again. The app then saves the student's own list of parents.
 */
export const unlinkStudentParents = onCall({ region: REGION }, async (request): Promise<{ unlinked: number }> => {
  const { ref, data } = await taughtStudent(signedIn(request), request.data?.studentId);
  const emails = new Set(idsIn(request.data?.emails).map(emailOf));
  const leaving = ((data.parents ?? []) as { email?: string; userId?: string }[]).filter((p) => emails.has(emailOf(p.email)));

  for (const uid of new Set(leaving.map((p) => p.userId))) {
    if (!uid) continue;
    // Usually an account the parent has since deleted; the invite must still go.
    await db().collection('users').doc(uid).update({ studentIds: FieldValue.arrayRemove(ref.id) })
      .catch((err) => console.warn(`Could not unlink parent ${uid} from ${ref.id}:`, err));
  }
  const invites = await db().collection('invites').where('studentId', '==', ref.id).get();
  await deleteInChunks(invites.docs.filter((d) => emails.has(emailOf(d.data().email))).map((d) => d.ref));
  return { unlinked: leaving.length };
});
