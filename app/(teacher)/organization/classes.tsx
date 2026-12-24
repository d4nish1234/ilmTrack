import React, { useEffect, useState } from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Divider, List, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppSnackbar, LoadingSpinner } from '../../../src/components/common';
import { useOrganizations } from '../../../src/contexts/OrganizationContext';
import { getOrgTeachers, subscribeToOrgClasses } from '../../../src/services/organization.service';
import type { Class } from '../../../src/types';
import { colors, spacing, typography } from '../../../src/constants/theme';

/** Every class at the organization and who teaches it. Tap one to hand it to another teacher or delete it. */
export default function OrganizationClassesScreen() {
  const { selectedOrg } = useOrganizations();
  const orgId = selectedOrg?.id;
  const [classes, setClasses] = useState<Class[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    return subscribeToOrgClasses(orgId, setClasses, (err) => {
      console.error('Error loading organization classes:', err);
      setClasses([]);
      setError("Couldn't load classes. Please try again.");
    });
  }, [orgId]);

  // Names again whenever a class changes hands.
  const owners = [...new Set((classes ?? []).map((c) => c.teacherId))].sort().join(',');
  useEffect(() => {
    if (!orgId || !owners) return;
    let current = true;
    getOrgTeachers(orgId)
      .then((people) => {
        if (current) setNames(Object.fromEntries(people.map((p) => [p.uid, `${p.firstName} ${p.lastName}`.trim()])));
      })
      .catch((err) => {
        console.error('Error loading teachers:', err);
        if (current) setError("Couldn't load teachers' names. Please try again.");
      });
    return () => {
      current = false;
    };
  }, [orgId, owners]);

  if (!classes) return <LoadingSpinner />;

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <FlatList
        data={classes}
        keyExtractor={(c) => c.id}
        ItemSeparatorComponent={Divider}
        ListHeaderComponent={
          classes.length > 0 ? (
            <Text variant={typography.body} style={styles.intro}>
              Tap a class to hand it to another teacher. Its students, homework and attendance stay with it. You can also delete a class there.
            </Text>
          ) : undefined
        }
        renderItem={({ item }) => (
          <List.Item
            title={item.name}
            description={[
              names[item.teacherId] ?? ' ',
              `${item.studentCount} student${item.studentCount === 1 ? '' : 's'}`,
            ].join(' · ')}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push({ pathname: '/(teacher)/organization/hand-over', params: { classId: item.id } })}
          />
        )}
        ListEmptyComponent={
          <Text variant={typography.body} style={styles.intro}>
            No classes yet. Classes are added to your organization by ilmTrack support.
          </Text>
        }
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
  intro: {
    color: colors.textSecondary,
    padding: spacing.lg,
  },
});
