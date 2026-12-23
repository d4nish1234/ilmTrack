import { firestore, functions } from '../config/firebase';
import {
  collection,
  doc,
  addDoc,
  getDoc,
  getDocs,
  updateDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  arrayUnion,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { Student, CreateStudentData, UpdateStudentData, Parent, User } from '../types';
import { incrementStudentCount, decrementStudentCount, getClass } from './class.service';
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
export async function createStudent(
  classId: string,
  teacherId: string,
  data: CreateStudentData
): Promise<string> {
  // Prepare parents with initial invite status
  const parents: Parent[] = data.parents.map((parent) => ({
    ...parent,
    email: parent.email.toLowerCase(),
    inviteStatus: 'pending' as const,
  }));

  // Get invited teacher IDs for this class
  const invitedTeacherIds = await getInvitedTeacherIds(classId);

  const docRef = await addDoc(studentsRef, {
    ...data,
    classId,
    teacherId,
    parents,
    parentUserIds: [],
    invitedTeacherIds,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Increment student count in class (non-blocking — don't fail the whole operation)
  try {
    await incrementStudentCount(classId);
  } catch (err) {
    console.error('Failed to increment student count:', err);
  }

  // Create invite documents for each parent (triggers sendParentInviteEmail Cloud Function)
  const invitesRef = collection(firestore, 'invites');
  for (const parent of parents) {
    try {
      await addDoc(invitesRef, {
        email: parent.email,
        studentId: docRef.id,
        teacherId,
        status: 'pending',
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error(`Failed to create invite for ${parent.email}:`, err);
    }
  }

  return docRef.id;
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

export function subscribeToStudent(
  studentId: string,
  onUpdate: (student: Student | null) => void,
  onError: (error: Error) => void
): () => void {
  const docRef = doc(firestore, 'students', studentId);

  return onSnapshot(
    docRef,
    (docSnap) => {
      if (docSnap.exists()) {
        onUpdate({ id: docSnap.id, ...docSnap.data() } as Student);
      } else {
        onUpdate(null);
      }
    },
    (error) => {
      onError(error);
    }
  );
}

/**
 * After parents change on a student, backfill parentUserIds onto all existing
 * homework and attendance docs so removed parents lose access and newly-added
 * parents gain access to historical records.
 */
export async function backfillParentUserIds(
  studentId: string,
  addedParentUserIds: string[],
  removedParentUserIds: string[]
): Promise<void> {
  if (addedParentUserIds.length === 0 && removedParentUserIds.length === 0) return;

  // Cloud Function handles the backfill using Admin SDK
  // (no teacherId filter — catches records from all teachers)
  const backfill = httpsCallable<
    { studentId: string; addedParentUserIds: string[]; removedParentUserIds: string[] },
    { updated: number }
  >(functions, 'backfillParentUserIdsOnStudent');

  await backfill({ studentId, addedParentUserIds, removedParentUserIds });
}

export async function updateStudentSurahAyahMode(
  studentId: string,
  enabled: boolean
): Promise<void> {
  const docRef = doc(firestore, 'students', studentId);
  await updateDoc(docRef, {
    surahAyahMode: enabled,
    updatedAt: serverTimestamp(),
  });
}

export async function updateStudent(
  studentId: string,
  data: UpdateStudentData
): Promise<void> {
  const docRef = doc(firestore, 'students', studentId);

  const updateData: Record<string, unknown> = {
    ...data,
    updatedAt: serverTimestamp(),
  };

  // If parents are being updated, recalculate parentUserIds
  if (data.parents) {
    updateData.parentUserIds = getParentUserIds(data.parents);
  }

  await updateDoc(docRef, updateData);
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
    { studentId: string; classId: string },
    { deletedHomework: number; deletedAttendance: number; studentDeleted: boolean }
  >(functions, 'deleteStudentData');

  await deleteStudentData({ studentId, classId });

  // Decrement student count
  await decrementStudentCount(classId);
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

export async function getStudentsByParentEmail(
  email: string
): Promise<Student[]> {
  const q = query(
    studentsRef,
    where('parents', 'array-contains', { email: email.toLowerCase() })
  );
  const snapshot = await getDocs(q);

  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Student[];
}

// Look up invited parent info by email (for signup pre-fill)
export async function getInvitedParentInfo(
  email: string
): Promise<{ firstName: string; lastName: string } | null> {
  const normalizedEmail = email.toLowerCase().trim();
  const invitesRef = collection(firestore, 'invites');
  const q = query(invitesRef, where('email', '==', normalizedEmail));
  const snapshot = await getDocs(q);

  if (snapshot.empty) return null;

  // Get the first invite's student to find the parent name
  const invite = snapshot.docs[0].data();
  const studentDoc = await getDoc(doc(firestore, 'students', invite.studentId));

  if (!studentDoc.exists()) return null;

  const student = studentDoc.data() as Student;
  const parent = student.parents?.find(
    (p) => p.email.toLowerCase() === normalizedEmail
  );

  if (!parent) return null;

  return {
    firstName: parent.firstName,
    lastName: parent.lastName,
  };
}

// Get user info by ID (for looking up signed-up parent names)
export async function getUserById(userId: string): Promise<User | null> {
  const userDoc = await getDoc(doc(firestore, 'users', userId));
  if (!userDoc.exists()) return null;
  return { uid: userDoc.id, ...userDoc.data() } as User;
}

// Link an existing student to a new class by copying the student record
export async function linkExistingStudentToClass(
  studentId: string,
  newClassId: string
): Promise<string> {
  // Get the existing student
  const existingStudent = await getStudent(studentId);
  if (!existingStudent) {
    throw new Error('Student not found');
  }

  // Check if already in this class
  if (existingStudent.classId === newClassId) {
    throw new Error('Student is already in this class');
  }

  // Get parentUserIds from existing parents and invitedTeacherIds from new class
  const parentUserIds = getParentUserIds(existingStudent.parents || []);
  const invitedTeacherIds = await getInvitedTeacherIds(newClassId);

  // Create a new student record for this class with the same info
  const docRef = await addDoc(studentsRef, {
    firstName: existingStudent.firstName,
    lastName: existingStudent.lastName,
    classId: newClassId,
    teacherId: existingStudent.teacherId,
    parents: existingStudent.parents,
    parentUserIds,
    invitedTeacherIds,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const newStudentId = docRef.id;

  // Increment student count in the new class (non-blocking)
  try {
    await incrementStudentCount(newClassId);
  } catch (err) {
    console.error('Failed to increment student count:', err);
  }

  // Handle parents: link already-signed-up parents directly, create invites for others
  const invitesRef = collection(firestore, 'invites');

  for (const parent of existingStudent.parents || []) {
    try {
      if (parent.userId && parent.inviteStatus === 'accepted') {
        // Parent already signed up - directly add new studentId to their profile
        const userRef = doc(firestore, 'users', parent.userId);
        await updateDoc(userRef, {
          studentIds: arrayUnion(newStudentId),
        });
      } else {
        // Parent hasn't signed up yet - create an invite for the new student record
        await addDoc(invitesRef, {
          email: parent.email,
          studentId: newStudentId,
          teacherId: existingStudent.teacherId,
          status: 'pending',
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.error(`Failed to process parent ${parent.email}:`, err);
    }
  }

  return newStudentId;
}
