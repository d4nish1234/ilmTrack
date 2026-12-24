/**
 * Before parents are taken off a student: their accounts lose the student and
 * their invites are withdrawn, so signing in doesn't link them again. The
 * function does it, because no client may write someone else's account or
 * read invites. (Deleting a student does the same: unlinkParents in
 * functions/src/studentClasses.ts.)
 *
 * Throws if it couldn't be done, so the caller doesn't save a parent as
 * removed while they still have access.
 */
import { httpsCallable } from 'firebase/functions';
import { functions } from '../config/firebase';
import { Parent } from '../types';

export async function unlinkParentsFromStudent(studentId: string, parents: Pick<Parent, 'email'>[]): Promise<void> {
  if (parents.length === 0) return;
  await httpsCallable<{ studentId: string; emails: string[] }, { unlinked: number }>(
    functions,
    'unlinkStudentParents'
  )({ studentId, emails: parents.map((p) => p.email) });
}
