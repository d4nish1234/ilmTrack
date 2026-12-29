import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppSnackbar, PickRow, SearchList } from '../../../src/components/common';
import { useOrganizations } from '../../../src/contexts/OrganizationContext';
import { getOrgTeachers, subscribeToOrgClasses } from '../../../src/services/organization.service';
import type { Class } from '../../../src/types';
import { colors } from '../../../src/constants/theme';

/** Every class at the organization and who teaches it. Tap one for its students and Edit Class. */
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

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <SearchList
        items={classes}
        keyOf={(c) => c.id}
        textOf={(c) => `${c.name}\n${names[c.teacherId] ?? ''}`}
        placeholder={classes ? `Search ${classes.length} classes...` : 'Search classes...'}
        empty="No classes yet. Classes are added to your organization by ilmTrack support."
        renderItem={(c) => (
          <PickRow
            pick="open"
            title={c.name}
            detail={[names[c.teacherId], `${c.studentCount} student${c.studentCount === 1 ? '' : 's'}`]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => router.push(`/(teacher)/organization/class/${c.id}`)}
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
