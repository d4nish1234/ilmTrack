import { firestore } from '../config/firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  type QuerySnapshot,
} from 'firebase/firestore';
import { Student } from '../types';

/**
 * Class membership, read from `enrollments` rather than `students.classId`.
 *
 * A student has one document; an enrolment says which class they are in, so a
 * student in two classes is one person rather than two records with separate
 * histories. See ../../todo.md step 4.
 *
 * Reads only. Enrolments are written by the Admin SDK — the migration script,
 * the backfill trigger, and the delete/transfer Cloud Functions — and
 * firestore.rules refuses client writes outright, so the collection that
 * decides who is in a class is out of reach of the people it governs.
 */

const enrollmentsRef = collection(firestore, 'enrollments');
const studentsRef = collection(firestore, 'students');

const byLastName = (a: Student, b: Student) =>
  (a.lastName || '').localeCompare(b.lastName || '');

/** The student ids enrolled in a class. */
export async function getEnrolledStudentIds(classId: string): Promise<string[]> {
  const snapshot = await getDocs(
    query(enrollmentsRef, where('classId', '==', classId), where('active', '==', true))
  );
  return [...new Set(snapshot.docs.map((d) => d.data().studentId as string).filter(Boolean))];
}

/**
 * Fetch students by id, one read each.
 *
 * Not `where(documentId(), 'in', ids)`, which costs the same: the security
 * rules' limits (10 document reads, 1,000 expressions) apply per request, so
 * one query for 30 students was refused outright, even for the class owner,
 * and one for students filed under many other classes sooner than that. Read
 * singly, each student has the whole allowance.
 */
export async function getStudentsByIds(ids: string[]): Promise<Student[]> {
  const students = await Promise.all(
    ids.map(async (id) => {
      try {
        const snap = await getDoc(doc(studentsRef, id));
        return snap.exists() ? ({ id: snap.id, ...snap.data() } as Student) : null;
      } catch (error) {
        // A student deleted a moment ago reads as permission-denied, not
        // missing (see todo.md, "Lessons"). Leave them out rather than fail
        // the whole roster; anything else is a real failure.
        if ((error as { code?: string })?.code !== 'permission-denied') throw error;
        console.error(`Could not read student ${id}:`, error);
        return null;
      }
    })
  );
  return students.filter((s): s is Student => s !== null).sort(byLastName);
}

/** Everyone currently enrolled in a class. */
export async function getStudentsInClass(classId: string): Promise<Student[]> {
  return getStudentsByIds(await getEnrolledStudentIds(classId));
}

/**
 * Live roster for a class: who is enrolled, and each student's own fields.
 *
 * One listener on the class's enrolments and one per student (not a query
 * over students; see getStudentsByIds). Nothing is reported until every
 * student has been read once, so a class never shows half its list.
 */
export function subscribeToEnrolledStudents(
  classId: string,
  onUpdate: (students: Student[]) => void,
  onError: (error: Error) => void
): () => void {
  // null: read, but gone or no longer ours to see.
  const students = new Map<string, Student | null>();
  const listeners = new Map<string, () => void>();
  let stopped = false;

  const report = () => {
    if (stopped || students.size < listeners.size) return;
    onUpdate([...students.values()].filter((s): s is Student => s !== null).sort(byLastName));
  };

  const follow = (id: string) => {
    const unsubscribe = onSnapshot(
      doc(studentsRef, id),
      (snap) => {
        students.set(id, snap.exists() ? ({ id: snap.id, ...snap.data() } as Student) : null);
        report();
      },
      (error) => {
        // As in getStudentsByIds: a student deleted a moment ago. The
        // listener is dead now, so a later enrolment change starts a new one.
        if ((error as { code?: string }).code !== 'permission-denied') return onError(error);
        console.error(`Could not read student ${id}:`, error);
        students.set(id, null);
        report();
      }
    );
    listeners.set(id, unsubscribe);
  };

  const stopRoster = onSnapshot(
    query(enrollmentsRef, where('classId', '==', classId), where('active', '==', true)),
    (snapshot: QuerySnapshot) => {
      const ids = new Set(snapshot.docs.map((d) => d.data().studentId as string).filter(Boolean));
      for (const [id, unsubscribe] of [...listeners]) {
        if (ids.has(id) && students.get(id) !== null) continue;
        unsubscribe();
        listeners.delete(id);
        students.delete(id);
      }
      for (const id of ids) if (!listeners.has(id)) follow(id);
      report();
    },
    onError
  );

  return () => {
    stopped = true;
    stopRoster();
    listeners.forEach((unsubscribe) => unsubscribe());
  };
}
