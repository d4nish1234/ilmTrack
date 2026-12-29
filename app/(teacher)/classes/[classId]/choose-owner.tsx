import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppSnackbar, LoadingSpinner, PickRow, SearchList } from '../../../../src/components/common';
import { getClass, transferClass } from '../../../../src/services/class.service';
import { getOrgTeachers } from '../../../../src/services/organization.service';
import { useOrganizations } from '../../../../src/contexts/OrganizationContext';
import type { Class } from '../../../../src/types';
import { personText, toPickable, type PickablePerson } from '../../../../src/utils/peoplePicker';
import { serverMessage } from '../../../../src/utils/serverError';
import { colors } from '../../../../src/constants/theme';

/**
 * Class Owner, from Edit Class: everyone at the school, in a SearchList. Tapping
 * someone asks first, then makes them the owner and goes back. For the
 * school's admins; the rules are in transferClass (functions/src/classTeachers.ts).
 */
export default function ChooseOwnerScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const { organizations } = useOrganizations();
  const [cls, setCls] = useState<Class | null>(null);
  const [people, setPeople] = useState<PickablePerson[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const found = await getClass(classId);
      if (!found?.orgId) throw new Error('Not a class of a school');
      const admins = organizations.find((o) => o.id === found.orgId)?.memberUserIds ?? [];
      const all = await getOrgTeachers(found.orgId, admins);
      setCls(found);
      setPeople(all.map(toPickable).sort((a, b) => a.name.localeCompare(b.name)));
    };
    load().catch((err) => {
      console.error('Error loading teachers:', err);
      setPeople([]);
      setError("Couldn't load teachers. Please go back and try again.");
    });
  }, [classId, organizations]);

  if (saving) return <LoadingSpinner message="Changing the owner..." />;

  const makeOwner = async (person: PickablePerson) => {
    setSaving(true);
    try {
      await transferClass(classId, person.uid);
      router.back();
    } catch (err) {
      console.error('Error changing the class owner:', err);
      setError(serverMessage(err, "Couldn't change the owner. Check your connection and try again."));
      setSaving(false);
    }
  };

  const choose = (person: PickablePerson) => {
    if (!cls || person.uid === cls.teacherId) return;
    const previous = people?.find((p) => p.uid === cls.teacherId)?.name ?? 'The current owner';
    Alert.alert(
      `Make ${person.name} the owner?`,
      `${person.name} will own ${cls.name}, with its students, homework and attendance. ${previous} stays as a co-teacher. If they are leaving, remove them under Teacher Access.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Yes, Make Owner', onPress: () => makeOwner(person) },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <SearchList
        items={people}
        keyOf={(p) => p.uid}
        textOf={personText}
        placeholder="Search by name or email..."
        empty="No teachers at this school yet."
        note="Someone missing? Add them under Teacher Access first. They need a teacher account in ilmTrack."
        renderItem={(p) => (
          <PickRow
            pick="one"
            title={p.name}
            detail={p.email}
            selected={p.uid === cls?.teacherId}
            onPress={() => choose(p)}
          />
        )}
      />
      <AppSnackbar message={error} onDismiss={() => setError(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
