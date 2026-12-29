import React, { useState } from 'react';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { sharePdf } from '../../../src/services/export.service';
import { AppSnackbar, Note, Row, Rows, Section, Tappable } from '../../../src/components/common';
import { ReportPreview } from '../../../src/components/reports/ReportPreview';
import { DateRangeFields } from '../../../src/components/timekeeping/DateRangeFields';
import { openPeoplePicker } from '../../../src/components/timekeeping/peoplePicker';
import { useTimesheets } from '../../../src/hooks/useTimesheets';
import { peopleSummary } from '../../../src/utils/peoplePicker';
import { currentWeekStart } from '../../../src/utils/timekeeping';
import {
  REPORT_KINDS,
  buildReport,
  reportHtml,
  type Report,
  type ReportKind,
  type ReportPerson,
} from '../../../src/utils/timekeepingReports';
import {
  pdfFileName,
  rangeLabel,
  rangeProblem,
  weekRange,
  type DateRange,
} from '../../../src/utils/timesheetExport';
import { colors, fontWeight, spacing, typography } from '../../../src/constants/theme';

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

const ICONS: Record<ReportKind, string> = {
  'on-time': 'clock-check-outline',
  'clock-out': 'clock-end',
  hours: 'timer-sand',
};

const now = () => Date.now();

/** A report as it was made: what the preview shows and the PDF says. */
interface Made {
  kind: ReportKind;
  report: Report;
  range: DateRange;
  at: number;
}

/**
 * Timekeeping reports: who starts on time, whose shifts ended by themselves,
 * and hours. Opened from the Timekeeping screen's ⋮ menu, on the week that was
 * being looked at. Laid out and used like a class's Reports: choose the dates
 * and people, tap a report to preview it, then export it.
 */
export default function TimekeepingReportsScreen() {
  const { weekStart } = useLocalSearchParams<{ weekStart?: string }>();
  const [message, setMessage] = useState<string | null>(null);
  const { orgName, people, peopleLoaded, ready, timezone, load } = useTimesheets(setMessage);
  const [range, setRange] = useState<DateRange>(() =>
    weekRange(weekStart && WEEK_RE.test(weekStart) ? weekStart : currentWeekStart(null))
  );
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [making, setMaking] = useState(false);
  // Kept once closed, so the preview slides away with its report still in it.
  const [made, setMade] = useState<Made | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const chosenNames =
    chosen === null ? null : chosen.map((uid) => people.find((p) => p.uid === uid)?.name ?? 'Someone');

  const make = async (kind: ReportKind) => {
    setMaking(true);
    try {
      const at = now();
      const report = buildReport(kind, await load(range, chosen, at), timezone, at);
      setMade({ kind, report, range, at });
      setPreviewing(true);
    } catch (err) {
      console.error('Error making the report:', err);
      setMessage("Couldn't make the report. Please try again.");
    } finally {
      setMaking(false);
    }
  };

  const exportPdf = async () => {
    if (!made) return;
    setExporting(true);
    try {
      const html = reportHtml({
        orgName,
        range: made.range,
        timezone,
        report: made.report,
        preparedAt: format(new Date(made.at), 'MMM d, yyyy, h:mm a'),
      });
      await sharePdf(pdfFileName(orgName, made.range, `${made.kind}-report`), html, 'Export report', {
        onReady: () => setExporting(false),
      });
    } catch (err) {
      console.error('Error exporting the report:', err);
      // Not the snackbar: it would be behind the preview.
      Alert.alert("Couldn't export the report", 'Please try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Section title="Dates">
          <DateRangeFields range={range} onChange={setRange} />
        </Section>

        <Section title="People">
          <Row
            title={peopleLoaded ? peopleSummary(chosenNames) : null}
            onPress={
              people.length > 0
                ? () => openPeoplePicker({ people, chosen, everyoneOption: true, onDone: setChosen })
                : undefined
            }
          />
        </Section>

        <Section title="Reports">
          <Note>Preview a report for these dates, then export it as a PDF.</Note>
          <Rows>
            {REPORT_KINDS.map(({ key, label, detail }) => (
              <Row
                key={key}
                wrap
                icon={ICONS[key]}
                title={label}
                detail={detail}
                onPress={() => make(key)}
                disabled={making || !ready || !!rangeProblem(range)}
              />
            ))}
          </Rows>
        </Section>

        {making && (
          <View style={styles.making}>
            <ActivityIndicator size="small" />
            <Text variant={typography.caption} style={styles.muted}>
              Preparing report...
            </Text>
          </View>
        )}
      </ScrollView>

      <AppSnackbar message={message} onDismiss={() => setMessage(null)} />

      {made && (
        <ReportPreview
          visible={previewing}
          onClose={() => setPreviewing(false)}
          title={made.report.title}
          name={orgName}
          dateRange={rangeLabel(made.range)}
          onExportPdf={exportPdf}
          pdfLoading={exporting}
          empty={!made.report.headline}
        >
          <ReportBody key={made.at} report={made.report} />
        </ReportPreview>
      )}
    </SafeAreaView>
  );
}

/** The summary, how to read it, then everyone, with the shifts behind their numbers. */
function ReportBody({ report }: { report: Report }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Section title={report.headline ?? 'No shifts to report in these dates'}>
        {report.headline !== null &&
          report.breakdown.map((text) => (
            <Text key={text} variant={typography.body} style={styles.breakdown}>
              {text}
            </Text>
          ))}
        {report.notes.map((note) => (
          <Note key={note}>{note}</Note>
        ))}
      </Section>
      {report.people.length > 0 && (
        <Section title="By Person">
          <Rows>
            {report.people.map((p) => (
              <PersonLines
                key={p.uid}
                person={p}
                open={open === p.uid}
                onToggle={() => setOpen(open === p.uid ? null : p.uid)}
              />
            ))}
          </Rows>
        </Section>
      )}
    </ScrollView>
  );
}

/** One person's totals; tapping shows the shifts behind them. */
function PersonLines({ person, open, onToggle }: { person: ReportPerson; open: boolean; onToggle: () => void }) {
  const text = (
    <View style={styles.personText}>
      <Text variant={typography.bodyLarge}>{person.name}</Text>
      <Text variant={typography.caption} style={styles.muted}>
        {person.summary}
      </Text>
    </View>
  );
  if (person.lines.length === 0) return <View style={styles.person}>{text}</View>;

  return (
    <View>
      <Tappable onPress={onToggle} style={styles.person} aria-expanded={open}>
        {text}
        <Icon source={open ? 'chevron-up' : 'chevron-down'} size={24} color={colors.textSecondary} />
      </Tappable>
      {open && (
        <View style={styles.lines}>
          {person.lines.map((l) => (
            <View key={l.key} accessible>
              <Text variant={typography.body}>{l.shift}</Text>
              <Text variant={typography.caption} style={styles.muted}>
                {l.detail}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  breakdown: {
    fontWeight: fontWeight.medium,
    paddingBottom: spacing.sm,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: spacing.sm,
  },
  personText: {
    flex: 1,
    minWidth: 0,
  },
  lines: {
    gap: spacing.md,
    paddingLeft: spacing.md,
    paddingBottom: spacing.lg,
  },
  muted: {
    color: colors.textSecondary,
    marginTop: 2,
  },
  making: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});
