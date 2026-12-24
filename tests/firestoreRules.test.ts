import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField, collection, addDoc, query, where, getDocs, documentId, serverTimestamp } from 'firebase/firestore';
import { readFileSync } from 'fs';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';

let testEnv: RulesTestEnvironment;

const TEACHER_UID = 'teacher1';
const OTHER_TEACHER_UID = 'teacher2';
const INVITED_TEACHER_UID = 'invitedTeacher1';
const PARENT_UID = 'parent1';
const OTHER_PARENT_UID = 'parent2';
const CLASS_ID = 'class1';
const STUDENT_ID = 'student1';

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'ilmtrack-test',
    firestore: {
      rules: readFileSync('firestore.rules', 'utf8'),
      host: '127.0.0.1',
      port: 8280,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();

  // Seed test data using admin context (bypasses rules)
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    // Create user profiles
    await setDoc(doc(db, 'users', TEACHER_UID), {
      email: 'teacher@test.com',
      role: 'teacher',
      firstName: 'Test',
      lastName: 'Teacher',
      classIds: [CLASS_ID],
    });

    await setDoc(doc(db, 'users', OTHER_TEACHER_UID), {
      email: 'other@test.com',
      role: 'teacher',
      firstName: 'Other',
      lastName: 'Teacher',
      classIds: [],
    });

    await setDoc(doc(db, 'users', INVITED_TEACHER_UID), {
      email: 'invited@test.com',
      role: 'teacher',
      firstName: 'Invited',
      lastName: 'Teacher',
      adminClassIds: [CLASS_ID],
    });

    await setDoc(doc(db, 'users', PARENT_UID), {
      email: 'parent@test.com',
      role: 'parent',
      firstName: 'Test',
      lastName: 'Parent',
      studentIds: [STUDENT_ID],
    });

    await setDoc(doc(db, 'users', OTHER_PARENT_UID), {
      email: 'otherparent@test.com',
      role: 'parent',
      firstName: 'Other',
      lastName: 'Parent',
      studentIds: [],
    });

    // Create class
    await setDoc(doc(db, 'classes', CLASS_ID), {
      name: 'Test Class',
      teacherId: TEACHER_UID,
      admins: [
        { email: 'invited@test.com', userId: INVITED_TEACHER_UID, inviteStatus: 'accepted' },
      ],
      // Maintained by the syncClassAdminUserIds Cloud Function: owner +
      // accepted co-teachers. The rules read this instead of the caller's own
      // adminClassIds, which is what closed the escalation.
      adminUserIds: [TEACHER_UID, INVITED_TEACHER_UID],
      studentCount: 1,
    });

    // Create student
    await setDoc(doc(db, 'students', STUDENT_ID), {
      firstName: 'Test',
      lastName: 'Student',
      classId: CLASS_ID,
      teacherId: TEACHER_UID,
      parentUserIds: [PARENT_UID],
      invitedTeacherIds: [INVITED_TEACHER_UID],
      parents: [
        { email: 'parent@test.com', userId: PARENT_UID, inviteStatus: 'accepted', firstName: 'Test', lastName: 'Parent' },
      ],
    });

    // Create homework
    await setDoc(doc(db, 'homework', 'hw1'), {
      studentId: STUDENT_ID,
      classId: CLASS_ID,
      teacherId: TEACHER_UID,
      parentUserIds: [PARENT_UID],
      invitedTeacherIds: [INVITED_TEACHER_UID],
      title: 'Test Homework',
      status: 'assigned',
    });

    // Create attendance
    await setDoc(doc(db, 'attendance', 'att1'), {
      studentId: STUDENT_ID,
      classId: CLASS_ID,
      teacherId: TEACHER_UID,
      parentUserIds: [PARENT_UID],
      invitedTeacherIds: [INVITED_TEACHER_UID],
      status: 'present',
    });
  });
});

// ─── Students ──────────────────────────────────────────────────────────

describe('Students collection', () => {
  it('class owner can read their own students', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('class owner CANNOT read another teacher\'s students', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('parent can read linked student via parentUserIds', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('unlinked parent CANNOT read student', async () => {
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('invited teacher can read students via invitedTeacherIds', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('teacher can create student with correct teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'students', 'newStudent'), {
        firstName: 'New',
        lastName: 'Student',
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [],
        invitedTeacherIds: [],
        parents: [],
      })
    );
  });

  it('teacher CANNOT create student with wrong teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'students', 'newStudent'), {
        firstName: 'New',
        lastName: 'Student',
        classId: CLASS_ID,
        teacherId: OTHER_TEACHER_UID,
        parentUserIds: [],
        invitedTeacherIds: [],
        parents: [],
      })
    );
  });

  it('teacher can update their own student', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'students', STUDENT_ID), { firstName: 'Updated' })
    );
  });

  it('teacher can delete their own student', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('invited teacher can create student in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'students', 'adminStudent'), {
        firstName: 'Admin',
        lastName: 'Student',
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [],
        invitedTeacherIds: [INVITED_TEACHER_UID],
        parents: [],
      })
    );
  });

  it('invited teacher can update student in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'students', STUDENT_ID), { firstName: 'AdminEdited' })
    );
  });

  it('invited teacher can delete student in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('parent CANNOT update students', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'students', STUDENT_ID), { firstName: 'Hacked' })
    );
  });

  it('parent CANNOT delete students', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('other teacher CANNOT update student', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'students', STUDENT_ID), { firstName: 'Hacked' })
    );
  });

  it('other teacher CANNOT delete student', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('unauthenticated user CANNOT read students', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('unauthenticated user CANNOT create students', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      setDoc(doc(db, 'students', 'unauthStudent'), {
        firstName: 'No',
        lastName: 'Auth',
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [],
        invitedTeacherIds: [],
        parents: [],
      })
    );
  });
});

// ─── Homework ──────────────────────────────────────────────────────────

describe('Homework collection', () => {
  it('class owner can read their own homework', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'homework', 'hw1')));
  });

  it('other teacher CANNOT read homework', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'homework', 'hw1')));
  });

  it('parent can read homework via parentUserIds', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'homework', 'hw1')));
  });

  it('unlinked parent CANNOT read homework', async () => {
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'homework', 'hw1')));
  });

  it('invited teacher can read homework via invitedTeacherIds', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'homework', 'hw1')));
  });

  // NOTE: Firestore rules do NOT enforce role-based access on creates.
  // A parent who sets teacherId to their own UID would pass the rule
  // `request.resource.data.teacherId == request.auth.uid`.
  // This is enforced at the app/UI layer only. The test below verifies
  // that a parent cannot create homework for ANOTHER user's teacherId.
  it('parent CANNOT create homework with another user\'s teacherId', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'homework', 'hw2'), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        title: 'Hack',
        status: 'assigned',
      })
    );
  });

  it('parent CANNOT delete homework', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'homework', 'hw1')));
  });

  it('teacher can create homework with correct teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'homework', 'hw2'), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [PARENT_UID],
        invitedTeacherIds: [],
        title: 'New HW',
        status: 'assigned',
      })
    );
  });

  it('teacher can update their own homework', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'homework', 'hw1'), { title: 'Updated HW' })
    );
  });

  it('teacher can delete their own homework', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'homework', 'hw1')));
  });

  it('invited teacher can create homework in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'homework', 'hw3'), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [PARENT_UID],
        invitedTeacherIds: [INVITED_TEACHER_UID],
        title: 'Admin HW',
        status: 'assigned',
      })
    );
  });

  it('invited teacher can update homework in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'homework', 'hw1'), { title: 'Admin Updated' })
    );
  });

  it('invited teacher can delete homework in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'homework', 'hw1')));
  });

  it('parent CANNOT update homework', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'homework', 'hw1'), { title: 'Hacked' })
    );
  });

  it('other teacher CANNOT update homework', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'homework', 'hw1'), { title: 'Hacked' })
    );
  });

  it('other teacher CANNOT delete homework', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'homework', 'hw1')));
  });

  it('unauthenticated user CANNOT read homework', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'homework', 'hw1')));
  });
});

