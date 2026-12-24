import { onDocumentCreated, onDocumentUpdated, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { initializeApp } from 'firebase-admin/app';
import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import { parentInviteEmail, resendApiKey, sendEmail } from './email';
import { recordPushResult } from './systemStatus';
import {
  deleteInChunks,
  inGroups,
  otherClassesOf,
  restoreParents,
  syncStudentClasses,
  syncStudentsInClass,
  unlinkParents,
} from './studentClasses';

initializeApp();
const db = getFirestore();
const expo = new Expo();

interface Parent {
  email: string;
  userId?: string;
  inviteStatus: string;
}

interface Student {
  firstName: string;
  lastName: string;
  parents: Parent[];
}

interface User {
  expoPushToken?: string;
  firstName: string;
  lastName: string;
}

interface HomeworkData {
  studentId: string;
  title: string;
}

// Trigger when homework is created (v2)
/**
 * Keeps classes/{id}.adminUserIds in step with teacherId + accepted admins.
 *
 * firestore.rules reads this field to decide whether a co-teacher may update a
 * class. It is denormalized onto the class document on purpose: the rule must
 * read something the caller cannot write, and the previous approach (reading
 * adminClassIds off the caller's own user document) was a privilege escalation.
 *
 * Deriving it here rather than in the app means no client needs to know the
 * field exists — already-installed app versions keep writing only `admins` and
 * continue to work.
 */
/** Firestore allows 500 writes per batch; leave headroom. */
const BATCH_LIMIT = 450;

/**
 * Apply one update to many documents, in batches.
 *
 * These backfills span students + homework + attendance for a whole class and
 * exceed 500 writes on a busy class. A single batch is all-or-nothing, so it
 * threw and the log-only catch swallowed it — leaving a removed teacher with
 * full access, or a new one with none. Chunking trades atomicity for
 * completeness, which is the right way round here: every write is an
 * arrayUnion/arrayRemove, so a partial run is fixed by running it again.
 */
async function updateInChunks(
  refs: FirebaseFirestore.DocumentReference[],
  data: FirebaseFirestore.UpdateData<FirebaseFirestore.DocumentData>
): Promise<void> {
  for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH_LIMIT)) batch.update(ref, data);
    await batch.commit();
  }
}

/** Every student/homework/attendance document belonging to a class. */
async function classRecordRefs(classId: string): Promise<FirebaseFirestore.DocumentReference[]> {
  const snaps = await Promise.all(
    ['students', 'homework', 'attendance'].map((name) =>
      db.collection(name).where('classId', '==', classId).get()
    )
  );
  return snaps.flatMap((snap) => snap.docs.map((d) => d.ref));
}

/**
 * Give every new student an enrolment.
 *
 * A bridge for the student-identity migration: until every installed build
 * writes `enrollments` itself, a student created in the app arrives with
 * `classId` and nothing else, and would be invisible to anything reading the
 * new shape. The alternative was remembering to re-run the migration script,
 * which fails silently when forgotten.
 *
 * The document id is derived from student and class, exactly as
 * scripts/migrate-enrollments.ts derives it, so the two cannot produce
 * competing rows for the same pair.
 *
 * Delete this with the rest of the old path in phase 4.
 */
export const backfillEnrollmentOnStudentCreate = onDocumentCreated(
  { document: 'students/{studentId}', region: 'us-central1' },
  async (event) => {
    const student = event.data?.data();
    const studentId = event.params.studentId;
    const classId = student?.classId as string | undefined;

    // A student with no class has nothing to be enrolled in. The migration
    // script skips these too rather than writing a broken row.
    if (!classId) return;

    const ref = db.collection('enrollments').doc(`${studentId}_${classId}`);
    if ((await ref.get()).exists) return;

    await ref.set({
      studentId,
      classId,
      active: true,
      joinedAt: student?.createdAt ?? FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(),
      // Marks the row as written by the bridge rather than by the app, so it
      // is clear what is still arriving through the old path.
      bridgedAt: FieldValue.serverTimestamp(),
    });

    console.log(`enrolled ${studentId} in ${classId}`);
  }
);

