import { firestore } from '../config/firebase';
import { getPage, type PaginatedResult } from './paging';
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  deleteField,
  query,
  where,
  onSnapshot,
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { Homework, CreateHomeworkData, UpdateHomeworkData } from '../types';

const homeworkRef = collection(firestore, 'homework');

export async function createHomework(
  studentId: string,
  classId: string,
  teacherId: string,
  data: CreateHomeworkData,
  parentUserIds: string[] = []
): Promise<string> {
  const docRef = await addDoc(homeworkRef, {
    studentId,
    classId,
    teacherId,
    parentUserIds,
    title: data.title,
    description: data.description || null,
    dueDate: data.dueDate
      ? Timestamp.fromDate(data.dueDate)
      : null,
    notes: data.notes || null,
    status: 'assigned',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return docRef.id;
}

/**
 * Live count of homework waiting to be evaluated, per student, for one class:
 * the same homework the Evaluate sheet lists (status 'assigned'), so the count
 * on the Classes screen always matches what Evaluate then shows. Equality
 * filters only, so no composite index is needed.
 */
export function subscribeToPendingHomeworkCounts(
  classId: string,
  onUpdate: (counts: Record<string, number>) => void,
  onError: (error: Error) => void
): () => void {
  const q = query(
    homeworkRef,
    where('classId', '==', classId),
    where('status', '==', 'assigned')
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const counts: Record<string, number> = {};
      snapshot.docs.forEach((d) => {
        const studentId = d.data().studentId as string;
        counts[studentId] = (counts[studentId] ?? 0) + 1;
      });
      onUpdate(counts);
    },
    onError
  );
}

export async function updateHomework(
  homeworkId: string,
  data: UpdateHomeworkData
): Promise<void> {
  const updateData: Record<string, unknown> = {
    ...data,
    updatedAt: serverTimestamp(),
  };

  if (data.dueDate) {
    updateData.dueDate = Timestamp.fromDate(data.dueDate);
  }

  if ('notes' in data && data.notes === '') {
    updateData.notes = deleteField();
  }

  if ('evaluationNotes' in data && data.evaluationNotes === '') {
    updateData.evaluationNotes = deleteField();
  }

  if (data.status === 'completed') {
    updateData.completedAt = serverTimestamp();
  }

  const docRef = doc(firestore, 'homework', homeworkId);
  await updateDoc(docRef, updateData);
}

export async function deleteHomework(homeworkId: string): Promise<void> {
  const docRef = doc(firestore, 'homework', homeworkId);
  await deleteDoc(docRef);
}

// Everything below that asks about one student also names the class: a student
// can be in two, and a teacher sees only what belongs to the class they are in.

export async function getHomeworkAssignedToday(
  studentId: string,
  classId: string,
  teacherId: string,
  date: Date
): Promise<Homework[]> {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  const q = query(
    homeworkRef,
    where('studentId', '==', studentId),
    where('teacherId', '==', teacherId),
    where('createdAt', '>=', Timestamp.fromDate(startOfDay)),
    where('createdAt', '<=', Timestamp.fromDate(endOfDay))
  );
  const snapshot = await getDocs(q);

  // Filtered here, not in the query: with the date range it would need
  // another composite index, for a handful of documents.
  return snapshot.docs
    .map((doc) => ({ id: doc.id, ...doc.data() } as Homework))
    .filter((h) => h.classId === classId);
}

// All of the class's pending homework for a student, whoever set it.
export async function getRecentPendingHomeworkAsTeacher(
  studentId: string,
  classId: string,
  limitCount: number = 5
): Promise<Homework[]> {
  const q = query(
    homeworkRef,
    where('studentId', '==', studentId),
    where('classId', '==', classId),
    where('status', '==', 'assigned')
  );
  const snapshot = await getDocs(q);

  return snapshot.docs
    .map((doc) => ({ id: doc.id, ...doc.data() } as Homework))
    .sort((a, b) => {
      const aTime = a.createdAt?.toMillis?.() ?? 0;
      const bTime = b.createdAt?.toMillis?.() ?? 0;
      return bTime - aTime;
    })
    .slice(0, limitCount);
}

// For the class's teachers and its school's admins: the newest of the class's
// homework for a student, whoever set it, kept up to date. The rules allow it by class.
export function subscribeToRecentHomeworkAsTeacher(
  studentId: string,
  classId: string,
  count: number,
  onUpdate: (homework: Homework[]) => void,
  onError: (error: Error) => void
): () => void {
  const q = query(
    homeworkRef,
    where('studentId', '==', studentId),
    where('classId', '==', classId),
    orderBy('createdAt', 'desc'),
    limit(count)
  );

  return onSnapshot(
    q,
    (snapshot) => onUpdate(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Homework))),
    onError
  );
}

export function getHomeworkPaginatedAsTeacher(
  studentId: string,
  classId: string,
  pageSize: number = 10,
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<PaginatedResult<Homework>> {
  return getPage(
    query(
      homeworkRef,
      where('studentId', '==', studentId),
      where('classId', '==', classId),
      orderBy('createdAt', 'desc')
    ),
    pageSize,
    lastDoc
  );
}

/** A parent's records, newest first: every child's, or only `studentIds` (one child's records). */
export function getHomeworkPaginatedForParent(
  parentUserId: string,
  pageSize: number = 10,
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null,
  studentIds?: string[] | null
): Promise<PaginatedResult<Homework>> {
  return getPage(
    query(
      homeworkRef,
      where('parentUserIds', 'array-contains', parentUserId),
      ...(studentIds ? [where('studentId', 'in', studentIds)] : []),
      orderBy('createdAt', 'desc')
    ),
    pageSize,
    lastDoc
  );
}

/** The class's homework from `start` to `end`, whoever set it. For reports. */
export async function getClassHomeworkBetween(classId: string, start: Date, end: Date): Promise<Homework[]> {
  const snapshot = await getDocs(
    query(
      homeworkRef,
      where('classId', '==', classId),
      where('createdAt', '>=', Timestamp.fromDate(start)),
      where('createdAt', '<=', Timestamp.fromDate(end))
    )
  );
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Homework));
}