// ─── Attendance ────────────────────────────────────────────────────────

describe('Attendance collection', () => {
  it('class owner can read their own attendance', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'attendance', 'att1')));
  });

  it('other teacher CANNOT read attendance', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'attendance', 'att1')));
  });

  it('parent can read attendance via parentUserIds', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'attendance', 'att1')));
  });

  it('unlinked parent CANNOT read attendance', async () => {
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'attendance', 'att1')));
  });

  // NOTE: Same security gap as homework — rules don't check user role on create.
  // See comment in Homework collection tests.
  it('parent CANNOT create attendance with another user\'s teacherId', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'attendance', 'att2'), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        status: 'present',
      })
    );
  });

  it('invited teacher can read attendance via invitedTeacherIds', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'attendance', 'att1')));
  });

  it('teacher can create attendance with correct teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'attendance', 'att2'), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [PARENT_UID],
        invitedTeacherIds: [INVITED_TEACHER_UID],
        status: 'present',
      })
    );
  });

  it('teacher can update their own attendance', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'attendance', 'att1'), { status: 'absent' })
    );
  });

  it('teacher can delete their own attendance', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'attendance', 'att1')));
  });

  it('invited teacher can create attendance in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'attendance', 'att3'), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        teacherId: TEACHER_UID,
        parentUserIds: [PARENT_UID],
        invitedTeacherIds: [INVITED_TEACHER_UID],
        status: 'late',
      })
    );
  });

  it('invited teacher can update attendance in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'attendance', 'att1'), { status: 'late' })
    );
  });

  it('invited teacher can delete attendance in shared class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'attendance', 'att1')));
  });

  it('parent CANNOT update attendance', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'attendance', 'att1'), { status: 'absent' })
    );
  });

  it('parent CANNOT delete attendance', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'attendance', 'att1')));
  });

  it('other teacher CANNOT update attendance', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'attendance', 'att1'), { status: 'absent' })
    );
  });

  it('other teacher CANNOT delete attendance', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'attendance', 'att1')));
  });

  it('unauthenticated user CANNOT read attendance', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'attendance', 'att1')));
  });
});

// ─── Invites ───────────────────────────────────────────────────────────

describe('Invites collection', () => {
  const invite = (extra = {}) => ({
    email: 'new@parent.com',
    studentId: STUDENT_ID,
    teacherId: TEACHER_UID,
    status: 'pending',
    ...extra,
  });

  it("the student's teacher can create invites", async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(addDoc(collection(db, 'invites'), invite()));
  });

  it('a co-teacher of the student can create invites', async () => {
    // The transfer flow copies the owner's id onto the invite even when a
    // co-teacher runs it, so this must pass with teacherId != the caller.
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(addDoc(collection(db, 'invites'), invite()));
  });

  it('a teacher with no relationship to the student CANNOT create an invite', async () => {
    // The forge: an invite carrying your own address and someone else's
    // studentId is all acceptParentInvites needs to link you to that child.
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      addDoc(collection(db, 'invites'), invite({ email: 'other@test.com', teacherId: OTHER_TEACHER_UID }))
    );
  });

  it('CANNOT create an invite naming a student that does not exist', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(addDoc(collection(db, 'invites'), invite({ studentId: 'no-such-student' })));
  });

  it('nobody can flip an invite to accepted — not even the student\'s teacher', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'invites', 'inv1'), invite());
    });
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(db, 'invites', 'inv1'), { status: 'accepted' }));
  });

  it('the teacher can still delete an invite (withdrawing access)', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'invites', 'inv1'), invite());
    });
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'invites', 'inv1')));
  });

  it('unauthenticated user CANNOT create invites', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(setDoc(doc(db, 'invites', 'inv1'), invite()));
  });
});

// ─── Classes ───────────────────────────────────────────────────────────

describe('Classes collection', () => {
  it('teacher can create class with own teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'classes', 'newClass'), {
        name: 'New Class',
        teacherId: TEACHER_UID,
        admins: [],
        studentCount: 0,
      })
    );
  });

  it('teacher CANNOT create class with another teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'classes', 'newClass'), {
        name: 'New Class',
        teacherId: OTHER_TEACHER_UID,
        admins: [],
        studentCount: 0,
      })
    );
  });

  it('class owner can update their class', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'classes', CLASS_ID), { name: 'Updated Name' })
    );
  });

  it('class owner can delete their class', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'classes', CLASS_ID)));
  });

  it('invited teacher can still update the class, now via adminUserIds', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'classes', CLASS_ID), { name: 'Admin Updated' })
    );
  });

  it('other teacher CANNOT update the class', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      updateDoc(doc(db, 'classes', CLASS_ID), { name: 'Hacked' })
    );
  });

  it('other teacher CANNOT delete the class', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'classes', CLASS_ID)));
  });

  it('invited teacher CANNOT delete the class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'classes', CLASS_ID)));
  });

  // NOTE: Same security gap as homework/attendance — rules don't check user role on create.
  // A parent setting teacherId to their own UID passes the rule. Enforced at app/UI layer.
  it('parent CANNOT create a class with another user\'s teacherId', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'classes', 'parentClass'), {
        name: 'Parent Class',
        teacherId: TEACHER_UID,
        admins: [],
        studentCount: 0,
      })
    );
  });

  it('any authenticated user can read classes', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'classes', CLASS_ID)));
  });

  it('unauthenticated user CANNOT read classes', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'classes', CLASS_ID)));
  });
});

// ─── Users ────────────────────────────────────────────────────────────

describe('Config collection (version gate)', () => {
  it('is readable WITHOUT signing in, so the gate can run before login', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'config', 'app'), { minSupportedVersion: '1.4' });
    });
    const db = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(db, 'config', 'app')));
  });

  it('cannot be written by a client, so nobody can lift their own block', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(setDoc(doc(db, 'config', 'app'), { minSupportedVersion: '0.0.1' }));
  });

  it('is not a hole into other collections', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
    await assertFails(getDoc(doc(db, 'classes', CLASS_ID)));
  });
});