export const syncClassAdminUserIds = onDocumentWritten(
  { document: 'classes/{classId}', region: 'us-central1' },
  async (event) => {
    const after = event.data?.after;
    if (!after?.exists) return; // deleted

    const data = after.data()!;
    const expected = [
      data.teacherId,
      ...(data.admins || [])
        .filter((a: { userId?: string; inviteStatus?: string }) =>
          a.userId && a.inviteStatus === 'accepted')
        .map((a: { userId: string }) => a.userId),
    ].filter(Boolean);

    const unique = [...new Set(expected)].sort();
    const current = [...((data.adminUserIds as string[]) || [])].sort();

    // Only write when it actually differs, or this trigger re-triggers itself.
    if (unique.length === current.length && unique.every((id, i) => id === current[i])) return;

    await after.ref.update({ adminUserIds: unique });
    console.log(`syncClassAdminUserIds: ${event.params.classId} -> [${unique.join(', ')}]`);
  }
);

export const notifyParentsOnHomework = onDocumentCreated(
  { document: 'homework/{homeworkId}', region: 'us-central1' },
  async (event) => {
    const snap = event.data;
    if (!snap) {
      console.log('No data in event');
      return;
    }

    const homework = snap.data() as HomeworkData;
    const studentId = homework.studentId;
    const homeworkTitle = homework.title;
    const homeworkId = event.params.homeworkId;

    try {
      // Get student document
      const studentDoc = await db.collection('students').doc(studentId).get();
      if (!studentDoc.exists) {
        console.log('Student not found:', studentId);
        return;
      }

      const student = studentDoc.data() as Student;
      const studentName = `${student.firstName} ${student.lastName}`;

      // Get parent user IDs from the student's parents array
      const parentUserIds = student.parents
        .filter((p) => p.inviteStatus === 'accepted' && p.userId)
        .map((p) => p.userId as string);

      if (parentUserIds.length === 0) {
        console.log('No accepted parents found for student:', studentId);
        return;
      }

      // Get push tokens for all parents
      const pushTokens: string[] = [];
      for (const userId of parentUserIds) {
        const userDoc = await db.collection('users').doc(userId).get();
        if (userDoc.exists) {
          const user = userDoc.data() as User;
          if (user.expoPushToken && Expo.isExpoPushToken(user.expoPushToken)) {
            pushTokens.push(user.expoPushToken);
          }
        }
      }

      if (pushTokens.length === 0) {
        console.log('No valid push tokens found for parents');
        return;
      }

      // Create notification messages
      const messages: ExpoPushMessage[] = pushTokens.map((token) => ({
        to: token,
        sound: 'default' as const,
        title: 'New Homework Assigned',
        body: `${studentName} has new homework: ${homeworkTitle}`,
        data: {
          type: 'homework',
          homeworkId,
          studentId,
        },
        channelId: 'homework',
      }));

      // Send notifications in chunks
      const chunks = expo.chunkPushNotifications(messages);
      let tickets = 0;
      let ticketErrors = 0;
      let chunkFailures = 0;
      const receiptIds: string[] = [];
      for (const chunk of chunks) {
        try {
          const ticketChunk = await expo.sendPushNotificationsAsync(chunk);
          console.log('Notification tickets:', ticketChunk);
          tickets += ticketChunk.length;
          for (const t of ticketChunk) {
            if (t.status === 'ok') receiptIds.push(t.id);
            else ticketErrors++;
          }
        } catch (error) {
          console.error('Error sending notification chunk:', error);
          chunkFailures++;
        }
      }
      // For the health check: Expo refusing the request is a failure; a phone
      // refused (usually an uninstalled app) is counted, not failed.
      await recordPushResult(
        chunkFailures === chunks.length
          ? { ok: false, errorName: 'request_failed' }
          : { ok: true, tickets, ticketErrors, receiptIds }
      );

      console.log(`Sent ${pushTokens.length} notifications for homework: ${homeworkTitle}`);
    } catch (error) {
      console.error('Error in onHomeworkCreated:', error);
    }
  }
);

