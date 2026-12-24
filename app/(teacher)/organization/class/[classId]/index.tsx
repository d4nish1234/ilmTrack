import React, { useCallback, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Card, IconButton, Menu, Text } from 'react-native-paper';
import { AppSnackbar, LoadingSpinner, headerButtons } from '../../../../../src/components/common';
import { getClass } from '../../../../../src/services/class.service';
import { getClassRoster, type RosterStudent } from '../../../../../src/services/organization.service';
import type { Class } from '../../../../../src/types';
import { colors, fontWeight, headerButtonColor, spacing, typography } from '../../../../../src/constants/theme';

/**
 * One of the school's classes, for its admins: who is in it, and Edit Class in
 * the ⋮ menu. Names only: homework and attendance are for the class's teachers.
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
      {!students ? (
        <LoadingSpinner message="Loading class..." />
      ) : (
        <FlatList
          style={styles.container}
          contentContainerStyle={styles.content}
          data={students}
          keyExtractor={(s) => s.id}
          ListHeaderComponent={
            <Text variant={typography.h4} style={styles.heading}>
              Students ({students.length})
            </Text>
          }
          renderItem={({ item }) => (
            <Card style={styles.card}>
              <Card.Content style={styles.row}>
                <Text variant={typography.h4} style={styles.name}>
                  {item.lastName}, {item.firstName}
                </Text>
                <Text variant={typography.caption} style={styles.muted}>
                  {item.parentCount} parent{item.parentCount === 1 ? '' : 's'}
                </Text>
              </Card.Content>
            </Card>
          )}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text variant={typography.body} style={styles.muted}>
                No students in this class yet
              </Text>
            </View>
          }
        />
      )}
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
  heading: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.md,
  },
  card: {
    marginBottom: spacing.md,
    backgroundColor: colors.card,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
  },
  name: {
    flexShrink: 1,
    fontWeight: fontWeight.semibold,
  },
  muted: {
    color: colors.textSecondary,
  },
  empty: {
    alignItems: 'center',
    padding: spacing.xl,
  },
});