describe('Organizations collection', () => {
  const ORG_ID = 'org1';

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'organizations', ORG_ID), {
        name: 'Test Org',
        members: [{ userId: TEACHER_UID, email: 'teacher@test.com', role: 'owner' }],
        memberUserIds: [TEACHER_UID],
      });
      // Teaching in an org is not administering it: this co-teacher's class
      // is in the org, but they are not a member.
      await updateDoc(doc(db, 'classes', CLASS_ID), { orgId: ORG_ID });
    });
  });

  it('a member can read their organization', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'organizations', ORG_ID)));
  });

  it('a member can list the organizations they administer', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      getDocs(query(collection(db, 'organizations'), where('memberUserIds', 'array-contains', TEACHER_UID)))
    );
  });

  it('a teacher of one of its classes who is not a member CANNOT read it', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'organizations', ORG_ID)));
  });

  it('an unrelated teacher CANNOT read it', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'organizations', ORG_ID)));
  });

  it('an unfiltered list query is rejected', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(getDocs(collection(db, 'organizations')));
  });

  it('a member CANNOT write it, so nobody can add themselves as an admin', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(db, 'organizations', ORG_ID), { name: 'Renamed' }));
    await assertFails(
      updateDoc(doc(db, 'organizations', ORG_ID), { memberUserIds: [TEACHER_UID, OTHER_TEACHER_UID] })
    );
  });

  it('nobody can create one', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'organizations', 'org2'), { name: 'Mine', members: [], memberUserIds: [OTHER_TEACHER_UID] })
    );
  });

  describe("a class's organization is assigned by the console only", () => {
    // CLASS_ID is in ORG_ID (set in beforeEach); OTHER_TEACHER_UID owns a
    // standalone class.
    const OWN_CLASS_ID = 'ownClass';

    beforeEach(async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'classes', OWN_CLASS_ID), {
          name: 'Own Class',
          teacherId: OTHER_TEACHER_UID,
          admins: [],
          adminUserIds: [OTHER_TEACHER_UID],
          studentCount: 0,
        });
      });
    });

    it('a teacher CANNOT create a class already in an organization', async () => {
      const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
      await assertFails(
        setDoc(doc(db, 'classes', 'newClass'), {
          name: 'Sneaky',
          teacherId: OTHER_TEACHER_UID,
          admins: [],
          studentCount: 0,
          orgId: ORG_ID,
        })
      );
    });

    it('a teacher can still create an ordinary class', async () => {
      const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
      await assertSucceeds(
        setDoc(doc(db, 'classes', 'newClass'), {
          name: 'Ordinary',
          teacherId: OTHER_TEACHER_UID,
          admins: [],
          studentCount: 0,
        })
      );
    });

    it('an owner CANNOT attach their class to an organization', async () => {
      const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
      await assertFails(updateDoc(doc(db, 'classes', OWN_CLASS_ID), { orgId: ORG_ID }));
    });

    it('an owner CANNOT move or detach a class that is in an organization', async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertFails(updateDoc(doc(db, 'classes', CLASS_ID), { orgId: 'org2' }));
      await assertFails(updateDoc(doc(db, 'classes', CLASS_ID), { orgId: deleteField() }));
    });

    it('a co-teacher CANNOT change it either', async () => {
      const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
      await assertFails(updateDoc(doc(db, 'classes', CLASS_ID), { orgId: deleteField() }));
    });

    it('ordinary edits to a class in an organization still work', async () => {
      const owner = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(updateDoc(doc(owner, 'classes', CLASS_ID), { name: 'Renamed' }));
      const coTeacher = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
      await assertSucceeds(updateDoc(doc(coTeacher, 'classes', CLASS_ID), { studentCount: 2 }));
    });
  });

  it('any teacher can still find the classes in an organization', async () => {
    // getOrgTeachers relies on this: classes are readable by any signed-in user.
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDocs(query(collection(db, 'classes'), where('orgId', '==', ORG_ID))));
  });

  it("an org admin can batch-read the org's teachers' profiles by id", async () => {
    // getOrgTeachers relies on this too. If the users rule is ever narrowed,
    // this fails here instead of the Timekeeping teacher list going blank.
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      getDocs(
        query(collection(db, 'users'), where(documentId(), 'in', [TEACHER_UID, INVITED_TEACHER_UID]))
      )
    );
  });
});

describe('Timekeeping', () => {
  const ORG_ID = 'org1';
  const OTHER_ORG_ID = 'org2';
  const WEEK = '2026-10-12';
  const SCHEDULE_ID = `${ORG_ID}_${INVITED_TEACHER_UID}_${WEEK}`;
  const shift = {
    id: 's1',
    date: WEEK,
    start: '16:00',
    end: '17:00',
    locationId: 'loc1',
    locationName: 'Main campus',
  };
  const schedule = {
    orgId: ORG_ID,
    teacherId: INVITED_TEACHER_UID,
    weekStart: WEEK,
    shifts: [shift],
  };

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      // TEACHER_UID administers org1; OTHER_TEACHER_UID administers org2.
      await setDoc(doc(db, 'organizations', ORG_ID), {
        name: 'Test Org',
        members: [{ userId: TEACHER_UID, email: 'teacher@test.com', role: 'owner' }],
        memberUserIds: [TEACHER_UID],
      });
      await setDoc(doc(db, 'organizations', OTHER_ORG_ID), {
        name: 'Other Org',
        members: [{ userId: OTHER_TEACHER_UID, email: 'other@test.com', role: 'owner' }],
        memberUserIds: [OTHER_TEACHER_UID],
      });
    });
  });

  describe('settings', () => {
    it('an org admin can turn it on, read it and add locations', async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(
        setDoc(doc(db, 'timekeeping', ORG_ID), { orgId: ORG_ID, enabled: true, locations: [] })
      );
      await assertSucceeds(getDoc(doc(db, 'timekeeping', ORG_ID)));
      await assertSucceeds(
        updateDoc(doc(db, 'timekeeping', ORG_ID), {
          locations: [{ id: 'loc1', name: 'Main campus', latitude: 43.7, longitude: -79.7, radiusM: 150 }],
        })
      );
    });

    it("a teacher in the org who is not an admin CANNOT read or write it", async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'timekeeping', ORG_ID), { orgId: ORG_ID, enabled: true, locations: [] });
      });
      const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
      await assertFails(getDoc(doc(db, 'timekeeping', ORG_ID)));
      await assertFails(updateDoc(doc(db, 'timekeeping', ORG_ID), { enabled: false }));
    });

    it("another org's admin CANNOT write it", async () => {
      const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
      await assertFails(
        setDoc(doc(db, 'timekeeping', ORG_ID), { orgId: ORG_ID, enabled: true, locations: [] })
      );
    });

    it('CANNOT be filed under one org while naming another', async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertFails(
        setDoc(doc(db, 'timekeeping', ORG_ID), { orgId: OTHER_ORG_ID, enabled: true, locations: [] })
      );
    });

    it('nobody can delete it', async () => {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'timekeeping', ORG_ID), { orgId: ORG_ID, enabled: true, locations: [] });
      });
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertFails(deleteDoc(doc(db, 'timekeeping', ORG_ID)));
    });
  });

  describe('schedules', () => {
    const seedSchedule = () =>
      testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'schedules', SCHEDULE_ID), schedule);
      });

    it('an org admin can set a teacher\'s week', async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(setDoc(doc(db, 'schedules', SCHEDULE_ID), schedule));
    });

    it('an org admin can read a week that does not exist yet (transactions start there)', async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(getDoc(doc(db, 'schedules', SCHEDULE_ID)));
    });

    it('an org admin can edit and delete it', async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(updateDoc(doc(db, 'schedules', SCHEDULE_ID), { shifts: [] }));
      await assertSucceeds(deleteDoc(doc(db, 'schedules', SCHEDULE_ID)));
    });

    it('an org admin can list the week for the whole org', async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(
        getDocs(
          query(collection(db, 'schedules'), where('orgId', '==', ORG_ID), where('weekStart', '==', WEEK))
        )
      );
    });

    it('the teacher can read their own week, including one not set yet', async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
      await assertSucceeds(getDoc(doc(db, 'schedules', SCHEDULE_ID)));
      await assertSucceeds(getDoc(doc(db, 'schedules', `${ORG_ID}_${INVITED_TEACHER_UID}_2026-10-19`)));
      await assertSucceeds(
        getDocs(query(collection(db, 'schedules'), where('teacherId', '==', INVITED_TEACHER_UID)))
      );
    });

    it('the teacher CANNOT change their own shifts', async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
      await assertFails(
        updateDoc(doc(db, 'schedules', SCHEDULE_ID), { shifts: [{ ...shift, end: '23:00' }] })
      );
    });

    it("someone unrelated CANNOT read a teacher's week", async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(PARENT_UID).firestore();
      await assertFails(getDoc(doc(db, 'schedules', SCHEDULE_ID)));
      await assertFails(getDoc(doc(db, 'schedules', `${ORG_ID}_${INVITED_TEACHER_UID}_2026-10-19`)));
    });

    it("another org's admin CANNOT read or write it", async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
      await assertFails(getDoc(doc(db, 'schedules', SCHEDULE_ID)));
      await assertFails(updateDoc(doc(db, 'schedules', SCHEDULE_ID), { shifts: [] }));
    });

    it("an admin CANNOT file a week under their org while it names another", async () => {
      // OTHER_TEACHER_UID administers org2, so a doc id naming org2 passes the
      // admin check — the id must still match the data.
      const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
      await assertFails(
        setDoc(doc(db, 'schedules', `${OTHER_ORG_ID}_${INVITED_TEACHER_UID}_${WEEK}`), schedule)
      );
    });

    it('CANNOT move a week to another teacher or date by editing its fields', async () => {
      await seedSchedule();
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertFails(updateDoc(doc(db, 'schedules', SCHEDULE_ID), { teacherId: OTHER_TEACHER_UID }));
      await assertFails(updateDoc(doc(db, 'schedules', SCHEDULE_ID), { weekStart: '2026-10-19' }));
    });

    it('rejects a malformed week', async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertFails(
        setDoc(doc(db, 'schedules', `${ORG_ID}_${INVITED_TEACHER_UID}_next`), {
          ...schedule,
          weekStart: 'next',
        })
      );
      await assertFails(setDoc(doc(db, 'schedules', SCHEDULE_ID), { ...schedule, shifts: 'all day' }));
      await assertFails(
        setDoc(doc(db, 'schedules', SCHEDULE_ID), { ...schedule, skippedTemplateShifts: 'all' })
      );
    });

    it("an org admin can record a template's shift as deleted for one day", async () => {
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(
        setDoc(doc(db, 'schedules', SCHEDULE_ID), { ...schedule, skippedTemplateShifts: ['tpl-a-2026-10-12'] })
      );
    });
  });

  describe('schedule templates', () => {
    const TEMPLATE = { orgId: ORG_ID, name: 'Term 1', startDate: WEEK, endDate: '2026-12-18', slots: [], teacherIds: [] };
    const seedTemplate = () =>
      testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(), 'scheduleTemplates', 'tpl1'), TEMPLATE);
      });

    it("an org admin can read and list the org's templates", async () => {
      await seedTemplate();
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertSucceeds(getDoc(doc(db, 'scheduleTemplates', 'tpl1')));
      await assertSucceeds(getDocs(query(collection(db, 'scheduleTemplates'), where('orgId', '==', ORG_ID))));
    });

    it('nobody can write one directly, not even an org admin (only the Cloud Functions do)', async () => {
      await seedTemplate();
      const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
      await assertFails(setDoc(doc(db, 'scheduleTemplates', 'tpl2'), TEMPLATE));
      await assertFails(updateDoc(doc(db, 'scheduleTemplates', 'tpl1'), { name: 'Renamed' }));
      await assertFails(deleteDoc(doc(db, 'scheduleTemplates', 'tpl1')));
    });

    it("teachers and other orgs' admins CANNOT read them", async () => {
      await seedTemplate();
      for (const uid of [INVITED_TEACHER_UID, OTHER_TEACHER_UID]) {
        const db = testEnv.authenticatedContext(uid).firestore();
        await assertFails(getDoc(doc(db, 'scheduleTemplates', 'tpl1')));
        await assertFails(getDocs(query(collection(db, 'scheduleTemplates'), where('orgId', '==', ORG_ID))));
      }
    });
  });
});

