import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Divider, IconButton, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format, parseISO } from 'date-fns';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { useOrganizations } from '../../../../src/contexts/OrganizationContext';
import {
  WeekChangedError,
  copyWeek,
  inspectWeek,
  type WeekSnapshot,
  subscribeToOrgWeekEntries,
  subscribeToTeacherWeek,
  subscribeToScheduleTemplates,
  subscribeToTimekeeping,
} from '../../../../src/services/timekeeping.service';
import {
  AppSnackbar,
  Button,
  LoadingSpinner,
  cardSurface,
} from '../../../../src/components/common';
import type { Shift, TimeEntry, TimekeepingLocation } from '../../../../src/types';
import {
  formatTime,
  shiftWeek,
  weekDates,
  currentWeekStart,
  weekSummary,
  formatDuration,
} from '../../../../src/utils/timekeeping';
import { templateTitle } from '../../../../src/utils/scheduleTemplates';
import { timesheetRows, totals, type TimesheetRow } from '../../../../src/utils/timesheet';
import { colors, fontWeight, radius, spacing, typography } from '../../../../src/constants/theme';

function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The small line under a shift: what was worked against it. */
function workedLabel(row: TimesheetRow): string {
  switch (row.status) {
    case 'running':
      return `● On shift · ${formatDuration(row.workedMinutes)}`;
    case 'paused':
      return `On break · ${formatDuration(row.workedMinutes)}`;
    case 'worked':
      return `Worked ${formatDuration(row.workedMinutes)}${row.entry?.correction ? ' · edited' : ''}`;
    case 'not-started':
      return 'Not started';
    case 'late':
      return 'Not started yet';
    default:
      return '';
  }
}

/**
 * One teacher's week: a row per day, tap + to add a shift, tap a shift to
 * change it or its hours, one button to carry the week over to the next, and
 * an export. Each shift shows what was worked against it; a shift removed
 * after it was worked still shows, so its hours aren't lost.
 */
