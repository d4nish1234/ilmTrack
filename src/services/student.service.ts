import { firestore, functions } from '../config/firebase';
import {
  collection,
  doc,
  getDoc,
  updateDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Student, CreateStudentData, InviteStatus, Parent } from '../types';
import { getClass } from './class.service';
import { getStudentsInClass, subscribeToEnrolledStudents } from './enrollment.service';

const studentsRef = collection(firestore, 'students');

/**
 * Extract accepted parent userIds from a student's parents array.
 */
export function getParentUserIds(parents: Parent[]): string[] {
  return parents
    .filter((p) => p.userId && p.inviteStatus === 'accepted')
    .map((p) => p.userId!);
}

/**
 * Get all teacher userIds who should have access to docs in this class.
 * Includes the class owner AND all accepted invited teachers.
 */
export async function getInvitedTeacherIds(classId: string): Promise<string[]> {
  const classDoc = await getClass(classId);
  if (!classDoc) return [];
  const teacherIds: string[] = [classDoc.teacherId];
  for (const a of classDoc.admins || []) {
    if (a.userId && a.inviteStatus === 'accepted') {
      teacherIds.push(a.userId);
    }
  }
  return teacherIds;
}

/**
 * Add one student. The console's bulk import, the `importStudents` Cloud
 * Function (functions/src/importStudents.ts), writes students the same way:
 * change the two together.
 */
/** One of this parent's children, as findChildren and addStudent describe them. */
export interface FoundChild {
  studentId: string;
  firstName: string;
  lastName: string;
  /** Already in the class being added to. */
  inClass: boolean;
}

/** `email` is the parent's email they share with the new child, for enrollStudent. */
export type SimilarChild = FoundChild & { email: string };

/**
 * This parent's children that may be added to the class: those in a class you
 * teach, or in one of the same school. `parent` is null when no child was
 * found. With `signedUp` the name is their account's, and theirs to change.
 */
export async function findChildren(
  classId: string,
  email: string
): Promise<{ children: FoundChild[]; parent: { firstName: string; lastName: string; signedUp: boolean } | null }> {
  return (await httpsCallable<object, Awaited<ReturnType<typeof findChildren>>>(functions, 'findChildren')({ classId, email })).data;
}

/** Put a child findChildren returned in this class too: the same record, not a copy. */
export async function enrollStudent(
  classId: string,
  studentId: string,
  email: string
): Promise<{ status: 'enrolled' | 'already-in-class' }> {
  return (
    await httpsCallable<object, Awaited<ReturnType<typeof enrollStudent>>>(functions, 'enrollStudent')({ classId, studentId, email })
  ).data;
}

/** An id for one Add Student form, so sending it twice adds one child. */
export const newRequestId = (): string => doc(studentsRef).id;

/**
 * Add a new child. Writes nothing and returns `similar` when a child of the
 * same parent has a name like this one; call again with them in
 * `differentFrom` once the teacher says it's a different child.
 */
export async function addStudent(
  classId: string,
  requestId: string,
  student: CreateStudentData,
  differentFrom: string[]
): Promise<{ status: 'added'; studentId: string } | { status: 'similar'; children: SimilarChild[] }> {
  return (
    await httpsCallable<object, Awaited<ReturnType<typeof addStudent>>>(functions, 'addStudent')({
      classId, requestId, student, differentFrom,
    })
  ).data;
}

/**
 * The roster for a class.
 *
 * Membership now comes from `enrollments`, so a student in two classes is one
 * document rather than two. `teacherId` is no longer part of the lookup — it
 * only ever narrowed the query to satisfy the old security rules, and
 * authorization is now derived from the class itself. Kept in the signature so
 * every caller stays unchanged; see ../../todo.md step 4.
 */
export async function getStudents(classId: string, _teacherId?: string): Promise<Student[]> {
  return getStudentsInClass(classId);
}

export function subscribeToStudents(
  classId: string,
  _teacherId: string | undefined,
  onUpdate: (students: Student[]) => void,
  onError: (error: Error) => void
): () => void {
  return subscribeToEnrolledStudents(classId, onUpdate, onError);
}

export function subscribeToStudentsAsAdmin(
  classId: string,
  _adminUid: string | undefined,
  onUpdate: (students: Student[]) => void,
  onError: (error: Error) => void
): () => void {
  // Identical to subscribeToStudents now. The two existed only because the
  // old rules needed a different identity filter for an owner than for a
  // co-teacher; derived access makes that distinction disappear. Kept as a
  // separate export so callers do not have to change.
  return subscribeToEnrolledStudents(classId, onUpdate, onError);
}

export async function getStudent(studentId: string): Promise<Student | null> {
  const docRef = doc(firestore, 'students', studentId);
  const docSnap = await getDoc(docRef);
  if (!docSnap.exists()) return null;
  return { id: docSnap.id, ...docSnap.data() } as Student;
}