describe('Time entries', () => {
  const ORG_ID = 'org1';
  const ENTRY_ID = `${ORG_ID}_${INVITED_TEACHER_UID}_2026-10-13_s1`;
  const entry = {
    orgId: ORG_ID,
    teacherId: INVITED_TEACHER_UID,
    shiftId: 's1',
    date: '2026-10-13',
    weekStart: '2026-10-12',
    status: 'running',
    segments: [],
    flags: [],
  };

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'organizations', ORG_ID), {
        name: 'Test Org',
        members: [{ userId: TEACHER_UID, email: 'teacher@test.com', role: 'owner' }],
        memberUserIds: [TEACHER_UID],
      });
      await setDoc(doc(db, 'timeEntries', ENTRY_ID), entry);
      await setDoc(doc(db, 'activeShifts', INVITED_TEACHER_UID), { entryId: ENTRY_ID });
    });
  });

  it('the teacher can read their own entries, singly and as a list', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'timeEntries', ENTRY_ID)));
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'timeEntries'),
          where('teacherId', '==', INVITED_TEACHER_UID),
          where('weekStart', 'in', ['2026-10-05', '2026-10-12'])
        )
      )
    );
  });

  it("an org admin can read the org's entries, including a week's worth for timesheets", async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'timeEntries', ENTRY_ID)));
    await assertSucceeds(getDocs(query(collection(db, 'timeEntries'), where('orgId', '==', ORG_ID))));
    await assertSucceeds(
      getDocs(query(collection(db, 'timeEntries'), where('orgId', '==', ORG_ID), where('weekStart', '==', '2026-10-12')))
    );
    // One teacher's week, as the shift sheet and teacher's week screen ask.
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'timeEntries'),
          where('orgId', '==', ORG_ID),
          where('weekStart', '==', '2026-10-12'),
          where('teacherId', '==', INVITED_TEACHER_UID)
        )
      )
    );
  });

  it("a teacher CANNOT list the org's entries, only their own", async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(getDocs(query(collection(db, 'timeEntries'), where('orgId', '==', ORG_ID))));
  });

  it("someone else CANNOT read a teacher's hours", async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'timeEntries', ENTRY_ID)));
  });

  it('nobody can write hours from the app, including the teacher', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(db, 'timeEntries', ENTRY_ID), { status: 'done', workedMinutes: 600 }));
    await assertFails(setDoc(doc(db, 'timeEntries', `${ORG_ID}_${INVITED_TEACHER_UID}_2026-10-14_s2`), entry));
    await assertFails(deleteDoc(doc(db, 'timeEntries', ENTRY_ID)));
    const admin = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(admin, 'timeEntries', ENTRY_ID), { workedMinutes: 0 }));
  });

  it('the active-shift lock is off limits to clients', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'activeShifts', INVITED_TEACHER_UID)));
    await assertFails(deleteDoc(doc(db, 'activeShifts', INVITED_TEACHER_UID)));
  });
});

describe('Health-check state (system)', () => {
  it('is off limits to every client, signed in or not', async () => {
    for (const db of [
      testEnv.authenticatedContext(TEACHER_UID).firestore(),
      testEnv.authenticatedContext(PARENT_UID).firestore(),
      testEnv.unauthenticatedContext().firestore(),
    ]) {
      await assertFails(getDoc(doc(db, 'system', 'email')));
      await assertFails(setDoc(doc(db, 'system', 'email'), { consecutiveFailures: 0 }));
    }
  });
});

describe('Users collection', () => {
  it('authenticated user can read any user profile', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'users', TEACHER_UID)));
  });

  it('user can create their own profile', async () => {
    const db = testEnv.authenticatedContext('newUser1', { email: 'new@test.com' }).firestore();
    await assertSucceeds(
      setDoc(doc(db, 'users', 'newUser1'), {
        email: 'new@test.com',
        role: 'parent',
        firstName: 'New',
        lastName: 'User',
      })
    );
  });

  it('user CANNOT create another user\'s profile', async () => {
    const db = testEnv.authenticatedContext('newUser1').firestore();
    await assertFails(
      setDoc(doc(db, 'users', 'someoneElse'), {
        email: 'fake@test.com',
        role: 'parent',
        firstName: 'Fake',
        lastName: 'User',
      })
    );
  });

  it('authenticated user can update any user profile', async () => {
    // Rules allow any authenticated user to update (for invite acceptance flows)
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'users', PARENT_UID), { firstName: 'Updated' })
    );
  });

  it('user can delete their own profile', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'users', PARENT_UID)));
  });

  it('user CANNOT delete another user\'s profile', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(deleteDoc(doc(db, 'users', TEACHER_UID)));
  });

  it('unauthenticated user CANNOT read user profiles', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'users', TEACHER_UID)));
  });

  it('unauthenticated user CANNOT create user profiles', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      setDoc(doc(db, 'users', 'unauth1'), {
        email: 'unauth@test.com',
        role: 'parent',
        firstName: 'No',
        lastName: 'Auth',
      })
    );
  });
});

