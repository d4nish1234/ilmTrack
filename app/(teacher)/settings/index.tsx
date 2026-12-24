import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { RadioButton } from 'react-native-paper';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useOrganizations } from '../../../src/contexts/OrganizationContext';
import { useClasses } from '../../../src/hooks/useClasses';
import { getOrgTeachers } from '../../../src/services/organization.service';
import type { Class, OrgTeacher } from '../../../src/types';
import { DeleteList, DeleteNote, SettingsScreen } from '../../../src/components/settings/SettingsScreen';

const toItem = (cls: Class) => ({
  key: cls.id,
  label: `${cls.name} (${cls.studentCount} student${cls.studentCount !== 1 ? 's' : ''})`,
});

/**
 * A teacher's Settings: the shared screen, saying what deleting the account
 * does to their classes. Their own are deleted; a school's go to the school's
 * admin. The school's only admin first picks who is admin next. The rules are
 * in closeTeacherAccount (functions/src/classTeachers.ts).
 */
export default function TeacherSettingsScreen() {
  const { user, deleteTeacherAccount } = useAuth();
  const { organizations } = useOrganizations();
  const { classes } = useClasses();
  /** Everyone else at each school they administer; missing until loaded. */
  const [others, setOthers] = useState<Record<string, OrgTeacher[]>>({});
  const [nextAdmins, setNextAdmins] = useState<Record<string, string>>({});

  const uid = user?.uid;
  useEffect(() => {
    let current = true;
    for (const org of organizations) {
      getOrgTeachers(org.id, org.memberUserIds)
        .then((people) => {
          if (current) setOthers((all) => ({ ...all, [org.id]: people.filter((p) => p.uid !== uid) }));
        })
        // Deleting without a choice is then refused by the server, which says why.
        .catch((err) => console.error('Error loading people at the school:', err));
    }
    return () => {
      current = false;
    };
  }, [organizations, uid]);

  const onlyAdminOf = organizations.filter(
    (org) => others[org.id]?.length > 0 && !others[org.id].some((p) => org.memberUserIds.includes(p.uid))
  );
  // Nobody else is at the school, so there is no one to pass its classes to.
  const staysAtSchool = (cls: Class) => !!cls.orgId && others[cls.orgId]?.length !== 0;
  const owned = classes.filter((c) => c.teacherId === uid);
  const coTaught = classes.filter((c) => c.teacherId !== uid);

  return (
    <SettingsScreen
      roleLabel="Teacher"
      helpHref="/(teacher)/settings/help"
      deleteSummary="Permanently delete your account, your own classes, students, and their records. A school's classes stay with the school. This cannot be undone."
      deleteAccount={(password) => deleteTeacherAccount(password, nextAdmins)}
      deleteReady={onlyAdminOf.every((org) => nextAdmins[org.id])}
      deleteDetails={
        <>
          {onlyAdminOf.map((org) => (
            <React.Fragment key={org.id}>
              <DeleteNote>You are the only admin of {org.name}. Who should be its admin next?</DeleteNote>
              <RadioButton.Group
                value={nextAdmins[org.id] ?? ''}
                onValueChange={(next) => setNextAdmins((all) => ({ ...all, [org.id]: next }))}
              >
                {others[org.id].map((p) => (
                  <RadioButton.Item
                    key={p.uid}
                    mode="android"
                    position="leading"
                    label={`${p.firstName} ${p.lastName}`.trim()}
                    labelStyle={styles.name}
                    value={p.uid}
                  />
                ))}
              </RadioButton.Group>
            </React.Fragment>
          ))}
          <DeleteList
            heading="These classes stay at the school, with their students and records. Its admin takes them over:"
            items={owned.filter(staysAtSchool).map(toItem)}
          />
          <DeleteList
            heading="The following classes and ALL their data will be permanently deleted:"
            items={owned.filter((c) => !staysAtSchool(c)).map(toItem)}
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

const styles = StyleSheet.create({
  name: {
    textAlign: 'left',
  },
});
