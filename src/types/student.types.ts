import { Timestamp } from 'firebase/firestore';

export type InviteStatus = 'pending' | 'sent' | 'accepted';

export interface Parent {
  firstName: string;
  lastName: string;
  email: string;
  userId?: string;
  inviteStatus: InviteStatus;
  inviteSentAt?: Timestamp;
}

export interface Student {
  id: string;
  firstName: string;
  lastName: string;
  /** The first of `classIds`. Use the class the screen is on, not this, to ask about records. */
  classId: string;
  /** Every class they're in. Set from enrollments by a Cloud Function; missing on older students. */
  classIds?: string[];
  teacherId: string;
  parents: Parent[];
  parentUserIds?: string[];
  invitedTeacherIds?: string[];
  surahAyahMode?: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface CreateStudentData {
  firstName: string;
  lastName: string;
  parents: Omit<Parent, 'userId' | 'inviteStatus' | 'inviteSentAt'>[];
}

export interface UpdateStudentData {
  firstName?: string;
  lastName?: string;
  parents?: Parent[];
}
