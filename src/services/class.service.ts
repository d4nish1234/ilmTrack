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
  orderBy,
  onSnapshot,
  serverTimestamp,
  arrayUnion,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';

import { Class, CreateClassData, UpdateClassData } from '../types';

const classesRef = collection(firestore, 'classes');

export async function createClass(
  teacherId: string,
  data: CreateClassData
): Promise<string> {
  const docRef = await addDoc(classesRef, {
    ...data,
    teacherId,
    admins: [],
    studentCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Add class ID to teacher's classIds array
  const userRef = doc(firestore, 'users', teacherId);
  await updateDoc(userRef, {
    classIds: arrayUnion(docRef.id),
  });

  return docRef.id;
}

export async function getClasses(teacherId: string): Promise<Class[]> {
  const q = query(
    classesRef,
    where('teacherId', '==', teacherId),
    orderBy('createdAt', 'desc')
  );
  const snapshot = await getDocs(q);

  return snapshot.docs.map((doc) => ({
    id: doc.id,
    ...doc.data(),
  })) as Class[];
}

export function subscribeToClasses(
  teacherId: string,
  onUpdate: (classes: Class[]) => void,
  onError: (error: Error) => void
): () => void {
  const q = query(
    classesRef,
    where('teacherId', '==', teacherId),
    orderBy('createdAt', 'desc')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const classes = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      })) as Class[];
      onUpdate(classes);
    },
    (error) => {
      onError(error);
    }
  );
}

export async function getClass(classId: string): Promise<Class | null> {
  const docRef = doc(firestore, 'classes', classId);
  const docSnap = await getDoc(docRef);
  if (!docSnap.exists()) return null;
  return { id: docSnap.id, ...docSnap.data() } as Class;
}

export async function updateClass(
  classId: string,
  data: UpdateClassData
): Promise<void> {
  const docRef = doc(firestore, 'classes', classId);
  await updateDoc(docRef, {
    ...data,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteClass(
  classId: string
): Promise<void> {
  // Cloud Function handles deleting all students, homework, attendance,
  // parent links, and the class doc using Admin SDK (bypasses security rules)
  const deleteClassData = httpsCallable<
    { classId: string },
    { deletedStudents: number; deletedHomework: number; deletedAttendance: number }
  >(functions, 'deleteClassData');

  await deleteClassData({ classId });
}

/**
 * Give another teacher access. Their account is found by the function (no
 * client can look people up by email): 'accepted' if they have one, or
 * 'pending' until they sign up. Its error messages are written to be shown.
 */
export async function addAdmin(classId: string, email: string): Promise<'accepted' | 'pending'> {
  const add = httpsCallable<{ classId: string; email: string }, { status: 'accepted' | 'pending' }>(functions, 'addCoTeacher');
  return (await add({ classId, email })).data.status;
}

export async function removeAdmin(classId: string, email: string): Promise<void> {
  await httpsCallable<{ classId: string; email: string }, { removed: boolean }>(functions, 'removeCoTeacher')({ classId, email });
}

export interface ClassTeacher {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
}

/** The class's owner and signed-up co-teachers, by name. For its teachers and its school's admins. */
export async function getClassTeachers(classId: string): Promise<ClassTeacher[]> {
  return (await httpsCallable<{ classId: string }, { teachers: ClassTeacher[] }>(functions, 'getClassTeachers')({ classId })).data.teachers;
}

/** Make someone else at the school the owner of its class. Only the school's admins may. */
export async function transferClass(classId: string, toUserId: string): Promise<void> {
  await httpsCallable<{ classId: string; toUserId: string }, { status: 'transferred' }>(functions, 'transferClass')({
    classId,
    toUserId,
  });
}

/**
 * The classes this teacher co-teaches, live. Read from each class's own list
 * of teachers, not `users.adminClassIds`, which is only a hint: one class in
 * it they have since left would fail the whole query.
 */
export function subscribeToCoTaughtClasses(
  uid: string,
  onUpdate: (classes: Class[]) => void,
  onError: (error: Error) => void
): () => void {
  return onSnapshot(
    query(classesRef, where('adminUserIds', 'array-contains', uid)),
    (snapshot) =>
      onUpdate(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }) as Class).filter((c) => c.teacherId !== uid)),
    onError
  );
}

/**
 * Everything a closing teacher account leaves in the database; the sign-in
 * itself is deleted by AuthContext. A school's classes go to its admin.
 * `nextAdmins` ({orgId: uid}) names the next admin of each school they are the
 * only admin of.
 */
export async function closeTeacherAccount(nextAdmins: Record<string, string>): Promise<void> {
  // Large classes take a while; the default gives up after 70 seconds.
  await httpsCallable(functions, 'closeTeacherAccount', { timeout: 300_000 })({ nextAdmins });
}
