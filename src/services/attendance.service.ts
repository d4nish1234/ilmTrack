import { firestore } from '../config/firebase';
import {
  collection,
  doc,
  addDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { Attendance, AttendanceStatus, CreateAttendanceData, UpdateAttendanceData } from '../types';

const attendanceRef = collection(firestore, 'attendance');

export async function createAttendance(
  studentId: string,
  classId: string,
  teacherId: string,
  data: CreateAttendanceData,
  parentUserIds: string[] = [],
  invitedTeacherIds: string[] = []
): Promise<string> {
  const docRef = await addDoc(attendanceRef, {
    studentId,
    classId,
    teacherId,
    parentUserIds,
    invitedTeacherIds,
    date: Timestamp.fromDate(data.date),
    status: data.status,
    notes: data.notes || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return docRef.id;
}

export async function updateAttendance(
  attendanceId: string,
  data: UpdateAttendanceData
): Promise<void> {
  const docRef = doc(firestore, 'attendance', attendanceId);
  const updateData: Record<string, unknown> = { updatedAt: serverTimestamp() };
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      updateData[key] = value;
    }
  }
  await updateDoc(docRef, updateData);
}

export async function deleteAttendance(attendanceId: string): Promise<void> {
  const docRef = doc(firestore, 'attendance', attendanceId);
  await deleteDoc(docRef);
}

/**
 * One student's attendance in this class on one day. Reads the class's day and
 * picks them out: that needs only the (classId, date) index, and a day is one
 * record per student. The class is always named, because a student can be in
 * two and each marks its own.
 */
async function attendanceOn(studentId: string, classId: string, date: Date) {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);

  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  const q = query(
    attendanceRef,
    where('classId', '==', classId),
    where('date', '>=', Timestamp.fromDate(startOfDay)),
    where('date', '<=', Timestamp.fromDate(endOfDay))
  );
  const snapshot = await getDocs(q);
  return snapshot.docs.filter((d) => d.data().studentId === studentId);
}

export async function getStudentAttendanceForDate(
  studentId: string,
  classId: string,
  date: Date
): Promise<Attendance | null> {
  const [d] = await attendanceOn(studentId, classId, date);
  return d ? ({ id: d.id, ...d.data() } as Attendance) : null;
}

/**
 * Set a student's attendance for one day to exactly `status`: updates the
 * day's record if there is one, otherwise creates it. Sets an absolute value,
 * so tapping Present twice, or retrying after a failure, is harmless.
 */
export async function setAttendanceForDate(
  studentId: string,
  classId: string,
  teacherId: string,
  date: Date,
  status: AttendanceStatus,
  parentUserIds: string[] = [],
  invitedTeacherIds: string[] = []
): Promise<void> {
  const existing = await getStudentAttendanceForDate(studentId, classId, date);

  if (existing) {
    if (existing.status !== status) {
      await updateAttendance(existing.id, { status });
    }
    return;
  }

  await createAttendance(studentId, classId, teacherId, {
    date,
    status,
  }, parentUserIds, invitedTeacherIds);
}

/**
 * Remove a student's attendance in this class for one day, so they show as not marked.
 * Deletes every record for that day, not just the first: if two ever exist,
 * deleting one would leave the other showing and Clear would seem to fail.
 */
export async function clearAttendanceForDate(
  studentId: string,
  classId: string,
  date: Date
): Promise<void> {
  const docs = await attendanceOn(studentId, classId, date);
  await Promise.all(docs.map((d) => deleteDoc(d.ref)));
}

// For the class's teachers and its school's admins: all of the class's
// attendance for a student, whoever marked it. The rules allow it by class.
export function subscribeToAttendanceAsTeacher(
  studentId: string,
  classId: string,
  onUpdate: (attendance: Attendance[]) => void,
  onError: (error: Error) => void
): () => void {
  const q = query(
    attendanceRef,
    where('studentId', '==', studentId),
    where('classId', '==', classId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const attendance = snapshot.docs
        .map((d) => ({ id: d.id, ...d.data() } as Attendance))
        .sort((a, b) => {
          const aTime = a.date?.toMillis?.() ?? 0;
          const bTime = b.date?.toMillis?.() ?? 0;
          return bTime - aTime;
        });
      onUpdate(attendance);
    },
    (error) => {
      onError(error);
    }
  );
}

export interface PaginatedResult<T> {
  data: T[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function getAttendancePaginatedAsTeacher(
  studentId: string,
  classId: string,
  pageSize: number = 10,
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<PaginatedResult<Attendance>> {
  const q = query(
    attendanceRef,
    where('studentId', '==', studentId),
    where('classId', '==', classId)
  );
  const snapshot = await getDocs(q);

  const allDocs = snapshot.docs
    .map((d) => ({ doc: d, data: { id: d.id, ...d.data() } as Attendance }))
    .sort((a, b) => {
      const aTime = a.data.date?.toMillis?.() ?? 0;
      const bTime = b.data.date?.toMillis?.() ?? 0;
      return bTime - aTime;
    });

  let startIndex = 0;
  if (lastDoc) {
    const cursorIndex = allDocs.findIndex((d) => d.doc.id === lastDoc.id);
    if (cursorIndex >= 0) {
      startIndex = cursorIndex + 1;
    }
  }

  const page = allDocs.slice(startIndex, startIndex + pageSize);
  const hasMore = startIndex + pageSize < allDocs.length;

  return {
    data: page.map((d) => d.data),
    lastDoc: page.length > 0 ? page[page.length - 1].doc : null,
    hasMore,
  };
}

export async function getAttendancePaginatedForParent(
  parentUserId: string,
  pageSize: number = 10,
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null
): Promise<PaginatedResult<Attendance>> {
  const q = query(
    attendanceRef,
    where('parentUserIds', 'array-contains', parentUserId)
  );
  const snapshot = await getDocs(q);

  const allDocs = snapshot.docs
    .map((d) => ({ doc: d, data: { id: d.id, ...d.data() } as Attendance }))
    .sort((a, b) => {
      const aTime = a.data.date?.toMillis?.() ?? 0;
      const bTime = b.data.date?.toMillis?.() ?? 0;
      return bTime - aTime;
    });

  let startIndex = 0;
  if (lastDoc) {
    const cursorIndex = allDocs.findIndex((d) => d.doc.id === lastDoc.id);
    if (cursorIndex >= 0) {
      startIndex = cursorIndex + 1;
    }
  }

  const page = allDocs.slice(startIndex, startIndex + pageSize);
  const hasMore = startIndex + pageSize < allDocs.length;

  return {
    data: page.map((d) => d.data),
    lastDoc: page.length > 0 ? page[page.length - 1].doc : null,
    hasMore,
  };
}
