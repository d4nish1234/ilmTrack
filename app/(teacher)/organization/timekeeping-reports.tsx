import React, { useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Icon, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { sharePdf } from '../../../src/services/export.service';
import {
  AppSnackbar,
  Button,
  CardNote,
  CardRow,
  SectionCard,
  SegmentedToggle,
  Tappable,
} from '../../../src/components/common';
import { DateRangeFields } from '../../../src/components/timekeeping/DateRangeFields';
import { openPeoplePicker } from '../../../src/components/timekeeping/peoplePicker';
import { useTimesheets } from '../../../src/hooks/useTimesheets';
import { peopleSummary } from '../../../src/utils/peoplePicker';
import { todayIn } from '../../../src/utils/timekeeping';
import {
  REPORT_KINDS,
  buildReport,
  reportHtml,
  type ReportKind,
  type ReportPerson,
} from '../../../src/utils/timekeepingReports';
import {
  pdfFileName,
  presetRange,
  rangeProblem,
  weekRange,
  type DateRange,
  type ExportPerson,
} from '../../../src/utils/timesheetExport';
import { colors, fontWeight, spacing, typography } from '../../../src/constants/theme';

const WEEK_RE = /^\d{4}-\d{2}-\d{2}$/;

interface Loaded {
  range: DateRange;
  people: ExportPerson[];
  /** When it was read: what counts as over, or late, goes by this. */
  now: number;
}

/**
 * Timekeeping reports: who starts on time, whose shifts ended by themselves,
 * and hours. Opened from the Timekeeping screen's ⋮ menu, on the week that was
 * being looked at. The dates' weeks are read once for everyone, so changing
 * the report or the people reads nothing more; nothing is stored.
 */
export default function TimekeepingReportsScreen() {
  const { weekStart } = useLocalSearchParams<{ weekStart?: string }>();
  const [message, setMessage] = useState<string | null>(null);
  const { orgName, people, peopleLoaded, ready, timezone, today, load } = useTimesheets(setMessage);
  const [range, setRange] = useState<DateRange>(() =>
    weekStart && WEEK_RE.test(weekStart) ? weekRange(weekStart) : presetRange('this-week', todayIn(null))
  );
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [kind, setKind] = useState<ReportKind>('on-time');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // The dates that didn't load, so choosing others clears the message.
  const [failed, setFailed] = useState<DateRange | null>(null);
  const [refreshes, setRefreshes] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = rangeProblem(range);

  useEffect(() => {
    if (!ready || problem) return;
    let cancelled = false;
    const now = Date.now();
    load(range, null, now)
      .then((all) => {
        if (cancelled) return;
        setLoaded({ range, people: all, now });
        setFailed(null);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error('Error loading the report:', err);
        setLoaded(null);
        setFailed(range);
      })
      .finally(() => {
        if (!cancelled) setRefreshing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ready, problem, range, load, refreshes]);

  // Never another range's numbers under these dates.
  const current = loaded?.range === range ? loaded : null;
  const report = useMemo(
    () =>
      current &&
      buildReport(
        kind,
        chosen ? current.people.filter((p) => chosen.includes(p.teacher.uid)) : current.people,
        timezone,
        current.now
      ),
    [current, kind, chosen, timezone]
  );
  const chosenNames =
    chosen === null ? null : chosen.map((uid) => people.find((p) => p.uid === uid)?.name ?? 'Someone');

  const exportPdf = async () => {
    if (!report || !current) return;
    setBusy(true);
    try {
      const html = reportHtml({
        orgName,
        range,
        timezone,
        report,
        preparedAt: format(new Date(current.now), 'MMM d, yyyy, h:mm a'),
      });
      await sharePdf(pdfFileName(orgName, range, `${kind}-report`), html, 'Export report');
    } catch (err) {
      console.error('Error exporting the report:', err);
      setMessage("Couldn't export the report. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              if (!ready || problem) return;
              setRefreshing(true);
              setRefreshes((n) => n + 1);
            }}
          />
        }
      >
        <SegmentedToggle
          value={kind}
          onValueChange={(k) => {
            setKind(k as ReportKind);
            setOpen(null);
          }}
          buttons={REPORT_KINDS.map(({ key, label }) => ({ value: key, label }))}
        />

        <SectionCard>
          <CardRow
            alone
            title={peopleLoaded ? peopleSummary(chosenNames) : null}
            onPress={
              people.length > 0
                ? () => openPeoplePicker({ people, chosen, everyoneOption: true, onDone: setChosen })
                : undefined
            }
          />
          <View style={styles.dates}>
            <DateRangeFields range={range} onChange={setRange} today={today} />
          </View>
        </SectionCard>

        {problem ? null : failed === range ? (
          <SectionCard title="Couldn't load the report">
            <CardNote>Pull down to try again.</CardNote>
          </SectionCard>
        ) : !report ? (
          <SectionCard title="By person">
            {[0, 1, 2].map((i) => (
              <CardRow key={i} title={null} detail={null} />
            ))}
          </SectionCard>
        ) : (
          <>
            <SectionCard title={report.headline ?? 'No shifts to report in these dates'}>
              {report.headline !== null &&
                report.breakdown.map((text) => (
                  <Text key={text} variant={typography.body} style={styles.breakdown}>
                    {text}
                  </Text>
                ))}
              {report.notes.map((note) => (
                <CardNote key={note}>{note}</CardNote>
              ))}
            </SectionCard>
            {report.people.length > 0 && (
              <SectionCard title="By person">
                {report.people.map((p) => (
                  <PersonLines
                    key={p.uid}
                    person={p}
                    open={open === p.uid}
                    onToggle={() => setOpen(open === p.uid ? null : p.uid)}
                  />
                ))}
              </SectionCard>
            )}
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <Button icon="file-pdf-box" onPress={exportPdf} loading={busy} disabled={busy || !report?.headline || !!problem}>
          Export PDF
        </Button>
      </View>

      <AppSnackbar message={message} onDismiss={() => setMessage(null)} />
    </SafeAreaView>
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
    backgroundColor: colors.surface,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  dates: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.md,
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
    borderTopWidth: 1,
    borderTopColor: colors.divider,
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
  footer: {
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
