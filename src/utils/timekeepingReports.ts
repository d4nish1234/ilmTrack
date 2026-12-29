/**
 * The Timekeeping reports for org admins: who starts on time, whose shifts
 * ended by themselves, and worked against scheduled hours. Pure, so it is
 * unit-tested directly (tests/timekeepingReports.test.ts).
 *
 * `buildReport` turns timesheet rows into words and table cells; the screen
 * and the PDF only lay them out, so the two always say the same thing.
 */
import { format, parseISO } from 'date-fns';
import { formatDuration, formatTime } from './timekeeping';
import { wallTime, zonedTimeToInstant } from './timeclock';
import type { TimesheetRow } from './timesheet';
import { PDF_STYLE, escapeHtml, personTotals, rangeLabel, type DateRange, type ExportPerson } from './timesheetExport';

/** Started more than this many whole minutes after the shift's start is late. */
export const LATE_AFTER_MINUTES = 5;

export type ReportKind = 'on-time' | 'clock-out' | 'hours';

/** The reports to choose from, as listed. `detail` says what each tells you. */
export const REPORT_KINDS: { key: ReportKind; label: string; detail: string }[] = [
  { key: 'on-time', label: 'On Time Report', detail: 'Who started on time, late or not at all' },
  { key: 'clock-out', label: 'Clock Out Report', detail: 'Shifts that ended without pressing End' },
  { key: 'hours', label: 'Hours Report', detail: 'Worked against scheduled, per person' },
];

export type StartResult =
  | { kind: 'on-time' }
  | { kind: 'late'; minutes: number; startedAt: number }
  | { kind: 'not-started' }
  /** An admin entered the hours; the teacher never pressed Start. */
  | { kind: 'added' };

/**
 * How a shift was started, or null when it doesn't count: still to come, on
 * for less than the grace period, or deleted from the schedule. An admin's
 * correction doesn't change it: the teacher's own start is in `original`.
 */
export function startResult(row: TimesheetRow, timeZone: string, now: number): StartResult | null {
  if (row.removed || row.status === 'upcoming') return null;
  const { entry } = row;
  if (!entry) {
    const minutes = Math.floor((now - zonedTimeToInstant(row.date, row.start, timeZone)) / 60_000);
    return row.status === 'late' && minutes <= LATE_AFTER_MINUTES ? null : { kind: 'not-started' };
  }
  if (entry.original === null) return { kind: 'added' };
  const startedAt = (entry.original?.segments ?? entry.segments)[0]?.start.toMillis();
  if (startedAt === undefined) return { kind: 'not-started' };
  const minutes = Math.floor((startedAt - entry.startAt.toMillis()) / 60_000);
  return minutes > LATE_AFTER_MINUTES ? { kind: 'late', minutes, startedAt } : { kind: 'on-time' };
}

/**
 * Whether the teacher pressed End, or null when it doesn't count: not over
 * yet, never started by them, or deleted from the schedule.
 */
export function pressedEnd(row: TimesheetRow): boolean | null {
  const { entry } = row;
  if (row.removed || !entry || entry.original === null || row.status !== 'worked') return null;
  // Over but not closed yet (the close-out job is about to) has no endedBy.
  return (entry.original ? entry.original.endedBy : entry.endedBy) === 'teacher';
}

/** One shift under a person: 'Mon, Dec 7 · 4:00 PM – 6:00 PM', 'Started 4:12 PM, 12 min late'. */
export interface ReportLine {
  key: string;
  shift: string;
  detail: string;
}

export interface ReportPerson {
  uid: string;
  name: string;
  /** Under their name on screen. */
  summary: string;
  /** Their row in the PDF, after the name. */
  cells: string[];
  lines: ReportLine[];
}

