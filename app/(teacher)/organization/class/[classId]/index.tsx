import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { IconButton, Menu, Text } from 'react-native-paper';
import { AppSnackbar, CardNote, CardRow, SectionCard, headerButtons } from '../../../../../src/components/common';
import { getClass } from '../../../../../src/services/class.service';
import { getClassRoster, type RosterStudent } from '../../../../../src/services/organization.service';
import type { Class } from '../../../../../src/types';
import { colors, headerButtonColor, spacing, typography } from '../../../../../src/constants/theme';

/**
 * One of the school's classes, for its admins: who is in it (tap someone for
 * their page), and Edit Class in the ⋮ menu.
 */
export default function OrganizationClassScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const [cls, setCls] = useState<Class | null>(null);
  const [students, setStudents] = useState<RosterStudent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  // A fresh Menu each time it opens, as on the class's own page.
  const [menuKey, setMenuKey] = useState(0);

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
              <Menu
                key={menuKey}
                visible={menuVisible}
                onDismiss={() => setMenuVisible(false)}
                anchor={
                  <IconButton
                    icon="dots-vertical"
                    accessibilityLabel="Class options"
                    iconColor={headerButtonColor}
                    size={24}
                    style={styles.menuButton}
                    onPress={() => {
                      setMenuKey((k) => k + 1);
                      setMenuVisible(true);
                    }}
                  />
                }
              >
                <Menu.Item
                  title="Edit Class"
                  leadingIcon="pencil"
                  onPress={() => {
                    setMenuVisible(false);
                    router.push(`/(teacher)/organization/class/${classId}/edit`);
                  }}
                />
              </Menu>
            ),
          }),
        }}
      />
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <SectionCard title={students ? `Students (${students.length})` : 'Students'}>
          {!students && [0, 1, 2, 3, 4].map((i) => <CardRow key={i} title={null} />)}
          {students?.length === 0 && <CardNote>No students in this class yet</CardNote>}
          {students?.map((s) => (
            <CardRow
              key={s.id}
              title={`${s.lastName}, ${s.firstName}`}
              right={
                <Text variant={typography.caption} style={styles.muted}>
                  {s.parentCount} parent{s.parentCount === 1 ? '' : 's'}
                </Text>
              }
              onPress={() => router.push(`/(teacher)/organization/class/${classId}/students/${s.id}`)}
            />
          ))}
        </SectionCard>
      </ScrollView>
      <AppSnackbar message={error} onDismiss={() => setError(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    padding: spacing.lg,
  },
  menuButton: {
    margin: 0,
  },
  muted: {
    color: colors.textSecondary,
  },
});