interface InviteData {
  email: string;
  studentId: string;
  teacherId: string;
  /** Set by importStudents, which emails its invites itself, in batches. */
  emailBatched?: boolean;
}

// Send a parent invite email when an invite document is created
export const sendParentInviteEmail = onDocumentCreated(
  { document: 'invites/{inviteId}', region: 'us-central1', secrets: [resendApiKey] },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const invite = snap.data() as InviteData;
    if (invite.emailBatched) return;

    try {
      // Fetch student name
      const studentDoc = await db.collection('students').doc(invite.studentId).get();
      const studentName = studentDoc.exists
        ? `${studentDoc.data()!.firstName} ${studentDoc.data()!.lastName}`
        : 'your child';

      // Fetch teacher name
      const teacherDoc = await db.collection('users').doc(invite.teacherId).get();
      const teacherName = teacherDoc.exists
        ? `${teacherDoc.data()!.firstName} ${teacherDoc.data()!.lastName}`
        : 'Your teacher';

      await sendEmail(parentInviteEmail({ email: invite.email, studentName, teacherName }));

      console.log(`Invite email sent to ${invite.email} for student ${invite.studentId}`);
    } catch (error) {
      console.error('Error in sendParentInviteEmail:', error);
    }
  }
);

// Send a teacher invite email when an admin invite document is created
export const sendTeacherInviteEmail = onDocumentCreated(
  { document: 'adminInvites/{inviteId}', region: 'us-central1', secrets: [resendApiKey] },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const invite = snap.data();
    const email = invite.email as string;
    const classId = invite.classId as string;

    if (!email || !classId) return;

    try {
      // Fetch class name and owner
      const classDoc = await db.collection('classes').doc(classId).get();
      const className = classDoc.exists ? classDoc.data()!.name : 'a class';
      const teacherId = classDoc.exists ? classDoc.data()!.teacherId : null;

      let ownerName = 'A teacher';
      if (teacherId) {
        const ownerDoc = await db.collection('users').doc(teacherId).get();
        if (ownerDoc.exists) {
          ownerName = `${ownerDoc.data()!.firstName} ${ownerDoc.data()!.lastName}`;
        }
      }

      await sendEmail({
        to: email,
        subject: `You've been invited to co-teach "${className}" on ilmTrack`,
        html: `
          <p>Assalamu Alaikum,</p>
          <p>${ownerName} has invited you to co-teach <strong>${className}</strong> on ilmTrack.</p>
          <p>As a co-teacher, you'll be able to view students, assign homework, and mark attendance for this class.</p>
          <p>To get started, download the ilmTrack app and sign up with this email address (<strong>${email}</strong>).</p>
          <p>
            <a href="https://apps.apple.com/us/app/ilmtrack/id6758573901">Download for iOS</a> &nbsp;|&nbsp;
            <a href="https://play.google.com/store/apps/details?id=com.danishmahboob.ilmtrack">Download for Android</a>
          </p>
          <p>Once you sign in, the class will appear automatically.</p>
          <br/>
          <p>JazakAllah Khair,<br/>The ilmTrack Team</p>
        `,
      });

      console.log(`Teacher invite email sent to ${email} for class ${classId}`);
    } catch (error) {
      console.error('Error in sendTeacherInviteEmail:', error);
    }
  }
);

interface NewUserData {
  role: string;
  firstName: string;
  lastName: string;
  email: string;
}

// Notify admin when a teacher verifies their email address
export const notifyAdminOnTeacherSignup = onDocumentUpdated(
  { document: 'users/{userId}', region: 'us-central1', secrets: [resendApiKey] },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    // Only trigger when emailVerified flips to true for the first time
    if (before.emailVerified === true || after.emailVerified !== true) return;

    const newUser = after as NewUserData;
    if (newUser.role !== 'teacher') return;

    const adminEmail = process.env.ADMIN_EMAIL;
    if (!adminEmail) {
      console.warn('ADMIN_EMAIL not set — skipping admin notification');
      return;
    }

    const teacherName = `${newUser.firstName} ${newUser.lastName}`;
    const teacherEmail = newUser.email;

    await sendEmail({
      to: adminEmail,
      subject: `New teacher signed up on ilmTrack: ${teacherName}`,
      html: `
        <p>A new teacher account has been created on ilmTrack.</p>
        <ul>
          <li><strong>Name:</strong> ${teacherName}</li>
          <li><strong>Email:</strong> ${teacherEmail}</li>
        </ul>
        <p>No action is required. This is an informational notification.</p>
      `,
    });

    console.log(`Admin notified of new teacher signup: ${teacherEmail}`);
  }
);

