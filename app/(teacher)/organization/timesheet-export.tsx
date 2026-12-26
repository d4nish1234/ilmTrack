import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Divider, List, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { sharePdf } from '../../../src/services/export.service';
import { AppSnackbar, Button } from '../../../src/components/common';
import { DateRangeFields } from '../../../src/components/timekeeping/DateRangeFields';
import { openPeoplePicker } from '../../../src/components/timekeeping/peoplePicker';
import { useTimesheets } from '../../../src/hooks/useTimesheets';
import { peopleSummary } from '../../../src/utils/peoplePicker';
import { todayIn } from '../../../src/utils/timekeeping';
import {
  pdfFileName,
  presetRange,
  rangeProblem,
  timesheetHtml,
  weekRange,
  type DateRange,
} from '../../../src/utils/timesheetExport';
import { colors, spacing, typography } from '../../../src/constants/theme';

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Export a timesheet PDF: who (everyone, or people chosen on the next screen)
 * and which dates. Opened from the Timekeeping screen's ⋮ menu, starting on
 * the week that was being looked at, or from one person's week with them
 * already chosen. Reads the weeks once, when exporting; nothing is stored.
 */
export default function TimesheetExportScreen() {
  const { weekStart, teacherId, name } = useLocalSearchParams<{
    weekStart?: string;
    /** From one person's week: start with just them chosen. */
    teacherId?: string;
    name?: string;
  }>();
  const [message, setMessage] = useState<string | null>(null);
  const { orgName, people, peopleLoaded, ready, timezone, today, load } = useTimesheets(setMessage, { teacherId, name });
  const [range, setRange] = useState<DateRange>(() =>
    weekStart && WEEK_RE.test(weekStart) ? weekRange(weekStart) : presetRange('this-week', todayIn(null))
  );
  const [busy, setBusy] = useState(false);
  // null is everyone; opened from one person's week, just them.
  const [chosen, setChosen] = useState<string[] | null>(() => (teacherId ? [teacherId] : null));
  const problem = rangeProblem(range);

  const chosenNames =
    chosen === null ? null : chosen.map((uid) => people.find((p) => p.uid === uid)?.name ?? 'Someone');

  const exportPdf = async () => {
    if (!ready || problem) return;
    setBusy(true);
    try {
      const now = Date.now();
      const exported = await load(range, chosen, now);
      if (exported.length === 0) {
        setMessage('No one had shifts in these dates.');
        return;
      }

      const html = timesheetHtml({
        orgName,
        range,
        timezone,
        people: exported,
        preparedAt: format(new Date(now), 'MMM d, yyyy, h:mm a'),
      });
      await sharePdf(pdfFileName(orgName, range), html);
    } catch (err) {
      console.error('Error exporting timesheet:', err);
      setMessage("Couldn't export the timesheet. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <List.Section>
          <List.Subheader>People</List.Subheader>
          <List.Item
            title={peopleSummary(chosenNames)}
            description={
              !peopleLoaded
                ? 'Loading…'
                : chosen === null
                  ? 'Anyone with shifts in these dates'
                  : `${chosen.length} of ${people.length} chosen`
            }
            left={(props) => <List.Icon {...props} icon="account-multiple-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => openPeoplePicker({ people, chosen, everyoneOption: true, onDone: setChosen })}
            disabled={!peopleLoaded || people.length === 0}
          />
        </List.Section>
        <Divider />

        <List.Section>
          <List.Subheader>Dates</List.Subheader>
          <View style={styles.body}>
            <DateRangeFields range={range} onChange={setRange} today={today} />
          </View>
        </List.Section>
        <Divider />

        <Text variant={typography.caption} style={styles.hint}>
          A PDF with everyone&apos;s hours at the top, then each person&apos;s shifts: scheduled and worked times, and
          any notes or admin edits. Times are in {timezone}.
        </Text>
      </ScrollView>

      <View style={styles.footer}>
        <Button icon="file-pdf-box" onPress={exportPdf} loading={busy} disabled={!!problem || !ready}>
          Export PDF
        </Button>
      </View>

      <AppSnackbar message={message} onDismiss={() => setMessage(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing.xl,
  },
  body: {
    paddingHorizontal: spacing.lg,
  },
  hint: {
    color: colors.textSecondary,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  footer: {
    paddingHorizontal: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