/**
 * Whether this class uses Quran Mode for this student. Each class keeps its
 * own, on the enrolment; until a class has set one, what older builds saved
 * on the student counts.
 */
export async function getQuranMode(studentId: string, classId: string, student: Student | null): Promise<boolean> {
  // Refused rather than missing when there is no such enrolment (see
  // getStudentsByIds in enrollment.service.ts); the student's setting then.
  const enrolment = await getDoc(doc(firestore, 'enrollments', `${studentId}_${classId}`)).catch(() => null);
  return enrolment?.data()?.surahAyahMode ?? student?.surahAyahMode ?? false;
}

export async function setQuranMode(studentId: string, classId: string, enabled: boolean): Promise<void> {
  await updateDoc(doc(firestore, 'enrollments', `${studentId}_${classId}`), { surahAyahMode: enabled });
}

/** A student as their page, Edit Student and the parent sheet show them. */
export interface StudentProfile {
  firstName: string;
  lastName: string;
  parents: { firstName: string; lastName: string; email: string; inviteStatus: InviteStatus }[];
  /** Their classes at the school. Only for its admins. */
  classes?: { id: string; name: string; teacherName: string }[];
}

/**
 * A student in one of your classes, or with `asOrgAdmin` in one of your
 * school's. A parent who has signed up is under the name they gave, not the
 * one the teacher typed. Null when there is no such student (any more).
 */
export async function getStudentProfile(studentId: string, classId: string, asOrgAdmin: boolean): Promise<StudentProfile | null> {
  try {
    if (asOrgAdmin) {
      return (await httpsCallable<object, StudentProfile>(functions, 'getSchoolStudent')({ studentId, classId })).data;
    }
    const student = await getStudent(studentId);
    if (!student) return null;
    const names = student.parents.some((p) => p.userId)
      ? await getParentNames(studentId).catch((err) => {
          console.error('Error loading parent names:', err);
          return {} as Awaited<ReturnType<typeof getParentNames>>;
        })
      : {};
    return {
      firstName: student.firstName,
      lastName: student.lastName,
      parents: student.parents.map((p) => ({
        ...((p.userId && names[p.userId]) || { firstName: p.firstName, lastName: p.lastName }),
        email: p.email,
        inviteStatus: p.inviteStatus,
      })),
    };
  } catch (err) {
    // A student who was deleted reads as refused.
    if ((err as { code?: string }).code?.endsWith('permission-denied')) return null;
    throw err;
  }
}

// Editing a student: for the teachers of a class they're in and the admins of
// its school. The functions check, and do the whole change or none of it
// (functions/src/students.ts); their refusals are written to be shown.

export async function updateStudentName(studentId: string, classId: string, name: { firstName: string; lastName: string }): Promise<void> {
  await httpsCallable(functions, 'updateStudentName')({ studentId, classId, ...name });
}

/**
 * Add a parent, or change the one listed under the email `replaces`. A new
 * email takes that parent's access away and invites the new address:
 * 'invited' means an invitation was emailed.
 */
export async function saveParent(
  studentId: string,
  classId: string,
  parent: { firstName: string; lastName: string; email: string; replaces?: string }
): Promise<'saved' | 'invited'> {
  return (await httpsCallable<object, { status: 'saved' | 'invited' }>(functions, 'saveParent')({ studentId, classId, ...parent })).data.status;
}

export async function removeParent(studentId: string, classId: string, email: string): Promise<void> {
  await httpsCallable(functions, 'removeParent')({ studentId, classId, email });
}

/**
 * Take a student out of a class. The Cloud Function deletes their homework
 * and attendance in it, and, when it's the only class they're in, the student
 * and their parents' links too. Someone also in another class keeps that
 * class, its records and their parents.
 */
export async function removeStudentFromClass(
  studentId: string,
  classId: string
): Promise<void> {
  // The function keeps this name: builds up to 1.16 call it.
  const deleteStudentData = httpsCallable<
    { studentId: string; classId: string; recount: true },
    { deletedHomework: number; deletedAttendance: number; studentDeleted: boolean }
  >(functions, 'deleteStudentData');

  await deleteStudentData({ studentId, classId, recount: true });
}

export async function searchStudents(
  classId: string,
  teacherId: string,
  queryStr: string
): Promise<Student[]> {
  const students = await getStudents(classId, teacherId);
  const lowerQuery = queryStr.toLowerCase();

  return students.filter(
    (student) =>
      student.firstName.toLowerCase().includes(lowerQuery) ||
      student.lastName.toLowerCase().includes(lowerQuery)
  );
}

/**
 * The names a student's parents signed up with, by account id. For the
 * student's teachers; no client may read another person's account.
 */
export async function getParentNames(studentId: string): Promise<Record<string, { firstName: string; lastName: string }>> {
  const get = httpsCallable<{ studentId: string }, { names: Record<string, { firstName: string; lastName: string }> }>(
    functions,
    'getParentNames'
  );
  return (await get({ studentId })).data.names;
}
