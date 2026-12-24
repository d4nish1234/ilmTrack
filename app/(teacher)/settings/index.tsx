import React from 'react';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useClasses } from '../../../src/hooks/useClasses';
import { DeleteList, DeleteNote, SettingsScreen } from '../../../src/components/settings/SettingsScreen';

/**
 * A teacher's Settings: the shared screen, warning that deleting removes
 * their classes. A school's classes belong to the school, so while they own
 * one the account can't be deleted; its admin hands it over first
 * (organization/hand-over).
 */
export default function TeacherSettingsScreen() {
  const { user, deleteTeacherAccount } = useAuth();
  const { classes } = useClasses();
  const owned = classes.filter((c) => c.teacherId === user?.uid);
  const coTaught = classes.filter((c) => c.teacherId !== user?.uid);
  const schools = owned.filter((c) => c.orgId).map((c) => c.name);

  return (
    <SettingsScreen
      roleLabel="Teacher"
      helpHref="/(teacher)/settings/help"
      deleteSummary="Permanently delete your account, all your classes, students, and their records. This cannot be undone."
      deleteAccount={deleteTeacherAccount}
      deleteBlocked={
        schools.length > 0
          ? `To delete your account, first ask your school's admin to hand over ${schools.length === 1 ? 'this class' : 'these classes'} to another teacher: ${schools.join(', ')}. That keeps the students' records at the school.`
          : undefined
      }
      deleteDetails={
        <>
          <DeleteList
            heading="The following classes and ALL their data will be permanently deleted:"
            items={owned.map((cls) => ({
              key: cls.id,
              label: `${cls.name} (${cls.studentCount} student${cls.studentCount !== 1 ? 's' : ''})`,
            }))}
          />
          <DeleteList
            heading="You will be removed as co-teacher from:"
            items={coTaught.map((cls) => ({ key: cls.id, label: cls.name }))}
          />
          <DeleteNote warning>This action cannot be undone.</DeleteNote>
        </>
      }
    />
  );
}