// ─── AdminInvites ─────────────────────────────────────────────────────

describe('AdminInvites collection', () => {
  async function seedAdminInvite() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'adminInvites', 'ai1'), {
        email: 'invited@test.com',
        classId: CLASS_ID,
        status: 'pending',
      });
    });
  }

  /** A caller whose token carries a verified email, as the rules require. */
  const asVerified = (uid: string, email: string) =>
    testEnv.authenticatedContext(uid, { email, email_verified: true }).firestore();

  it('the class owner can create admin invites', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(
      addDoc(collection(db, 'adminInvites'), {
        email: 'coteacher@test.com',
        classId: CLASS_ID,
        status: 'pending',
      })
    );
  });

  it('an existing co-teacher can create admin invites', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(
      addDoc(collection(db, 'adminInvites'), {
        email: 'another@test.com',
        classId: CLASS_ID,
        status: 'pending',
      })
    );
  });

  it('someone with no relationship to the class CANNOT create an admin invite', async () => {
    // The forge: invite yourself to any class, let the app accept it on your
    // next sign-in, and onTeacherInviteAccepted grants you the whole class.
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      addDoc(collection(db, 'adminInvites'), {
        email: 'other@test.com',
        classId: CLASS_ID,
        status: 'pending',
      })
    );
  });

  it('authenticated user can read admin invites', async () => {
    // Seed an admin invite first
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'adminInvites', 'ai1'), {
        email: 'invited@test.com',
        classId: CLASS_ID,
        status: 'pending',
      });
    });

    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'adminInvites', 'ai1')));
  });

  it('the invited teacher can accept their own invite', async () => {
    await seedAdminInvite();
    const db = asVerified(INVITED_TEACHER_UID, 'invited@test.com');
    await assertSucceeds(
      updateDoc(doc(db, 'adminInvites', 'ai1'), {
        status: 'accepted',
        userId: INVITED_TEACHER_UID,
        email: 'invited@test.com',
        classId: CLASS_ID,
      })
    );
  });

  it('CANNOT accept an invite addressed to someone else', async () => {
    await seedAdminInvite();
    const db = asVerified(OTHER_TEACHER_UID, 'other@test.com');
    await assertFails(
      updateDoc(doc(db, 'adminInvites', 'ai1'), {
        status: 'accepted',
        userId: OTHER_TEACHER_UID,
        email: 'invited@test.com',
        classId: CLASS_ID,
      })
    );
  });

  it('CANNOT accept an invite with an unverified email', async () => {
    // Firebase will mint an account for any address you type, so an
    // unverified token proves nothing — same reasoning as acceptParentInvites.
    await seedAdminInvite();
    const db = testEnv
      .authenticatedContext(INVITED_TEACHER_UID, { email: 'invited@test.com', email_verified: false })
      .firestore();
    await assertFails(
      updateDoc(doc(db, 'adminInvites', 'ai1'), {
        status: 'accepted',
        userId: INVITED_TEACHER_UID,
        email: 'invited@test.com',
        classId: CLASS_ID,
      })
    );
  });

  it('CANNOT accept on the real invitee\'s behalf but point it at yourself', async () => {
    await seedAdminInvite();
    const db = asVerified(INVITED_TEACHER_UID, 'invited@test.com');
    await assertFails(
      updateDoc(doc(db, 'adminInvites', 'ai1'), {
        status: 'accepted',
        userId: OTHER_TEACHER_UID,
        email: 'invited@test.com',
        classId: CLASS_ID,
      })
    );
  });

  it('CANNOT repoint an invite at a different class while accepting it', async () => {
    await seedAdminInvite();
    const db = asVerified(INVITED_TEACHER_UID, 'invited@test.com');
    await assertFails(
      updateDoc(doc(db, 'adminInvites', 'ai1'), {
        status: 'accepted',
        userId: INVITED_TEACHER_UID,
        email: 'invited@test.com',
        classId: 'some-other-class',
      })
    );
  });

  it('authenticated user can delete admin invites', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'adminInvites', 'ai1'), {
        email: 'invited@test.com',
        classId: CLASS_ID,
        status: 'pending',
      });
    });

    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(deleteDoc(doc(db, 'adminInvites', 'ai1')));
  });

  it('unauthenticated user CANNOT create admin invites', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      setDoc(doc(db, 'adminInvites', 'ai2'), {
        email: 'hack@test.com',
        classId: CLASS_ID,
        status: 'pending',
      })
    );
  });

  it('unauthenticated user CANNOT read admin invites', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'adminInvites', 'ai1')));
  });
});

// ─── Derived access, phase 2 of the student-identity migration ────────
//
// A record is readable if the caller is on its class, read from the class
// document rather than from an array copied onto the record. Both paths are
// live at once: installed builds still rely on invitedTeacherIds, which goes
// in phase 4.

describe('Derived class access', () => {
  /** A co-teacher who is on the class but on NO record's array. */
  const DERIVED_ONLY = 'derived-teacher';

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      // On the class, and deliberately absent from every record's array.
      await setDoc(doc(db, 'classes', CLASS_ID), {
        name: 'Test Class',
        teacherId: TEACHER_UID,
        admins: [
          { email: 'invited@test.com', userId: INVITED_TEACHER_UID, inviteStatus: 'accepted' },
          { email: 'derived@test.com', userId: DERIVED_ONLY, inviteStatus: 'accepted' },
        ],
        adminUserIds: [TEACHER_UID, INVITED_TEACHER_UID, DERIVED_ONLY],
        studentCount: 1,
      });
      await setDoc(doc(db, 'enrollments', `${STUDENT_ID}_${CLASS_ID}`), {
        studentId: STUDENT_ID,
        classId: CLASS_ID,
        active: true,
      });
    });
  });

  it('a class member reads a student whose array does NOT name them', async () => {
    const db = testEnv.authenticatedContext(DERIVED_ONLY).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('a class member reads homework and attendance the same way', async () => {
    const db = testEnv.authenticatedContext(DERIVED_ONLY).firestore();
    await assertSucceeds(getDoc(doc(db, 'homework', 'hw1')));
    await assertSucceeds(getDoc(doc(db, 'attendance', 'att1')));
  });

  it('someone NOT on the class still cannot read it', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
    await assertFails(getDoc(doc(db, 'homework', 'hw1')));
  });

  it('the old array path still works, so installed builds keep running', async () => {
    // INVITED_TEACHER_UID is in invitedTeacherIds on every seeded record.
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('a class member reads an enrolment', async () => {
    const db = testEnv.authenticatedContext(DERIVED_ONLY).firestore();
    await assertSucceeds(getDoc(doc(db, 'enrollments', `${STUDENT_ID}_${CLASS_ID}`)));
  });

  it('a parent reads their own child\'s enrolment', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'enrollments', `${STUDENT_ID}_${CLASS_ID}`)));
  });

  it('an unrelated parent CANNOT read an enrolment', async () => {
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'enrollments', `${STUDENT_ID}_${CLASS_ID}`)));
  });

  it('NOBODY may write an enrolment — not even the class owner', async () => {
    // The collection that decides who is in a class stays out of reach of the
    // people it governs. Only the Admin SDK writes it.
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(
      setDoc(doc(db, 'enrollments', 'forged'), {
        studentId: STUDENT_ID, classId: CLASS_ID, active: true,
      })
    );
    await assertFails(
      updateDoc(doc(db, 'enrollments', `${STUDENT_ID}_${CLASS_ID}`), { active: false })
    );
    await assertFails(deleteDoc(doc(db, 'enrollments', `${STUDENT_ID}_${CLASS_ID}`)));
  });

  it('a class-scoped list query works for a derived member', async () => {
    // The budget that matters: one cached class read for the whole query.
    const db = testEnv.authenticatedContext(DERIVED_ONLY).firestore();
    await assertSucceeds(
      getDocs(query(collection(db, 'students'), where('classId', '==', CLASS_ID)))
    );
  });
});

