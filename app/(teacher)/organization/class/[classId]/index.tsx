import React, { useCallback, useState } from 'react';
import { StyleSheet } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppSnackbar, HeaderMenu, PickRow, SearchList, headerButtons } from '../../../../../src/components/common';
import { getClass } from '../../../../../src/services/class.service';
import { getClassRoster, type RosterStudent } from '../../../../../src/services/organization.service';
import type { Class } from '../../../../../src/types';
import { colors } from '../../../../../src/constants/theme';

/**
 * One of the school's classes, for its admins: who is in it (tap someone for
 * their page), and Edit Class in the ⋮ menu.
 */
export default function OrganizationClassScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const [cls, setCls] = useState<Class | null>(null);
  const [students, setStudents] = useState<RosterStudent[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Again on return: Edit Class may have renamed it.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      Promise.all([getClass(classId), getClassRoster(classId)])
        .then(([found, roster]) => {
          if (!current) return;
          setCls(found);
          setStudents(roster);
        })
        .catch((err) => {
          console.error('Error loading the class:', err);
          if (!current) return;
          setStudents((shown) => shown ?? []);
          setError("Couldn't load this class. Please try again.");
        });
      return () => {
        current = false;
      };
    }, [classId])
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: cls?.name ?? 'Class',
          ...headerButtons({
            right: () => (
              <HeaderMenu
                label="Class options"
                items={[
                  {
                    title: 'Edit Class',
                    icon: 'pencil',
                    onPress: () => router.push(`/(teacher)/organization/class/${classId}/edit`),
                  },
                ]}
              />
            ),
          }),
        }}
      />
      <SafeAreaView style={styles.container} edges={[]}>
        <SearchList
          items={students}
          keyOf={(s) => s.id}
          textOf={(s) => `${s.firstName} ${s.lastName}`}
          placeholder={students ? `Search ${students.length} students...` : 'Search students...'}
          empty="No students in this class yet."
          renderItem={(s) => (
            <PickRow
              pick="open"
              title={`${s.lastName}, ${s.firstName}`}
              detail={`${s.parentCount} parent${s.parentCount === 1 ? '' : 's'}`}
              onPress={() => router.push(`/(teacher)/organization/class/${classId}/students/${s.id}`)}
            />
          )}
        />
        <AppSnackbar message={error} onDismiss={() => setError(null)} />
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