// ─── Cloud Functions for invite acceptance ───────────────────────────────────

/**
 * When a parent invite is accepted (status changes to 'accepted'):
 * 1. Update the student doc's parent entry with inviteStatus: 'accepted' and userId
 * 2. Add userId to student's parentUserIds array
 * 3. Backfill parentUserIds on all homework/attendance docs for that student
 */
export const onInviteAccepted = onDocumentUpdated(
  { document: 'invites/{inviteId}', region: 'us-central1' },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    // Only trigger when status changes to 'accepted'
    if (before.status === 'accepted' || after.status !== 'accepted') return;

    const parentUserId = after.parentId as string;
    const studentId = after.studentId as string;
    const parentEmail = (after.email as string).toLowerCase();

    if (!parentUserId || !studentId) {
      console.error('Missing parentId or studentId on accepted invite');
      return;
    }

    try {
      // 1. Update student doc: set parent's inviteStatus and userId, add to parentUserIds
      const studentRef = db.collection('students').doc(studentId);
      const studentDoc = await studentRef.get();
      if (!studentDoc.exists) {
        console.log('Student not found:', studentId);
        return;
      }

      const studentData = studentDoc.data()!;
      const parents = studentData.parents || [];
      const updatedParents = parents.map((p: Parent) => {
        if (p.email.toLowerCase() === parentEmail) {
          return { ...p, inviteStatus: 'accepted', userId: parentUserId };
        }
        return p;
      });

      await studentRef.update({
        parents: updatedParents,
        parentUserIds: FieldValue.arrayUnion(parentUserId),
      });

      // 2. Backfill parentUserIds on homework docs for this student
      const homeworkSnapshot = await db.collection('homework')
        .where('studentId', '==', studentId)
        .get();

      const batch = db.batch();
      homeworkSnapshot.docs.forEach((doc) => {
        batch.update(doc.ref, {
          parentUserIds: FieldValue.arrayUnion(parentUserId),
        });
      });

      // 3. Backfill parentUserIds on attendance docs for this student
      const attendanceSnapshot = await db.collection('attendance')
        .where('studentId', '==', studentId)
        .get();

      attendanceSnapshot.docs.forEach((doc) => {
        batch.update(doc.ref, {
          parentUserIds: FieldValue.arrayUnion(parentUserId),
        });
      });

      await batch.commit();

      console.log(`Invite accepted: parent ${parentUserId} linked to student ${studentId}, backfilled ${homeworkSnapshot.size} homework and ${attendanceSnapshot.size} attendance docs`);
    } catch (error) {
      console.error('Error in onInviteAccepted:', error);
    }
  }
);

/**
 * When a teacher invite is accepted (status changes to 'accepted'):
 * 1. Update the class doc's admin entry with inviteStatus: 'accepted' and userId
 * 2. Backfill invitedTeacherIds on all student/homework/attendance docs in that class
 */
