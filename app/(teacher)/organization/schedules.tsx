import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useOrganizations } from '../../../src/contexts/OrganizationContext';
import { subscribeToScheduleTemplates, subscribeToTimekeeping } from '../../../src/services/timekeeping.service';
import { AppSnackbar, CardAddRow, CardNote, CardRow, LoadingSpinner, SectionCard } from '../../../src/components/common';
import type { ScheduleTemplate, TimekeepingSettings } from '../../../src/types';
import { hasEnded, templateDescription, templateTitle } from '../../../src/utils/scheduleTemplates';
import { todayIn } from '../../../src/utils/timekeeping';
import { colors, spacing, typography } from '../../../src/constants/theme';

/**
 * The organization's schedule templates: current and upcoming ones, Add
 * schedule, and ended ones folded away. Opened from the Timekeeping screen.
 */
export default function SchedulesScreen() {
  const { selectedOrg } = useOrganizations();
  const orgId = selectedOrg?.id;
  const [settings, setSettings] = useState<TimekeepingSettings | null>(null);
  const [templates, setTemplates] = useState<ScheduleTemplate[] | null>(null);
  const [showEnded, setShowEnded] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId) return;
    return subscribeToTimekeeping(orgId, setSettings, (err) => console.error('Error loading timekeeping settings:', err));
  }, [orgId]);

  useEffect(() => {
    if (!orgId) return;
    return subscribeToScheduleTemplates(orgId, setTemplates, (err) => {
      console.error('Error loading schedules:', err);
      setTemplates([]);
      setMessage("Couldn't load schedules.");
    });
  }, [orgId]);

  if (!templates) return <LoadingSpinner />;

  const today = todayIn(settings?.timezone);
  const thisYear = new Date().getFullYear();
  const current = templates.filter((t) => !hasEnded(t, today));
  const ended = templates.filter((t) => hasEnded(t, today));
  const hasLocations = (settings?.locations ?? []).length > 0;

  const row = (t: ScheduleTemplate, alone = false) => (
    <CardRow
      key={t.id}
      alone={alone}
      wrap
      icon="calendar-sync"
      title={templateTitle(t, thisYear)}
      detail={templateDescription(t)}
      onPress={() => router.push({ pathname: '/(teacher)/organization/schedule', params: { templateId: t.id } })}
    />
  );

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant={typography.body} style={styles.intro}>
          The same shifts for many people, for a term or any dates. Changes apply to everyone&apos;s weeks straight away.
        </Text>
        {(current.length > 0 || hasLocations) && (
          <SectionCard>
            {current.map((t, i) => row(t, i === 0))}
            {hasLocations && (
              <CardAddRow
                alone={current.length === 0}
                label="Add Schedule"
                onPress={() => router.push('/(teacher)/organization/schedule')}
              />
            )}
          </SectionCard>
        )}
        {!hasLocations && <CardNote>Add a location first, in Timekeeping Settings.</CardNote>}
        {ended.length > 0 && (
          <SectionCard
            title={`Ended (${ended.length})`}
            action={{ label: showEnded ? 'Hide' : 'Show', onPress: () => setShowEnded(!showEnded) }}
          >
            {showEnded && ended.map((t) => row(t))}
          </SectionCard>
        )}
      </ScrollView>
      <AppSnackbar message={message} onDismiss={() => setMessage(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  intro: {
    color: colors.textSecondary,
  },
});
