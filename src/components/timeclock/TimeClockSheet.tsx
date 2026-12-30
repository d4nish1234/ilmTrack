import React, { useEffect, useState } from 'react';
import { Alert, BackHandler, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Card, Text, TextInput } from 'react-native-paper';
import { Stack } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { format, parseISO } from 'date-fns';
import { Button, HeaderBack, LoadingSpinner, Rows, SectionHeading, headerButtons } from '../common';
import { useTimeClock, type ActionResult } from '../../contexts/TimeClockContext';
import {
  NEEDS_SETTINGS,
  POSITION_PROBLEM_MESSAGES,
  hasAskedForLocation,
  type PositionProblem,
} from '../../services/shiftLocation.service';
import { countingFrom, formatClock, formatWorked, wallTime, workedMs } from '../../utils/timeclock';
import { currentWeekStart, formatTime } from '../../utils/timekeeping';
import type { ShiftView } from '../../types';
import { colors, fontWeight, spacing, typography, useAppTheme } from '../../constants/theme';
import { WeekRow } from './WeekRow';
import { TimeHistory } from './TimeHistory';
import { useAuth } from '../../contexts/AuthContext';

interface TimeClockSheetProps {
  /** Called by Done, on an ended shift's summary. */
  onDone: () => void;
}

const shiftTimes = (s: ShiftView) => `${formatTime(s.start)}–${formatTime(s.end)}`;
/** An instant on the organization's clock, like the shift times beside it. */
const clockTime = (ms: number, timeZone: string) => formatTime(wallTime(ms, timeZone));

/**
 * Everything about the teacher's time: start, break, resume, end, the end
 * summary with a note, and this week's shifts. Opened from the Classes bar.
 */