export const onTeacherInviteAccepted = onDocumentUpdated(
  { document: 'adminInvites/{inviteId}', region: 'us-central1' },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    // Fire when the invite becomes accepted, and also when an already-accepted
    // invite is re-pointed at a different uid. The second case is how a teacher
    // who deleted and recreated their account gets repaired: their next sign-in
    // writes the new uid here (AuthContext.acceptPendingAdminInvites) and the
    // class document and records are rewritten below. Without it a stale
    // 'accepted' invite can never fire this trigger again — which is exactly
    // how one co-teacher stayed invisible for four months.
    if (after.status !== 'accepted') return;
    const becameAccepted = before.status !== 'accepted';
    const repointed = before.userId !== after.userId;
    if (!becameAccepted && !repointed) return;

    const teacherUserId = after.userId as string;
    const classId = after.classId as string;
    const teacherEmail = (after.email as string).toLowerCase();

    if (!teacherUserId || !classId) {
      console.error('Missing userId or classId on accepted admin invite');
      return;
    }

    try {
      // 1. Update class doc: set admin's inviteStatus and userId
      const classRef = db.collection('classes').doc(classId);
      const classDoc = await classRef.get();
      if (!classDoc.exists) {
        console.log('Class not found:', classId);
        return;
      }

      const classData = classDoc.data()!;
      const admins = classData.admins || [];
      const updatedAdmins = admins.map((a: { email: string; inviteStatus: string; userId?: string }) => {
        if (a.email.toLowerCase() === teacherEmail) {
          return { ...a, inviteStatus: 'accepted', userId: teacherUserId };
        }
        return a;
      });

      await classRef.update({ admins: updatedAdmins });

      // 2. Backfill invitedTeacherIds across every record in the class
      const refs = await classRecordRefs(classId);
      await updateInChunks(refs, {
        invitedTeacherIds: FieldValue.arrayUnion(teacherUserId),
      });

      console.log(`Teacher invite accepted: teacher ${teacherUserId} linked to class ${classId}, backfilled ${refs.length} records`);
    } catch (error) {
      console.error('Error in onTeacherInviteAccepted:', error);
    }
  }
);

/**
 * When a class's teachers change (admins array changes):
 * - removed: take their userId off invitedTeacherIds on all student/homework/attendance docs in that class
 * - added or removed: work out again who teaches each enrolled student. A student
 *   in two classes may be filed under the other one, which the query by classId
 *   misses, and a teacher removed from this class may still teach them in that one
 */
export const onTeacherRemoved = onDocumentUpdated(
  { document: 'classes/{classId}', region: 'us-central1' },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;

    const classId = event.params.classId;

    // Find removed admin userIds
    const beforeAdminUserIds = new Set(
      (before.admins || [])
        .filter((a: { userId?: string; inviteStatus: string }) => a.userId && a.inviteStatus === 'accepted')
        .map((a: { userId: string }) => a.userId)
    );
    const afterAdminUserIds = new Set(
      (after.admins || [])
        .filter((a: { userId?: string; inviteStatus: string }) => a.userId && a.inviteStatus === 'accepted')
        .map((a: { userId: string }) => a.userId)
    );

    // Find userIds that were removed
    const removedUserIds: string[] = [];
    beforeAdminUserIds.forEach((uid) => {
      if (!afterAdminUserIds.has(uid)) {
        removedUserIds.push(uid as string);
      }
    });

    const added = [...afterAdminUserIds].some((uid) => !beforeAdminUserIds.has(uid));
    if (removedUserIds.length === 0 && !added) return;

    try {
      if (removedUserIds.length === 0) {
        await syncStudentsInClass(classId);
        return;
      }

      // Queried once, not once per removed teacher: the old loop re-read all
      // three collections for each uid and accumulated every write into one
      // batch, which made the 500-write cliff easier to hit, not harder.
      const refs = await classRecordRefs(classId);

      for (const removedUserId of removedUserIds) {
        await updateInChunks(refs, {
          invitedTeacherIds: FieldValue.arrayRemove(removedUserId),
        });
      }
      await syncStudentsInClass(classId);

      console.log(`Removed teachers ${removedUserIds.join(', ')} from ${refs.length} records in class ${classId}`);
    } catch (error) {
      console.error('Error in onTeacherRemoved:', error);
    }
  }
);

/**
 * HTTPS callable: backfill parentUserIds on all homework + attendance docs
 * for a student. Uses Admin SDK so no teacherId filter is needed — catches
 * records created by any teacher (owner or co-teacher).
 */