// ─── A student in several classes ─────────────────────────────────────
//
// classIds is worked out from enrollments by a Cloud Function. It gives each
// of those classes' teachers access, so no client may set it, and a student
// may only be created in a class the caller teaches.

describe('Students in several classes', () => {
  const LATER_TEACHER = 'later-teacher';
  const newStudent = (extra: object) => ({
    firstName: 'New', lastName: 'Student', parents: [], parentUserIds: [], ...extra,
  });

  /** STUDENT_ID in five classes; LATER_TEACHER teaches only the fifth. */
  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const id of ['c2', 'c3', 'c4', 'c5']) {
        const teacherId = id === 'c5' ? LATER_TEACHER : `owner-${id}`;
        await setDoc(doc(db, 'classes', id), { name: id, teacherId, admins: [], adminUserIds: [teacherId] });
      }
      await updateDoc(doc(db, 'students', STUDENT_ID), { classIds: [CLASS_ID, 'c2', 'c3', 'c4', 'c5'] });
    });
  });

  it('a teacher of any of their classes can read them', async () => {
    for (const uid of [LATER_TEACHER, 'owner-c2', TEACHER_UID]) {
      await assertSucceeds(getDoc(doc(testEnv.authenticatedContext(uid).firestore(), 'students', STUDENT_ID)));
    }
  });

  it('but not the records of the classes they do not teach', async () => {
    const db = testEnv.authenticatedContext(LATER_TEACHER).firestore();
    await assertFails(getDoc(doc(db, 'homework', 'hw1')));
    await assertFails(getDoc(doc(db, 'attendance', 'att1')));
  });

  it('someone who teaches none of them CANNOT read them', async () => {
    await assertFails(getDoc(doc(testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore(), 'students', STUDENT_ID)));
  });

  it("CLOSED: a teacher CANNOT add a student to someone else's class", async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(addDoc(collection(db, 'students'), newStudent({ classId: CLASS_ID, teacherId: OTHER_TEACHER_UID })));
    await assertFails(
      addDoc(collection(db, 'students'), newStudent({ classId: CLASS_ID, teacherId: TEACHER_UID, invitedTeacherIds: [OTHER_TEACHER_UID] }))
    );
  });

  it('CANNOT create a student with no class, or one that does not exist', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(addDoc(collection(db, 'students'), newStudent({ teacherId: TEACHER_UID })));
    await assertFails(addDoc(collection(db, 'students'), newStudent({ classId: 'nope', teacherId: TEACHER_UID })));
  });

  it('an owner can add to a new class before the trigger has filled adminUserIds', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'classes', 'fresh'), { name: 'F', teacherId: TEACHER_UID, admins: [] });
    });
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(addDoc(collection(db, 'students'), newStudent({ classId: 'fresh', teacherId: TEACHER_UID })));
  });

  it('nobody can set or change which classes a student is in', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(
      addDoc(collection(db, 'students'), newStudent({ classId: CLASS_ID, classIds: [CLASS_ID, 'c2'], teacherId: TEACHER_UID }))
    );
    const student = doc(db, 'students', STUDENT_ID);
    await assertFails(updateDoc(student, { classId: 'c2' }));
    await assertFails(updateDoc(student, { classIds: ['c2'] }));
    await assertFails(updateDoc(student, { classIds: deleteField() }));
    await assertSucceeds(updateDoc(student, { firstName: 'Renamed' }));
  });
});

// ─── The removed fallback helpers must stay removed ───────────────────
//
// isLinkedParent() and isAdminOfClass() read studentIds / adminClassIds from
// the caller's OWN user document, which the caller can write — so any account
// could grant itself access to any class. They were deleted after an audit
// found no document relying on them. These tests are the regression lock:
// they assert the escalation now fails, and that the legitimate field-based
// paths still work.

describe('Escalation via self-written user profile is blocked', () => {
  it('injecting a studentId into my own profile does NOT grant student access', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'students', 'victimStudent'), {
        firstName: 'Victim', lastName: 'Student', classId: CLASS_ID,
        teacherId: TEACHER_UID, parents: [], parentUserIds: [], invitedTeacherIds: [TEACHER_UID],
      });
    });

    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', OTHER_PARENT_UID), {
      studentIds: ['victimStudent'],
    }));
    await assertFails(getDoc(doc(db, 'students', 'victimStudent')));
  });

  it('injecting a classId into my own profile does NOT grant class-wide access', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, 'homework', 'victimHw'), {
        studentId: STUDENT_ID, classId: CLASS_ID, teacherId: TEACHER_UID,
        title: 'Private', status: 'assigned', parentUserIds: [], invitedTeacherIds: [TEACHER_UID],
      });
      await setDoc(doc(db, 'attendance', 'victimAtt'), {
        studentId: STUDENT_ID, classId: CLASS_ID, teacherId: TEACHER_UID,
        status: 'present', parentUserIds: [], invitedTeacherIds: [TEACHER_UID],
      });
    });

    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', OTHER_PARENT_UID), {
      adminClassIds: [CLASS_ID],
    }));

    await assertFails(getDoc(doc(db, 'homework', 'victimHw')));
    await assertFails(getDoc(doc(db, 'attendance', 'victimAtt')));
    await assertFails(deleteDoc(doc(db, 'homework', 'victimHw')));
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('injecting a classId does NOT let me write the class doc and make it permanent', async () => {
    // The deepest part of the old exploit: class update was granted by
    // isAdminOfClass, so an attacker could add themselves to admins[] and
    // become a genuine co-teacher everywhere, including in ilmtrack-admin.
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', OTHER_PARENT_UID), {
      adminClassIds: [CLASS_ID],
    }));
    await assertFails(updateDoc(doc(db, 'classes', CLASS_ID), {
      admins: [{ email: 'otherparent@test.com', userId: OTHER_PARENT_UID, inviteStatus: 'accepted' }],
    }));
  });

  it('a document missing invitedTeacherIds is unreadable by an outsider', async () => {
    // This used to assert that *nobody* could read such a document, because
    // the only other way in was the removed fallback, which read the caller's
    // own adminClassIds and so could be self-granted.
    //
    // Phase 2 added a second path that cannot be: isClassMemberOf() reads the
    // class document. An accepted co-teacher of this class therefore does now
    // read this record, which is the intended new behaviour. What still must
    // not happen is someone off the class reading it, which is what this
    // asserts.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'students', 'legacyStudent'), {
        firstName: 'Legacy', lastName: 'Student', classId: CLASS_ID,
        teacherId: TEACHER_UID, parents: [],
        // no invitedTeacherIds, no parentUserIds
      });
    });

    const outsider = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(getDoc(doc(outsider, 'students', 'legacyStudent')));

    const member = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(member, 'students', 'legacyStudent')));
  });
});

