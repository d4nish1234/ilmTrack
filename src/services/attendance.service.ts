import { firestore } from '../config/firebase';
import { getPage, type PaginatedResult } from './paging';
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
  orderBy,
  limit,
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
  parentUserIds: string[] = []
): Promise<string> {
  const docRef = await addDoc(attendanceRef, {
    studentId,
    classId,
    teacherId,
    parentUserIds,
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
  parentUserIds: string[] = []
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
  }, parentUserIds);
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

// For the class's teachers and its school's admins: the newest of the class's
// attendance for a student, whoever marked it, kept up to date. The rules allow it by class.
export function subscribeToRecentAttendanceAsTeacher(
  studentId: string,
  classId: string,
  count: number,
  onUpdate: (attendance: Attendance[]) => void,
  onError: (error: Error) => void
): () => void {
  const q = query(
    attendanceRef,
    where('studentId', '==', studentId),
    where('classId', '==', classId),
    orderBy('date', 'desc'),
    limit(count)
  );

  return onSnapshot(
    q,
    (snapshot) => onUpdate(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Attendance))),
    onError
  );
}

const recordsIn = async (q: ReturnType<typeof query>) =>
  (await getDocs(q)).docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as Attendance);

/** A student's attendance in this class from `start` to `end`, newest first. */
export function getAttendanceBetweenAsTeacher(
  studentId: string,
  classId: string,
  start: Date,
  end: Date
): Promise<Attendance[]> {
  return recordsIn(
    query(
      attendanceRef,
      where('studentId', '==', studentId),
      where('classId', '==', classId),
      where('date', '>=', Timestamp.fromDate(start)),
      where('date', '<=', Timestamp.fromDate(end)),
      orderBy('date', 'desc')
    )
  );
}

/** A parent's records from `start` to `end`, newest first: every child's, or only `studentIds`. */
export function getAttendanceBetweenForParent(
  parentUserId: string,
  start: Date,
  end: Date,
  studentIds?: string[] | null
): Promise<Attendance[]> {
  return recordsIn(
    query(
      attendanceRef,
      where('parentUserIds', 'array-contains', parentUserId),
      ...(studentIds ? [where('studentId', 'in', studentIds)] : []),
      where('date', '>=', Timestamp.fromDate(start)),
      where('date', '<=', Timestamp.fromDate(end)),
      orderBy('date', 'desc')
    )
  );
}

/** A parent's records, newest first: every child's, or only `studentIds` (one child's records). */
export function getAttendancePaginatedForParent(
  parentUserId: string,
  pageSize: number = 10,
  lastDoc?: QueryDocumentSnapshot<DocumentData> | null,
  studentIds?: string[] | null
): Promise<PaginatedResult<Attendance>> {
  return getPage(
    query(
      attendanceRef,
      where('parentUserIds', 'array-contains', parentUserId),
      ...(studentIds ? [where('studentId', 'in', studentIds)] : []),
      orderBy('date', 'desc')
    ),
    pageSize,
    lastDoc
  );
}

/** The class's attendance from `start` to `end`, whoever marked it. For reports. */
export async function getClassAttendanceBetween(classId: string, start: Date, end: Date): Promise<Attendance[]> {
  const snapshot = await getDocs(
    query(
      attendanceRef,
      where('classId', '==', classId),
      where('date', '>=', Timestamp.fromDate(start)),
      where('date', '<=', Timestamp.fromDate(end))
    )
  );
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Attendance));
}