export const backfillParentUserIdsOnStudent = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Must be signed in');
  }

  const studentId = request.data?.studentId as string | undefined;
  const addedParentUserIds = request.data?.addedParentUserIds as string[] | undefined;
  const removedParentUserIds = request.data?.removedParentUserIds as string[] | undefined;

  if (!studentId) {
    throw new HttpsError('invalid-argument', 'studentId is required');
  }

  const added = addedParentUserIds || [];
  const removed = removedParentUserIds || [];
  if (added.length === 0 && removed.length === 0) {
    return { updated: 0 };
  }

  // Verify the student exists and caller has access
  const studentDoc = await db.collection('students').doc(studentId).get();
  if (!studentDoc.exists) {
    throw new HttpsError('not-found', 'Student not found');
  }

  const studentData = studentDoc.data()!;
  const callerUid = request.auth.uid;
  const isOwner = studentData.teacherId === callerUid;
  const isAdmin = (studentData.invitedTeacherIds || []).includes(callerUid);
  if (!isOwner && !isAdmin) {
    throw new HttpsError('permission-denied', 'Not authorized for this student');
  }

  // Query ALL homework + attendance for this student (no teacherId filter)
  const [homeworkSnap, attendanceSnap] = await Promise.all([
    db.collection('homework').where('studentId', '==', studentId).get(),
    db.collection('attendance').where('studentId', '==', studentId).get(),
  ]);

  const allDocs = [...homeworkSnap.docs, ...attendanceSnap.docs];
  if (allDocs.length === 0) return { updated: 0 };

  // arrayRemove and arrayUnion can't be in the same update on the same field,
  // so do two batch passes when both are needed.
  if (removed.length > 0) {
    for (let i = 0; i < allDocs.length; i += 500) {
      const batch = db.batch();
      allDocs.slice(i, i + 500).forEach((d) =>
        batch.update(d.ref, { parentUserIds: FieldValue.arrayRemove(...removed) })
      );
      await batch.commit();
    }
  }
  if (added.length > 0) {
    for (let i = 0; i < allDocs.length; i += 500) {
      const batch = db.batch();
      allDocs.slice(i, i + 500).forEach((d) =>
        batch.update(d.ref, { parentUserIds: FieldValue.arrayUnion(...added) })
      );
      await batch.commit();
    }
  }

  return { updated: allDocs.length };
});

/**
 * HTTPS callable: take a student out of a class, deleting their homework and
 * attendance in it. If it's the only class they're in, the student and their
 * parents' links are deleted too. (Named for what it did when a student could
 * only be in one class; installed builds call it by this name.)
 * Uses Admin SDK so security rules are bypassed — the caller just needs to be
 * the class owner or an invited teacher.
 */
export const deleteStudentData = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Must be signed in');
  }

  const callerUid = request.auth.uid;
  const studentId = request.data?.studentId as string | undefined;
  const classId = request.data?.classId as string | undefined;

  if (!studentId || !classId) {
    throw new HttpsError('invalid-argument', 'studentId and classId are required');
  }

  // Verify the caller is the class owner or an accepted admin
  const classDoc = await db.collection('classes').doc(classId).get();
  if (!classDoc.exists) {
    throw new HttpsError('not-found', 'Class not found');
  }

  const classData = classDoc.data()!;
  const isOwner = classData.teacherId === callerUid;
  const isAdmin = (classData.admins || []).some(
    (a: { userId?: string; inviteStatus: string }) =>
      a.userId === callerUid && a.inviteStatus === 'accepted'
  );

  if (!isOwner && !isAdmin) {
    throw new HttpsError('permission-denied', 'Not authorized to delete this student');
  }

  // Verify the student belongs to this class
  const studentRef = db.collection('students').doc(studentId);
  const [studentDoc, enrollmentSnapshot] = await Promise.all([
    studentRef.get(),
    db.collection('enrollments').where('studentId', '==', studentId).get(),
  ]);
  if (!studentDoc.exists) {
    throw new HttpsError('not-found', 'Student not found');
  }
  const inThisClass = enrollmentSnapshot.docs.filter((d) => d.data().classId === classId);
  if (studentDoc.data()!.classId !== classId && inThisClass.length === 0) {
    throw new HttpsError('invalid-argument', 'Student does not belong to this class');
  }

  // Someone also in another class only leaves this one: that class, its
  // teachers' records and the parents' access are not this caller's to delete.
  const staysElsewhere = (await otherClassesOf(studentDoc, classId)).length > 0;

  // No teacherId filter: records by every teacher of the class.
  const recordsOf = (name: string) => {
    const q = db.collection(name).where('studentId', '==', studentId);
    return (staysElsewhere ? q.where('classId', '==', classId) : q).get();
  };
  const [homeworkSnapshot, attendanceSnapshot] = await Promise.all([recordsOf('homework'), recordsOf('attendance')]);

  // Records first, the student last, so an interrupted run is finished by
  // running it again.
  await deleteInChunks([...homeworkSnapshot.docs, ...attendanceSnapshot.docs].map((d) => d.ref));

  if (staysElsewhere) {
    await deleteInChunks(inThisClass.map((d) => d.ref));
    await syncStudentClasses(studentId);
    await restoreParents(studentId);
  } else {
    await unlinkParents(studentDoc);
    // Enrolments too, or a deleted student would stay on the roster.
    await deleteInChunks([...enrollmentSnapshot.docs.map((d) => d.ref), studentRef]);
  }

  return {
    deletedHomework: homeworkSnapshot.size,
    deletedAttendance: attendanceSnapshot.size,
    studentDeleted: !staysElsewhere,
  };
});