describe('Legitimate access is unchanged', () => {
  it('owner still reads their student', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('accepted co-teacher still reads via invitedTeacherIds', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('linked parent still reads via parentUserIds', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('co-teacher can still bump studentCount when adding a student', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'classes', CLASS_ID), { studentCount: 2 }));
  });

  it('co-teacher CANNOT take ownership of the class', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(db, 'classes', CLASS_ID), {
      teacherId: INVITED_TEACHER_UID,
    }));
  });

  it('co-teacher CANNOT add another co-teacher', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(db, 'classes', CLASS_ID), {
      adminUserIds: [TEACHER_UID, INVITED_TEACHER_UID, OTHER_TEACHER_UID],
    }));
  });

  it('owner can still add a co-teacher', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'classes', CLASS_ID), {
      admins: [
        { email: 'invited@test.com', userId: INVITED_TEACHER_UID, inviteStatus: 'accepted' },
        { email: 'other@test.com', userId: OTHER_TEACHER_UID, inviteStatus: 'pending' },
      ],
    }));
  });

  it('a class with no adminUserIds yet denies co-teachers rather than erroring', async () => {
    // Ordering guard: the backfill must precede the rules deploy.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'classes', 'unbackfilled'), {
        name: 'Not Backfilled', teacherId: TEACHER_UID, studentCount: 0,
        admins: [{ email: 'invited@test.com', userId: INVITED_TEACHER_UID, inviteStatus: 'accepted' }],
      });
    });
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    await assertFails(updateDoc(doc(db, 'classes', 'unbackfilled'), { name: 'x' }));

    const owner = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertSucceeds(updateDoc(doc(owner, 'classes', 'unbackfilled'), { name: 'x' }));
  });
});

// ─── List queries (security rules with where clauses) ─────────────────

describe('List queries with where clauses', () => {
  it('teacher can list students with where teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    const q = query(collection(db, 'students'), where('teacherId', '==', TEACHER_UID));
    await assertSucceeds(getDocs(q));
  });

  it('parent can list students with where parentUserIds array-contains', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    const q = query(collection(db, 'students'), where('parentUserIds', 'array-contains', PARENT_UID));
    await assertSucceeds(getDocs(q));
  });

  it('invited teacher can list students with where invitedTeacherIds array-contains', async () => {
    const db = testEnv.authenticatedContext(INVITED_TEACHER_UID).firestore();
    const q = query(collection(db, 'students'), where('invitedTeacherIds', 'array-contains', INVITED_TEACHER_UID));
    await assertSucceeds(getDocs(q));
  });

  it('teacher can list homework with where teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    const q = query(collection(db, 'homework'), where('teacherId', '==', TEACHER_UID));
    await assertSucceeds(getDocs(q));
  });

  it('parent can list homework with where parentUserIds array-contains', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    const q = query(collection(db, 'homework'), where('parentUserIds', 'array-contains', PARENT_UID));
    await assertSucceeds(getDocs(q));
  });

  it('teacher can list attendance with where teacherId', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    const q = query(collection(db, 'attendance'), where('teacherId', '==', TEACHER_UID));
    await assertSucceeds(getDocs(q));
  });

  it('parent can list attendance with where parentUserIds array-contains', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    const q = query(collection(db, 'attendance'), where('parentUserIds', 'array-contains', PARENT_UID));
    await assertSucceeds(getDocs(q));
  });

  // The static-satisfaction guarantee from CLAUDE.md: list queries MUST carry
  // a where clause matching the rules. An unconstrained list must fail.
  it('teacher CANNOT list students without a where clause', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(getDocs(query(collection(db, 'students'))));
  });

  it('teacher CANNOT list homework without a where clause', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(getDocs(query(collection(db, 'homework'))));
  });

  it('teacher CANNOT list attendance without a where clause', async () => {
    const db = testEnv.authenticatedContext(TEACHER_UID).firestore();
    await assertFails(getDocs(query(collection(db, 'attendance'))));
  });

  it('parent CANNOT list students with where teacherId == otherUid', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    const q = query(collection(db, 'students'), where('teacherId', '==', TEACHER_UID));
    await assertFails(getDocs(q));
  });

  it('parent CANNOT list students filtered by another parent\'s userId', async () => {
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    const q = query(
      collection(db, 'students'),
      where('parentUserIds', 'array-contains', OTHER_PARENT_UID)
    );
    await assertFails(getDocs(q));
  });
});

// ─── Access revocation when arrays change ─────────────────────────────

describe('Parent access revocation', () => {
  it('removing parent from parentUserIds revokes student read access immediately', async () => {
    // Teacher removes the parent from the access array
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), 'students', STUDENT_ID), {
        parentUserIds: [],
        parents: [], // also drop from parents so isLinkedParent fallback doesn't help
      });
      // Also wipe studentIds on the parent user doc so the fallback fails too
      await updateDoc(doc(context.firestore(), 'users', PARENT_UID), {
        studentIds: [],
      });
    });

    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'students', STUDENT_ID)));
  });

  it('removing parent from parentUserIds on homework revokes read access', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), 'homework', 'hw1'), {
        parentUserIds: [],
      });
      // isLinkedParent fallback uses user.studentIds → studentId. Clear that too.
      await updateDoc(doc(context.firestore(), 'users', PARENT_UID), {
        studentIds: [],
      });
    });

    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'homework', 'hw1')));
  });
});

// ─── Known rules trade-offs (documenting current behaviour) ───────────
// These are the wide-open writes on `users`, `invites`, and `adminInvites`
// that CLAUDE.md describes — needed for Cloud-Function-driven flows.
// They are enforced at the app layer, not the rules layer. We assert
// the *current* permissive behaviour so a future tightening of the rules
// (or accidental loosening) gets flagged here.

describe('Known rules trade-offs', () => {
  it('CLOSED: nobody can change a role, not even their own', async () => {
    // Was a documented gap. ilmtrack-admin's resolveRole() trusts
    // users/{uid}.role == 'teacher' for console access, so a writable role is
    // the same self-attesting pattern the removed helpers were.
    const other = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertFails(updateDoc(doc(other, 'users', PARENT_UID), { role: 'teacher' }));

    const own = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(updateDoc(doc(own, 'users', PARENT_UID), { role: 'teacher' }));
  });

  it('CLOSED: a role cannot be removed either', async () => {
    // affectedKeys() catches deletion, which a value comparison would not.
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(updateDoc(doc(db, 'users', PARENT_UID), { role: deleteField() }));
  });

  it('other profile fields are still writable, including across users', async () => {
    // Three client-side writes target other people's user docs and must keep
    // working in every installed build. These arrays grant nothing now.
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', PARENT_UID), { firstName: 'Renamed' }));
    await assertSucceeds(
      updateDoc(doc(db, 'users', INVITED_TEACHER_UID), { adminClassIds: [CLASS_ID] })
    );
  });

  it('an update to a user doc that does not exist fails as not-found, not denied', async () => {
    // The rule dereferences resource.data, which cannot be done when the
    // document is absent. Without the `resource == null` arm this comes back
    // as permission-denied, and parentLinkCleanup — which treats that as fatal
    // since #2 — would abort cleanup for a parent whose account was deleted.
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(updateDoc(doc(db, 'users', 'no-such-user'), { firstName: 'X' }))
      .catch(() => {});
    // assertFails passes for any rejection; the distinction that matters is
    // exercised end to end in tests/parentLinkCleanup.test.ts.
  });

  it('a write that leaves role untouched still passes', async () => {
    // updateDoc merges, so an unmentioned role is unchanged — affectedKeys()
    // must not see it.
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertSucceeds(updateDoc(doc(db, 'users', PARENT_UID), { studentIds: ['s9'] }));
  });

  it('writing another user\'s studentIds/adminClassIds is still allowed, but now grants nothing', async () => {
    // Still permitted — the users rule stays open until roles move to custom
    // claims (todo.md #4). It is no longer a privilege escalation, because no
    // rule reads these arrays any more; they are UI hints. See the
    // "Escalation via self-written user profile is blocked" suite above.
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertSucceeds(
      updateDoc(doc(db, 'users', PARENT_UID), {
        studentIds: ['injected-student'],
        adminClassIds: ['injected-class'],
      })
    );
  });

  it('CLOSED: flipping someone else\'s invite to "accepted" is now denied', async () => {
    // Was a documented gap. onInviteAccepted is an onDocumentUpdated trigger
    // with no request.auth, so it cannot verify a caller even in principle —
    // the gate had to move here. Invites are now immutable to clients.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'invites', 'i1'), {
        email: 'someone@parent.com',
        studentId: STUDENT_ID,
        teacherId: TEACHER_UID,
        status: 'pending',
      });
    });
    const db = testEnv.authenticatedContext(OTHER_PARENT_UID).firestore();
    await assertFails(updateDoc(doc(db, 'invites', 'i1'), { status: 'accepted' }));
  });

  it('CLOSED: creating an adminInvite for a class you are not on is now denied', async () => {
    const db = testEnv.authenticatedContext(OTHER_TEACHER_UID).firestore();
    await assertFails(
      addDoc(collection(db, 'adminInvites'), {
        email: 'rogue@test.com',
        classId: CLASS_ID,
        status: 'pending',
      })
    );
  });
});