export default function TeacherWeekScreen() {
  const {
    teacherId,
    name,
    weekStart: openOn,
  } = useLocalSearchParams<{
    teacherId: string;
    name?: string;
    /** The week to open on (the Timekeeping screen's); otherwise the current one. */
    weekStart?: string;
  }>();
  const { user } = useAuth();
  const { selectedOrg } = useOrganizations();
  const orgId = selectedOrg?.id;
  const [shifts, setShifts] = useState<Shift[]>([]);
  // Labels for the shifts a schedule template wrote: 'Schedule Sep 8 – Dec 18'.
  const [templateNames, setTemplateNames] = useState<Map<string, string>>(new Map());
  const [locations, setLocations] = useState<TimekeepingLocation[]>([]);
  const [timezone, setTimezone] = useState<string | null>(null);
  // Null until the settings (and so the organization's timezone) have loaded,
  // so the first week shown is the organization's current week.
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const thisWeek = currentWeekStart(timezone);
  const [copying, setCopying] = useState(false);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const [message, setMessage] = useState<{ text: string; type: 'error' | 'success' } | null>(null);

  useEffect(() => {
    if (!orgId) return;
    return subscribeToTimekeeping(
      orgId,
      (s) => {
        setLocations(s?.locations ?? []);
        const zone = s?.timezone ?? null;
        setTimezone(zone);
        setWeekStart((current) => current ?? openOn ?? currentWeekStart(zone));
      },
      (err) => {
        console.error('Error loading locations:', err);
        // Still show a week: the device's own, the explicit fallback.
        setWeekStart((current) => current ?? openOn ?? currentWeekStart(null));
      }
    );
  }, [orgId, openOn]);

  useEffect(() => {
    if (!orgId || !teacherId || !weekStart) return;
    // Clear the previous week straight away, so the total, the copy button
    // and its confirmation never describe a week that is no longer shown.
    setShifts([]);
    return subscribeToTeacherWeek(orgId, teacherId, weekStart, setShifts, (err) => {
      console.error('Error loading week:', err);
      setMessage({ text: "Couldn't load this week.", type: 'error' });
    });
  }, [orgId, teacherId, weekStart]);

  useEffect(() => {
    if (!orgId || !teacherId || !weekStart) return;
    setEntries([]);
    return subscribeToOrgWeekEntries(
      orgId,
      weekStart,
      setEntries,
      (err) => {
        console.error('Error loading hours:', err);
        setMessage({ text: "Couldn't load this week's hours.", type: 'error' });
      },
      teacherId
    );
  }, [orgId, teacherId, weekStart]);

  useEffect(() => {
    if (!orgId) return;
    return subscribeToScheduleTemplates(
      orgId,
      (templates) => {
        const thisYear = new Date().getFullYear();
        setTemplateNames(
          new Map(templates.map((t) => [t.id, `Schedule ${templateTitle(t, thisYear)}`]))
        );
      },
      (err) => console.error('Error loading schedules:', err)
    );
  }, [orgId]);
  const templateOf = (shiftId: string) => {
    const id = shifts.find((s) => s.id === shiftId)?.templateId;
    return id ? templateNames.get(id) : undefined;
  };

  const rows = useMemo(
    () =>
      timesheetRows(
        shifts,
        entries,
        new Map(locations.map((l) => [l.id, l.name])),
        timezone ?? deviceTimezone(),
        now
      ),
    [shifts, entries, locations, timezone, now]
  );

  if (!orgId || !teacherId || !user) return null;
  if (!weekStart) return <LoadingSpinner />;

  const worked = totals(rows);

  // Export Timesheet, with this person and week already chosen; any dates
  // can be picked from there.
  const exportWeek = () =>
    router.push({
      pathname: '/(teacher)/organization/timesheet-export',
      params: { weekStart, teacherId, name: name ?? '' },
    });

  const openShift = (params: { shiftId: string } | { date: string }) =>
    router.push({
      pathname: '/(teacher)/organization/shift',
      params: { teacherId, weekStart, ...params },
    });

  const nextWeek = shiftWeek(weekStart, 1);
  const weekLabel = (start: string) => `week of ${format(parseISO(start), 'MMM d')}`;

  /** Copy onto next week as it was when inspected; see copyWeek. */
  const doCopy = async (expected: WeekSnapshot): Promise<void> => {
    setCopying(true);
    try {
      const count = await copyWeek(orgId, teacherId, weekStart, nextWeek, expected, user.uid);
      // Move to the copy, so the same button carries it on another week.
      setWeekStart(nextWeek);
      setMessage({
        text: `Copied ${count} shift${count === 1 ? '' : 's'} to the ${weekLabel(nextWeek)}`,
        type: 'success',
      });
    } catch (err) {
      if (err instanceof WeekChangedError) {
        // Someone wrote next week after it was inspected: look again and ask
        // again, rather than replacing shifts the admin hasn't seen.
        setCopying(false);
        return copyToNextWeek(true);
      }
      console.error('Error copying week:', err);
      setMessage({ text: "Couldn't copy this week. Please try again.", type: 'error' });
    } finally {
      setCopying(false);
    }
  };

  const copyToNextWeek = async (changedMeanwhile = false): Promise<void> => {
    try {
      const target = await inspectWeek(orgId, teacherId, nextWeek);
      // Nothing there to lose, so no need to ask.
      if (target.count === 0) return doCopy(target);
      const shiftsThere = `${target.count} shift${target.count === 1 ? '' : 's'}`;
      Alert.alert(
        changedMeanwhile ? 'Next week just changed' : 'Replace next week?',
        (changedMeanwhile
          ? `Someone else just edited the ${weekLabel(nextWeek)}. It now has ${shiftsThere}. `
          : `The ${weekLabel(nextWeek)} already has ${shiftsThere}. `) +
          `They will be replaced with the ${shifts.length} from the ${weekLabel(weekStart)}.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Replace', style: 'destructive', onPress: () => doCopy(target) },
        ]
      );
    } catch (err) {
      console.error('Error checking next week:', err);
      setMessage({ text: "Couldn't copy this week. Please try again.", type: 'error' });
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <Stack.Screen options={{ title: name || 'Shifts' }} />

      <View style={styles.weekBar}>
        <IconButton
          icon="chevron-left"
          onPress={() => setWeekStart(shiftWeek(weekStart, -1))}
          accessibilityLabel="Previous week"
        />
        <Pressable onPress={() => setWeekStart(thisWeek)} style={styles.weekLabel}>
          <Text variant={typography.h4}>Week of {format(parseISO(weekStart), 'MMM d')}</Text>
          <Text variant={typography.caption} style={styles.muted}>
            {weekStart === thisWeek ? 'This week' : 'Tap for this week'}
          </Text>
        </Pressable>
        <IconButton
          icon="chevron-right"
          onPress={() => setWeekStart(nextWeek)}
          accessibilityLabel="Next week"
        />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={cardSurface}>
          {weekDates(weekStart).map((date, i) => {
            const dayRows = rows.filter((r) => r.date === date);
            return (
              <View key={date}>
                {i > 0 && <Divider />}
                <View style={styles.day}>
                  <View style={styles.dayLabel}>
                    <Text variant={typography.h5}>{format(parseISO(date), 'EEE')}</Text>
                    <Text variant={typography.caption} style={styles.muted}>
                      {format(parseISO(date), 'd')}
                    </Text>
                  </View>
                  <View style={styles.dayShifts}>
                    {dayRows.length === 0 && (
                      <Text variant={typography.body} style={styles.none}>
                        —
                      </Text>
                    )}
                    {dayRows.map((r) => (
                      <Pressable
                        key={`${r.date}_${r.shiftId}`}
                        style={[styles.shift, r.removed && styles.removedShift]}
                        onPress={() => openShift({ shiftId: r.shiftId, date: r.date })}
                        accessibilityRole="button"
                      >
                        <Text
                          variant={typography.body}
                          style={[styles.shiftTime, r.removed && styles.removedText]}
                        >
                          {formatTime(r.start)}–{formatTime(r.end)}
                          {r.removed ? ' · removed' : ''}
                        </Text>
                        {(locations.length > 1 || r.removed || !!templateOf(r.shiftId)) && (
                          <Text variant={typography.caption} style={styles.muted} numberOfLines={1}>
                            {[
                              locations.length > 1 || r.removed ? r.locationName : '',
                              templateOf(r.shiftId),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        )}
                        {!!workedLabel(r) && (
                          <Text variant={typography.caption} style={styles.worked}>
                            {workedLabel(r)}
                          </Text>
                        )}
                      </Pressable>
                    ))}
                  </View>
                  <IconButton
                    icon="plus"
                    iconColor={colors.primary}
                    onPress={() => openShift({ date })}
                    disabled={locations.length === 0}
                    accessibilityLabel={`Add shift on ${format(parseISO(date), 'EEEE')}`}
                  />
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Text variant={typography.body} style={styles.total}>
          {weekSummary(shifts)} · worked {formatDuration(worked.workedMinutes)}
        </Text>
        <View style={styles.footerButtons}>
          <Button
            mode="outlined"
            icon="content-copy"
            onPress={() => copyToNextWeek()}
            loading={copying}
            disabled={copying || shifts.length === 0}
            style={styles.footerButton}
          >
            Copy to next week
          </Button>
          <Button
            mode="outlined"
            icon="file-pdf-box"
            onPress={exportWeek}
            style={styles.footerButton}
          >
            Export
          </Button>
        </View>
      </View>

      <AppSnackbar
        type={message?.type}
        message={message?.text ?? null}
        onDismiss={() => setMessage(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  weekBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  weekLabel: {
    alignItems: 'center',
  },
  muted: {
    color: colors.textSecondary,
  },
  worked: {
    color: colors.text,
    marginTop: 2,
  },
  removedShift: {
    backgroundColor: colors.surface,
  },
  removedText: {
    color: colors.textSecondary,
  },
  footerButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  footerButton: {
    flex: 1,
  },
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingLeft: spacing.lg,
  },
  dayLabel: {
    width: 48,
  },
  dayShifts: {
    flex: 1,
    paddingVertical: spacing.sm,
  },
  none: {
    color: colors.disabled,
  },
  shift: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    marginVertical: 3,
  },
  shiftTime: {
    color: colors.primary,
    fontWeight: fontWeight.semibold,
  },
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  total: {
    textAlign: 'center',
    marginBottom: spacing.sm,
    color: colors.text,
  },
});