/**
 * HTTPS callable: delete a class with its homework and attendance, and every
 * student (with parent/invite links) who isn't also in another class. Uses
 * Admin SDK so security rules are bypassed. Only the class owner can call this.
 */
export const deleteClassData = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Must be signed in');
  }

  const callerUid = request.auth.uid;
  const classId = request.data?.classId as string | undefined;

  if (!classId) {
    throw new HttpsError('invalid-argument', 'classId is required');
  }

  // Verify the caller is the class owner
  const classDoc = await db.collection('classes').doc(classId).get();
  if (!classDoc.exists) {
    throw new HttpsError('not-found', 'Class not found');
  }
  if (classDoc.data()!.teacherId !== callerUid) {
    throw new HttpsError('permission-denied', 'Only the class owner can delete the class');
  }

  // 1. Everyone in the class: enrolled in it, or filed under it with the
  // enrolment not written yet. Students also in another class only leave this
  // one; the rest are deleted, and taken off their parents' accounts.
  const [enrollmentSnapshot, filedSnapshot] = await Promise.all([
    db.collection('enrollments').where('classId', '==', classId).get(),
    db.collection('students').where('classId', '==', classId).get(),
  ]);
  const students = new Map<string, FirebaseFirestore.DocumentSnapshot>(filedSnapshot.docs.map((d) => [d.id, d]));
  const enrolledElsewhere = [
    ...new Set(enrollmentSnapshot.docs.map((d) => d.data().studentId as string)),
  ].filter((id) => id && !students.has(id));
  if (enrolledElsewhere.length > 0) {
    const docs = await db.getAll(...enrolledElsewhere.map((id) => db.collection('students').doc(id)));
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

  // 2. Collect all docs to delete (no teacherId filter — gets ALL teachers' records)
  const homeworkSnapshot = await db.collection('homework')
    .where('classId', '==', classId)
    .get();

  const attendanceSnapshot = await db.collection('attendance')
    .where('classId', '==', classId)
    .get();

  // Enrolments for this class go too — they are the class membership now, and
  // one left behind would name a class that no longer exists. The class
  // itself goes last, so an interrupted run can be run again.
  await deleteInChunks([
    ...homeworkSnapshot.docs.map((d) => d.ref),
    ...attendanceSnapshot.docs.map((d) => d.ref),
    ...leaving,
    ...enrollmentSnapshot.docs.map((d) => d.ref),
    classDoc.ref,
  ]);
  await inGroups(staying, syncStudentClasses);

  // 3. Remove classId from owner's classIds
  await db.collection('users').doc(callerUid).update({
    classIds: FieldValue.arrayRemove(classId),
  });

  // 4. Remove classId from all co-teachers' adminClassIds
  const admins = (classDoc.data()!.admins || []) as { userId?: string }[];
  for (const admin of admins) {
    if (admin.userId) {
      try {
        await db.collection('users').doc(admin.userId).update({
          adminClassIds: FieldValue.arrayRemove(classId),
        });
      } catch (err) {
        console.error(`Failed to remove classId from admin ${admin.userId}:`, err);
      }
    }
  }

  return {
    deletedStudents: leaving.length,
    deletedHomework: homeworkSnapshot.size,
    deletedAttendance: attendanceSnapshot.size,
  };
});