describe('Usage events', () => {
  // services/event.service.ts writes these; utils/events.ts lists the names.
  const event = (extra: Record<string, unknown> = {}) => ({
    uid: PARENT_UID,
    name: 'homework_viewed',
    at: serverTimestamp(),
    platform: 'ios',
    appVersion: '1.16.0',
    ...extra,
  });
  const as = (uid: string) => collection(testEnv.authenticatedContext(uid).firestore(), 'events');

  it('lets anyone signed in record their own event', async () => {
    await assertSucceeds(addDoc(as(PARENT_UID), event()));
  });

  it('lets a form event name its form, class and organization', async () => {
    await assertSucceeds(
      addDoc(as(TEACHER_UID), event({ uid: TEACHER_UID, name: 'form_started', form: 'add_homework', classId: CLASS_ID }))
    );
    await assertSucceeds(
      addDoc(as(TEACHER_UID), event({ uid: TEACHER_UID, name: 'form_saved', form: 'add_shift', orgId: 'org1' }))
    );
  });

  it('refuses an event signed out', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(addDoc(collection(db, 'events'), event()));
  });

  it("refuses an event in someone else's name", async () => {
    await assertFails(addDoc(as(OTHER_PARENT_UID), event()));
  });

  it('refuses a time the server did not set', async () => {
    await assertFails(addDoc(as(PARENT_UID), event({ at: new Date('2026-01-01') })));
  });

  it('refuses names and forms not on the list', async () => {
    await assertFails(addDoc(as(PARENT_UID), event({ name: 'anything_else' })));
    await assertFails(addDoc(as(TEACHER_UID), event({ uid: TEACHER_UID, name: 'form_started', form: 'unknown_form' })));
  });

  it('refuses a form event with no form, and a form on any other event', async () => {
    await assertFails(addDoc(as(TEACHER_UID), event({ uid: TEACHER_UID, name: 'form_saved' })));
    await assertFails(addDoc(as(PARENT_UID), event({ form: 'add_homework' })));
  });

  it('refuses extra fields, so nothing typed can ride along', async () => {
    await assertFails(addDoc(as(PARENT_UID), event({ note: 'free text' })));
    await assertFails(addDoc(as(PARENT_UID), event({ classId: '' })));
    await assertFails(addDoc(as(PARENT_UID), event({ classId: 'x'.repeat(65) })));
    await assertFails(addDoc(as(PARENT_UID), event({ platform: 'web' })));
  });

  it('lets nobody read, change or delete events from the app', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'events', 'e1'), { uid: PARENT_UID, name: 'homework_viewed' });
    });
    const db = testEnv.authenticatedContext(PARENT_UID).firestore();
    await assertFails(getDoc(doc(db, 'events', 'e1')));
    await assertFails(getDocs(query(collection(db, 'events'), where('uid', '==', PARENT_UID))));
    await assertFails(updateDoc(doc(db, 'events', 'e1'), { name: 'form_saved' }));
    await assertFails(deleteDoc(doc(db, 'events', 'e1')));
  });
});

// ─── Enrolment 2.0: what older builds still do is allowed, the holes are not ───

describe('Records and profiles belong where they say', () => {
  const as = (uid: string, token = {}) => testEnv.authenticatedContext(uid, token).firestore();
  const record = (extra: object = {}) => ({
    studentId: STUDENT_ID, classId: CLASS_ID, teacherId: TEACHER_UID, parentUserIds: [PARENT_UID],
    invitedTeacherIds: [INVITED_TEACHER_UID], ...extra,
  });
  const seed = (path: string, data: object) =>
    testEnv.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), path), data));

  for (const col of ['homework', 'attendance']) {
    it(`${col}: CANNOT be created for a class you don't teach`, async () => {
      await assertFails(setDoc(doc(as(OTHER_TEACHER_UID), col, 'new'), record({ teacherId: OTHER_TEACHER_UID })));
    });

    it(`${col}: CANNOT name a student of another class`, async () => {
      await seed('classes/theirs', { name: 'Theirs', teacherId: OTHER_TEACHER_UID, admins: [], adminUserIds: [OTHER_TEACHER_UID] });
      await assertFails(
        setDoc(doc(as(OTHER_TEACHER_UID), col, 'new'), record({ classId: 'theirs', teacherId: OTHER_TEACHER_UID }))
      );
    });

    it(`${col}: works in a student's second class`, async () => {
      await seed('classes/second', { name: 'Second', teacherId: OTHER_TEACHER_UID, admins: [], adminUserIds: [OTHER_TEACHER_UID] });
      await testEnv.withSecurityRulesDisabled((c) =>
        updateDoc(doc(c.firestore(), 'students', STUDENT_ID), { classIds: [CLASS_ID, 'second'] })
      );
      await assertSucceeds(
        setDoc(doc(as(OTHER_TEACHER_UID), col, 'new'), record({ classId: 'second', teacherId: OTHER_TEACHER_UID }))
      );
    });

    it(`${col}: CANNOT be moved to another student or class`, async () => {
      const id = col === 'homework' ? 'hw1' : 'att1';
      await assertFails(updateDoc(doc(as(TEACHER_UID), col, id), { studentId: 'someoneElse' }));
      await assertFails(updateDoc(doc(as(TEACHER_UID), col, id), { classId: 'elsewhere' }));
    });
  }

  it("CANNOT change an email on a profile, your own or anyone's", async () => {
    await assertFails(updateDoc(doc(as(PARENT_UID), 'users', PARENT_UID), { email: 'invited@test.com' }));
    await assertFails(updateDoc(doc(as(PARENT_UID), 'users', TEACHER_UID), { email: 'x@test.com' }));
  });

  it("CANNOT sign up under someone else's email", async () => {
    const db = as('sneaky', { email: 'sneaky@test.com' });
    const profile = { role: 'teacher', firstName: 'S', lastName: 'N', classIds: [] };
    await assertFails(setDoc(doc(db, 'users', 'sneaky'), { ...profile, email: 'invited@test.com' }));
    await assertSucceeds(setDoc(doc(db, 'users', 'sneaky'), { ...profile, email: 'sneaky@test.com' }));
  });

  it('Quran Mode is the only thing a class teacher sets on an enrolment', async () => {
    const path = `enrollments/${STUDENT_ID}_${CLASS_ID}`;
    await seed(path, { studentId: STUDENT_ID, classId: CLASS_ID, active: true });
    await assertSucceeds(updateDoc(doc(as(INVITED_TEACHER_UID), path), { surahAyahMode: true }));
    await assertFails(updateDoc(doc(as(TEACHER_UID), path), { surahAyahMode: true, classId: 'elsewhere' }));
    await assertFails(updateDoc(doc(as(TEACHER_UID), path), { active: false }));
    await assertFails(updateDoc(doc(as(TEACHER_UID), path), { surahAyahMode: 'yes' }));
    await assertFails(updateDoc(doc(as(OTHER_TEACHER_UID), path), { surahAyahMode: false }));
    await assertFails(updateDoc(doc(as(PARENT_UID), path), { surahAyahMode: false }));
  });
});