export interface Report {
  title: string;
  /** '42 of 50 shifts started on time (84%)'; null with nothing to report. */
  headline: string | null;
  /** Smaller, under the headline. */
  breakdown: string[];
  /** How to read it: what counts as late, and so on. */
  notes: string[];
  columns: string[];
  totals: string[];
  /** What the shifts listed under each person are. */
  linesTitle: string;
  people: ReportPerson[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Rounded down, so 100% is only ever all of them. */
const percent = (part: number, whole: number) => (whole ? `${Math.floor((part / whole) * 100)}%` : '—');
const hours = (minutes: number) => (minutes === 0 ? '0h' : formatDuration(minutes));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const average = (values: number[]) => Math.round(sum(values) / values.length);

function line(row: TimesheetRow, detail: string): ReportLine {
  return {
    key: `${row.date}_${row.shiftId}`,
    shift: `${format(parseISO(row.date), 'EEE, MMM d')} · ${formatTime(row.start)} – ${formatTime(row.end)}`,
    detail,
  };
}

/** Most to look at first, then by name. */
const worstFirst = (a: { bad: number; person: ReportPerson }, b: { bad: number; person: ReportPerson }) =>
  b.bad - a.bad || a.person.name.localeCompare(b.person.name);

function onTimeReport(people: ExportPerson[], timeZone: string, now: number): Report {
  const results = people
    .map(({ teacher, rows }) => {
      const shifts = rows.flatMap((row) => {
        const result = startResult(row, timeZone, now);
        return result ? [{ row, result }] : [];
      });
      const count = (kind: StartResult['kind']) => shifts.filter((s) => s.result.kind === kind).length;
      return {
        teacher,
        shifts,
        onTime: count('on-time'),
        late: shifts.flatMap(({ result }) => (result.kind === 'late' ? [result.minutes] : [])),
        notStarted: count('not-started'),
        added: count('added'),
      };
    })
    .filter((p) => p.shifts.length > 0);

  const all = {
    shifts: sum(results.map((p) => p.shifts.length)),
    onTime: sum(results.map((p) => p.onTime)),
    late: results.flatMap((p) => p.late),
    notStarted: sum(results.map((p) => p.notStarted)),
    added: sum(results.map((p) => p.added)),
  };
  const always = results.filter((p) => p.onTime === p.shifts.length).length;
  const cells = (p: typeof all) => [
    String(p.shifts),
    String(p.onTime),
    String(p.late.length || '—'),
    String(p.notStarted || '—'),
    String(p.added || '—'),
    p.late.length ? `${average(p.late)} min` : '—',
  ];
  const parts = (p: Omit<typeof all, 'shifts'>) =>
    [
      p.late.length ? `${p.late.length} late` : '',
      p.notStarted ? `${p.notStarted} not started` : '',
      p.added ? `${p.added} added by admin` : '',
    ].filter(Boolean);

  return {
    title: 'On Time Report',
    headline: all.shifts
      ? `${all.onTime} of ${plural(all.shifts, 'shift')} started on time (${percent(all.onTime, all.shifts)})`
      : null,
    breakdown: [
      parts(all).join(' · '),
      `${always} of ${plural(results.length, 'person', 'people')} on time for every shift`,
    ].filter(Boolean),
    notes: [
      `Late means started more than ${LATE_AFTER_MINUTES} minutes after the shift's start time.`,
      "A shift starts when the teacher presses Start in the app, which may be after they arrived.",
      "If an admin changed the hours, the teacher's own start still counts. Hours an admin added for a shift the teacher never started show as added by admin.",
    ],
    columns: ['Shifts', 'On time', 'Late', 'Not started', 'Added by admin', 'Average late'],
    totals: cells(all),
    linesTitle: 'Late and missed shifts',
    people: results
      .map((p) => ({
        bad: p.late.length + p.notStarted + p.added,
        person: {
          uid: p.teacher.uid,
          name: p.teacher.name,
          summary: [
            `${p.onTime} of ${p.shifts.length} on time`,
            ...parts(p),
            p.late.length ? `${average(p.late)} min late on average` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          cells: cells({ ...p, shifts: p.shifts.length }),
          lines: p.shifts.flatMap(({ row, result }) => {
            if (result.kind === 'on-time') return [];
            if (result.kind === 'not-started') return [line(row, 'Not started')];
            if (result.kind === 'added') return [line(row, 'Not started. Hours added by admin')];
            // The start it was measured against, in case the shift was moved since.
            const measured = { ...row, start: wallTime(row.entry!.startAt.toMillis(), timeZone), end: wallTime(row.entry!.endAt.toMillis(), timeZone) };
            return [line(measured, `Started ${formatTime(wallTime(result.startedAt, timeZone))}, ${result.minutes} min late`)];
          }),
        },
      }))
      .sort(worstFirst)
      .map((p) => p.person),
  };
}

function clockOutReport(people: ExportPerson[]): Report {
  const results = people
    .map(({ teacher, rows }) => {
      const ended = rows.filter((r) => pressedEnd(r) !== null);
      return { teacher, ended, alone: ended.filter((r) => pressedEnd(r) === false) };
    })
    .filter((p) => p.ended.length > 0);
  const total = sum(results.map((p) => p.ended.length));
  const alone = sum(results.map((p) => p.alone.length));
  const cells = (shifts: number, byItself: number) => [
    String(shifts),
    String(shifts - byItself),
    String(byItself || '—'),
  ];

  return {
    title: 'Clock Out Report',
    headline: total ? `${alone} of ${plural(total, 'shift')} ended without pressing End (${percent(alone, total)})` : null,
    breakdown: [],
    notes: [
      "When a teacher doesn't press End, the shift ends by itself at its scheduled time and is counted as worked until then.",
      'They may have stayed to the end, or left early and forgotten. Only shifts the teacher started are counted.',
    ],
    columns: ['Shifts', 'Pressed End', 'Ended by itself'],
    totals: cells(total, alone),
    linesTitle: 'Shifts that ended by themselves',
    people: results
      .map((p) => ({
        bad: p.alone.length,
        person: {
          uid: p.teacher.uid,
          name: p.teacher.name,
          summary: p.alone.length
            ? `${p.alone.length} of ${plural(p.ended.length, 'shift')} ended by ${p.ended.length === 1 ? 'itself' : 'themselves'}`
            : `Pressed End every time (${plural(p.ended.length, 'shift')})`,
          cells: cells(p.ended.length, p.alone.length),
          lines: p.alone.map((r) => line(r, `Ended by itself at ${formatTime(r.end)}`)),
        },
      }))
      .sort(worstFirst)
      .map((p) => p.person),
  };
}

function hoursReport(people: ExportPerson[]): Report {
  const results = people
    .map(({ teacher, rows }) => {
      // Only shifts that are over: one still to come isn't hours missed.
      const over = rows.filter((r) => r.status === 'worked' || r.status === 'not-started');
      return { teacher, over, ...personTotals(over) };
    })
    .filter((p) => p.over.length > 0);
  const scheduled = sum(results.map((p) => p.scheduledMinutes));
  const worked = sum(results.map((p) => p.workedMinutes));
  const cells = (s: number, w: number) => [hours(s), hours(w), s > w ? hours(s - w) : '—'];

  return {
    title: 'Hours Report',
    headline: results.length ? `${hours(worked)} worked of ${hours(scheduled)} scheduled` : null,
    breakdown: [],
    notes: ['Only shifts that are over are counted. Hours include any changes made by an admin.'],
    columns: ['Scheduled', 'Worked', 'Short by'],
    totals: cells(scheduled, worked),
    linesTitle: 'Shifts',
    people: results
      .map((p) => ({
        bad: p.scheduledMinutes - p.workedMinutes,
        person: {
          uid: p.teacher.uid,
          name: p.teacher.name,
          summary: `${hours(p.workedMinutes)} worked of ${hours(p.scheduledMinutes)} scheduled`,
          cells: cells(p.scheduledMinutes, p.workedMinutes),
          lines: p.over.map((r) =>
            line(
              r,
              r.status === 'not-started'
                ? 'Not started'
                : `Worked ${hours(r.workedMinutes)}${r.removed ? '. Shift since removed' : ` of ${hours(r.scheduledMinutes)}`}`
            )
          ),
        },
      }))
      .sort(worstFirst)
      .map((p) => p.person),
  };
}

export function buildReport(kind: ReportKind, people: ExportPerson[], timeZone: string, now: number): Report {
  switch (kind) {
    case 'on-time':
      return onTimeReport(people, timeZone, now);
    case 'clock-out':
      return clockOutReport(people);
    case 'hours':
      return hoursReport(people);
  }
}

interface ReportHtmlInput {
  orgName: string;
  range: DateRange;
  timezone: string;
  report: Report;
  preparedAt: string;
}

/** The report as HTML for expo-print: the summary, how to read it, then each person's shifts. */
export function reportHtml({ orgName, range, timezone, report, preparedAt }: ReportHtmlInput): string {
  const cells = (values: string[]) => values.map((v) => `<td class="num">${escapeHtml(v)}</td>`).join('');
  const withLines = report.people.filter((p) => p.lines.length > 0);

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>${PDF_STYLE}</style>
</head>
<body>
  <h1>${escapeHtml(report.title)}</h1>
  <div class="meta">
    ${escapeHtml(orgName)} · ${escapeHtml(rangeLabel(range))}<br>
    Times are ${escapeHtml(timezone)} · Prepared ${escapeHtml(preparedAt)}
  </div>

  <section class="summary">
    <h2>${escapeHtml(report.headline ?? 'No shifts to report in these dates.')}</h2>
    ${report.headline ? report.breakdown.map((b) => `<div class="sub">${escapeHtml(b)}</div>`).join('') : ''}
    <div class="sub">${report.notes.map(escapeHtml).join('<br>')}</div>
    <table>
      <thead><tr><th>Person</th>${report.columns.map((c) => `<th class="num">${escapeHtml(c)}</th>`).join('')}</tr></thead>
      <tbody>${report.people.map((p) => `<tr><td>${escapeHtml(p.name)}</td>${cells(p.cells)}</tr>`).join('')}</tbody>
      <tfoot><tr><td>Total</td>${cells(report.totals)}</tr></tfoot>
    </table>
  </section>
  ${withLines.length ? `<h2>${escapeHtml(report.linesTitle)}</h2>` : ''}
  ${withLines
    .map(
      (p) => `
  <section class="person">
    <table>
      <thead><tr><th colspan="2">${escapeHtml(p.name)}</th></tr></thead>
      <tbody>${p.lines.map((l) => `<tr><td>${escapeHtml(l.shift)}</td><td>${escapeHtml(l.detail)}</td></tr>`).join('')}</tbody>
    </table>
  </section>`
    )
    .join('')}
</body>
</html>`;
}