/**
 * HTTPS callable: accept all pending parent invites for the calling user's email.
 * Called directly from the client so linking is synchronous and doesn't depend
 * on the Firestore trigger firing.
 *
 * Returns the list of studentIds that were newly linked.
 */
export const acceptParentInvites = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Must be signed in');
  }

  const parentUserId = request.auth.uid;

  // The email comes from the verified token, never from request.data. It used
  // to be taken from the body, which let any signed-in account pass someone
  // else's address and be linked to all of that parent's children.
  const email = (request.auth.token.email as string | undefined)?.toLowerCase().trim();

  // Return empty rather than throwing on the two "not eligible yet" cases.
  // The app calls this during signUp(), immediately after sendEmailVerification
  // and inside a try/finally with no catch — so throwing here aborts account
  // creation before setUser() runs. Linking is retried on every auth state
  // change (AuthContext), so an unverified user simply links nothing now and
  // everything once they verify.
  //
  // The verification requirement still matters: Firebase will create an
  // unverified account for any address, so without it someone could sign up as
  // a parent's email and claim their children.
  if (!email || request.auth.token.email_verified !== true) {
    return { studentIds: [] };
  }

  const invitesSnapshot = await db.collection('invites')
    .where('email', '==', email)
    .get();

  if (invitesSnapshot.empty) {
    return { studentIds: [] };
  }

  const newStudentIds: string[] = [];

  for (const inviteDoc of invitesSnapshot.docs) {
    const invite = inviteDoc.data();
    const studentId = invite.studentId as string;
    if (!studentId) continue;

    const studentRef = db.collection('students').doc(studentId);
    const studentDoc = await studentRef.get();
    if (!studentDoc.exists) continue;

    const studentData = studentDoc.data()!;
    const currentParentUserIds: string[] = studentData.parentUserIds || [];

    // Already fully linked — skip
    if (currentParentUserIds.includes(parentUserId)) continue;

    newStudentIds.push(studentId);

    // Mark invite accepted
    if (invite.status === 'pending') {
      await inviteDoc.ref.update({
        status: 'accepted',
        acceptedAt: FieldValue.serverTimestamp(),
        parentId: parentUserId,
      });
    }

    // Update student doc: set parent inviteStatus + userId, add to parentUserIds
    const parents = (studentData.parents || []) as Parent[];
    const updatedParents = parents.map((p) =>
      p.email.toLowerCase() === email
        ? { ...p, inviteStatus: 'accepted', userId: parentUserId }
        : p
    );

    await studentRef.update({
      parents: updatedParents,
      parentUserIds: FieldValue.arrayUnion(parentUserId),
    });

    // Backfill parentUserIds on homework + attendance docs
    const [homeworkSnap, attendanceSnap] = await Promise.all([
      db.collection('homework').where('studentId', '==', studentId).get(),
      db.collection('attendance').where('studentId', '==', studentId).get(),
    ]);

    const batch = db.batch();
    homeworkSnap.docs.forEach((d) =>
      batch.update(d.ref, { parentUserIds: FieldValue.arrayUnion(parentUserId) })
    );
    attendanceSnap.docs.forEach((d) =>
      batch.update(d.ref, { parentUserIds: FieldValue.arrayUnion(parentUserId) })
    );
    await batch.commit();

    console.log(`Linked parent ${parentUserId} to student ${studentId}, backfilled ${homeworkSnap.size} homework and ${attendanceSnap.size} attendance docs`);
  }

  return { studentIds: newStudentIds };
});


// Teacher time clock (start / break / end a scheduled shift).
export * from './timeclock';
export * from './scheduleTemplates';
export * from './importStudents';
export * from './health';
export * from './events';
export { syncStudentClassesOnEnrollment } from './studentClasses';
export { addStudent, enrollStudent, findChildren } from './enrollment';
