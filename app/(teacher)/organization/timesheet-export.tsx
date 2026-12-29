import React, { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { sharePdf } from '../../../src/services/export.service';
import { AppSnackbar, Button, CardRow, SectionCard, SheetFooter } from '../../../src/components/common';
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
    <SafeAreaView style={styles.container} edges={[]}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <SectionCard title="People">
          <CardRow
            icon="account-multiple-outline"
            title={peopleLoaded ? peopleSummary(chosenNames) : null}
            detail={
              !peopleLoaded
                ? null
                : chosen === null
                  ? 'Anyone with shifts in these dates'
                  : `${chosen.length} of ${people.length} chosen`
            }
            onPress={
              people.length > 0
                ? () => openPeoplePicker({ people, chosen, everyoneOption: true, onDone: setChosen })
                : undefined
            }
          />
        </SectionCard>

        <SectionCard title="Dates">
          <DateRangeFields range={range} onChange={setRange} today={today} />
        </SectionCard>

        <Text variant={typography.caption} style={styles.hint}>
          A PDF with everyone&apos;s hours at the top, then each person&apos;s shifts: scheduled and worked times, and
          any notes or admin edits. Times are in {timezone}.
        </Text>
      </ScrollView>

      <SheetFooter>
        <Button icon="file-pdf-box" onPress={exportPdf} loading={busy} disabled={!!problem || !ready}>
          Export PDF
        </Button>
      </SheetFooter>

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
  hint: {
    color: colors.textSecondary,
  },
});