export function TimeClockSheet({ onDone }: TimeClockSheetProps) {
  const clock = useTimeClock();
  const { focus, now, shifts, loading } = clock;
  const { user } = useAuth();
  const [showHistory, setShowHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; problem?: PositionProblem } | null>(null);
  // The shift just ended here, summarised until Done even if another shift
  // becomes startable.
  const [justEndedId, setJustEndedId] = useState<string | null>(null);

  useEffect(() => {
    clock.refresh();
    // Only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // On Past Weeks, Android's back button returns to the sheet's first page, as
  // the header's arrow does.
  useEffect(() => {
    if (!showHistory) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setShowHistory(false);
      return true;
    });
    return () => sub.remove();
  }, [showHistory]);
  const header = (
    <Stack.Screen
      options={headerButtons({ left: showHistory ? () => <HeaderBack onPress={() => setShowHistory(false)} /> : null })}
    />
  );

  const showOrgs = new Set(shifts.map((s) => s.orgId)).size > 1;

  const run = async (action: () => Promise<ActionResult>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        after?.();
      } else {
        setError({
          message: result.problem ? POSITION_PROBLEM_MESSAGES[result.problem] : result.message,
          problem: result.problem,
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const start = async (shift: ShiftView) => {
    // Explain before the system prompt, the first time only.
    if (!(await hasAskedForLocation())) {
      Alert.alert(
        'Location check',
        `ilmTrack checks that you're at ${shift.locationName || 'your school'} when you start a shift or come back from a break. It doesn't track you in between.`,
        [
          { text: 'Not Now', style: 'cancel' },
          { text: 'Continue', onPress: () => run(() => clock.start(shift)) },
        ]
      );
      return;
    }
    run(() => clock.start(shift));
  };

  const end = (shift: ShiftView) => {
    const worked = formatWorked(workedMs(shift.entry!, shift.startAt, shift.endAt, now));
    Alert.alert('End shift?', `You've worked ${worked}. You can't restart it once it's ended.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'End Shift',
        style: 'destructive',
        onPress: () => run(() => clock.end(shift), () => setJustEndedId(shift.entryId)),
      },
    ]);
  };

  if (showHistory && user) {
    return (
      <SafeAreaView style={styles.container} edges={['bottom']}>
        {header}
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
          <TimeHistory
            teacherId={user.uid}
            orgIds={clock.orgs.map((o) => o.orgId)}
            // The organization's week, in its timezone; the phone's if unknown.
            thisWeek={clock.orgs[0]?.weekStart ?? currentWeekStart(null)}
            now={now}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (loading && shifts.length === 0) return <LoadingSpinner />;

  // From every shift, not just the selected class's org: ending a shift in
  // another org hands the bar back, but its summary should still show.
  const justEnded = justEndedId ? clock.allShifts.find((s) => s.entryId === justEndedId) : undefined;
  const summaryShift =
    justEnded?.entry?.status === 'done'
      ? justEnded
      : focus.kind === 'done-today' && focus.shift.entry?.status === 'done'
        ? focus.shift
        : undefined;

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      {header}
      <KeyboardAwareScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bottomOffset={16}>
        {summaryShift ? (
          <ShiftSummary shift={summaryShift} now={now} showOrg={showOrgs} onDone={onDone} />
        ) : (
          <Card style={styles.card} mode="contained">
            <Card.Content>
              <FocusCard
                busy={busy}
                pendingEnd={clock.pendingEndId}
                showOrg={showOrgs}
                onStart={start}
                onPause={(s) => run(() => clock.pause(s))}
                onResume={(s) => run(() => clock.resume(s))}
                onEnd={end}
              />
              {error && (
                <View style={styles.errorBox}>
                  <Text variant={typography.body} style={styles.error}>
                    {error.message}
                  </Text>
                  {error.problem && NEEDS_SETTINGS.includes(error.problem) && (
                    <Button mode="text" onPress={() => Linking.openSettings()}>
                      Open Settings
                    </Button>
                  )}
                </View>
              )}
            </Card.Content>
          </Card>
        )}

        {shifts.length > 0 && <SectionHeading title="This Week" style={styles.weekTitle} />}
        <Rows>
          {shifts.map((s) => (
            <WeekRow key={s.entryId} shift={s} now={now} showOrg={showOrgs} />
          ))}
        </Rows>

        <Button mode="text" icon="history" onPress={() => setShowHistory(true)} style={styles.historyButton}>
          Past Weeks
        </Button>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

function FocusCard({
  busy,
  pendingEnd,
  showOrg,
  onStart,
  onPause,
  onResume,
  onEnd,
}: {
  busy: boolean;
  pendingEnd: string | null;
  showOrg: boolean;
  onStart: (s: ShiftView) => void;
  onPause: (s: ShiftView) => void;
  onResume: (s: ShiftView) => void;
  onEnd: (s: ShiftView) => void;
}) {
  const { focus, now, earlyStartMs } = useTimeClock();
  const tone = useAppTheme().colors.timeClock;
  const place = (s: ShiftView) => [s.locationName, showOrg ? s.orgName : ''].filter(Boolean).join(' · ');

  switch (focus.kind) {
    case 'running':
    case 'paused': {
      const s = focus.shift;
      const running = focus.kind === 'running';
      const counting = countingFrom(s.entry!, s.startAt);
      // Started early: say when the time will start, and drop the line once
      // it has.
      const startsLater = now < s.startAt;
      return (
        <>
          <Text variant={typography.label} style={[styles.status, { color: (running ? tone.running : tone.paused).fg }]}>
            {running ? 'ON SHIFT' : 'ON BREAK'}
          </Text>
          <Text variant={typography.display} style={styles.timer}>
            {formatClock(workedMs(s.entry!, s.startAt, s.endAt, now))}
          </Text>
          {startsLater ? (
            <Text variant={typography.body} style={styles.muted}>
              Your time will start automatically at {formatTime(s.start)}.
            </Text>
          ) : (
            <Text variant={typography.body} style={styles.muted}>
              {counting ? `Started ${clockTime(counting, s.timezone)} · ` : ''}ends automatically at {formatTime(s.end)}
            </Text>
          )}
          <Text variant={typography.body} style={styles.muted}>
            {place(s)}
          </Text>
          {pendingEnd === s.entryId ? (
            <Text variant={typography.body} style={[styles.pending, { color: tone.paused.fg }]}>
              Ended offline. It will be saved, with the time you tapped End, once you’re back online.
            </Text>
          ) : (
            <View style={styles.buttons}>
              {running ? (
                <Button mode="outlined" onPress={() => onPause(s)} loading={busy} disabled={busy} style={styles.half}>
                  Break
                </Button>
              ) : (
                <Button onPress={() => onResume(s)} loading={busy} disabled={busy} style={styles.half}>
                  Resume
                </Button>
              )}
              <Button
                mode="outlined"
                textColor={colors.danger}
                onPress={() => onEnd(s)}
                disabled={busy}
                style={styles.half}
              >
                End
              </Button>
            </View>
          )}
        </>
      );
    }
    case 'ready': {
      const s = focus.shift;
      return (
        <>
          <Text variant={typography.label} style={[styles.status, { color: tone.ready.fg }]}>
            TODAY
          </Text>
          <Text variant={typography.h2} style={styles.heading}>
            {shiftTimes(s)}
          </Text>
          <Text variant={typography.body} style={styles.muted}>
            {place(s)}
          </Text>
          <Button onPress={() => onStart(s)} loading={busy} disabled={busy} icon="play" style={styles.primary}>
            Start Shift
          </Button>
        </>
      );
    }
    case 'later-today':
    case 'upcoming': {
      const s = focus.shift;
      const opens = s.startAt - earlyStartMs;
      return (
        <>
          <Text variant={typography.label} style={[styles.status, { color: tone.idle.fg }]}>
            {focus.kind === 'later-today' ? 'LATER TODAY' : `NEXT · ${format(parseISO(s.date), 'EEEE').toUpperCase()}`}
          </Text>
          <Text variant={typography.h2} style={styles.heading}>
            {shiftTimes(s)}
          </Text>
          <Text variant={typography.body} style={styles.muted}>
            {place(s)}
          </Text>
          <Text variant={typography.body} style={styles.hint}>
            You can start from {clockTime(opens, s.timezone)}.
          </Text>
        </>
      );
    }
    case 'done-today':
      // Today's shifts are over. Usually the sheet shows the ended shift's
      // summary instead; this covers the few minutes after a shift ran to its
      // end before the server's close-out makes it final.
      return (
        <>
          <Text variant={typography.label} style={[styles.status, { color: tone.idle.fg }]}>
            TODAY
          </Text>
          <Text variant={typography.h2} style={styles.heading}>
            {formatWorked(focus.workedTodayMs)} worked
          </Text>
          <Text variant={typography.body} style={styles.muted}>
            Your shift ended at {formatTime(focus.shift.end)}. It’s saved automatically.
          </Text>
        </>
      );
    case 'week-over':
      return (
        <>
          <Text variant={typography.label} style={[styles.status, { color: tone.idle.fg }]}>
            THIS WEEK
          </Text>
          <Text variant={typography.h2} style={styles.heading}>
            {formatWorked(focus.workedWeekMs)} worked
          </Text>
          <Text variant={typography.body} style={styles.muted}>
            No more shifts this week.
          </Text>
        </>
      );
    default:
      return (
        <>
          <Text variant={typography.label} style={[styles.status, { color: tone.idle.fg }]}>
            THIS WEEK
          </Text>
          <Text variant={typography.h2} style={styles.heading}>
            No shifts yet
          </Text>
          <Text variant={typography.body} style={styles.hint}>
            When an admin schedules you, your shifts appear here and you can start them from this
            sheet. Start is available {earlyStartMs / 60_000} minutes before each shift.
          </Text>
        </>
      );
  }
}

function ShiftSummary({ shift, now, showOrg, onDone }: { shift: ShiftView; now: number; showOrg: boolean; onDone: () => void }) {
  const { saveNote } = useTimeClock();
  const tone = useAppTheme().colors.timeClock;
  const entry = shift.entry!;
  const [note, setNote] = useState(entry.note ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // When time started counting, not when Start was tapped: an early start
  // shows the scheduled start, matching the hours.
  const first = countingFrom(entry, shift.startAt);
  const lastEnd = entry.segments[entry.segments.length - 1]?.end?.toMillis();
  const worked = workedMs(entry, shift.startAt, shift.endAt, now);
  const changed = note.trim() !== (entry.note ?? '');

  const done = async () => {
    if (changed) {
      setSaving(true);
      const result = await saveNote(entry.id, note);
      setSaving(false);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
    }
    onDone();
  };

  return (
    <Card style={styles.card} mode="contained">
      <Card.Content>
        <Text variant={typography.label} style={[styles.status, { color: tone.idle.fg }]}>
          {entry.correction
            ? 'SHIFT EDITED BY ADMIN'
            : entry.endedBy === 'schedule'
              ? 'SHIFT ENDED AUTOMATICALLY'
              : 'SHIFT ENDED'}
        </Text>
        <Text variant={typography.h4} style={styles.heading}>
          {format(parseISO(shift.date), 'EEEE, MMM d')}
        </Text>
        <Text variant={typography.body} style={styles.muted}>
          {[shift.locationName, showOrg ? shift.orgName : ''].filter(Boolean).join(' · ')}
        </Text>

        <View style={styles.summaryRow}>
          <Text variant={typography.h4}>
            {first ? clockTime(first, shift.timezone) : '—'} → {lastEnd ? clockTime(lastEnd, shift.timezone) : '—'}
          </Text>
          <Text variant={typography.h4} style={styles.total}>
            {formatWorked(worked)}
          </Text>
        </View>

        {entry.correction && (
          <Text variant={typography.body} style={[styles.edited, { color: tone.paused.fg }]}>
            Your admin changed this shift’s time: {entry.correction.reason}
          </Text>
        )}

        <TextInput
          label="Note (optional)"
          value={note}
          onChangeText={setNote}
          mode="outlined"
          multiline
          maxLength={500}
          style={styles.note}
        />
        {message && (
          <Text variant={typography.body} style={styles.error}>
            {message}
          </Text>
        )}
        <Button onPress={done} loading={saving} disabled={saving} style={styles.primary}>
          Done
        </Button>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
  },
  status: {
    fontWeight: fontWeight.bold,
  },
  timer: {
    fontVariant: ['tabular-nums'],
    fontWeight: fontWeight.semibold,
    marginVertical: spacing.xs,
  },
  heading: {
    fontWeight: fontWeight.semibold,
    marginTop: spacing.xs,
  },
  muted: {
    color: colors.textSecondary,
  },
  hint: {
    color: colors.textSecondary,
    marginTop: spacing.md,
  },
  pending: {
    marginTop: spacing.md,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  half: {
    flex: 1,
  },
  primary: {
    marginTop: spacing.lg,
  },
  errorBox: {
    marginTop: spacing.md,
  },
  error: {
    color: colors.danger,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.md,
  },
  total: {
    fontWeight: fontWeight.bold,
  },
  note: {
    backgroundColor: colors.card,
  },
  edited: {
    marginBottom: spacing.md,
  },
  historyButton: {
    marginTop: spacing.lg,
  },

  weekTitle: {
    marginTop: spacing.lg,
  },
});
