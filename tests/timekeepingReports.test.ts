import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import { buildReport, pressedEnd, reportHtml, startResult } from '../src/utils/timekeepingReports';
import { timesheetRows } from '../src/utils/timesheet';
import { zonedTimeToInstant } from '../src/utils/timeclock';
import type { ExportPerson } from '../src/utils/timesheetExport';
import type { Shift, TimeEntry } from '../src/types';

const TZ = 'America/Toronto';
const MIN = 60_000;
const DAY = '2026-12-07';
const at = (time: string, date = DAY) => zonedTimeToInstant(date, time, TZ);
const ts = (ms: number) => Timestamp.fromMillis(ms);
const LATER = at('23:00');

const shift = (id: string, date = DAY): Shift => ({ id, date, start: '16:00', end: '18:00', locationId: 'l1' });

/** A finished 4–6 PM shift, started `late` minutes after 4. */
function entry(id: string, late: number, extra: Partial<TimeEntry> = {}, date = DAY): TimeEntry {
  const start = at('16:00', date) + late * MIN;
  return {
    id, orgId: 'o', teacherId: 't', shiftId: id, date, weekStart: DAY, locationName: 'Main',
    startAt: ts(at('16:00', date)), endAt: ts(at('18:00', date)),
    status: 'done', endedBy: 'teacher', workedMinutes: 120 - Math.max(0, late),
    segments: [{ start: ts(start), end: ts(at('18:00', date)) }],
    ...extra,
  };
}

const rows = (shifts: Shift[], entries: TimeEntry[], now = LATER) =>
  timesheetRows(shifts, entries, new Map([['l1', 'Main']]), TZ, now);
const one = (e: TimeEntry | null, now = LATER) => rows([shift('a')], e ? [e] : [], now)[0];
const person = (name: string, r: ExportPerson['rows']): ExportPerson => ({
  teacher: { uid: name, name, email: '' },
  rows: r,
});

describe('startResult', () => {
  it('is late only past five whole minutes', () => {
    expect(startResult(one(entry('a', -10)), TZ, LATER)).toEqual({ kind: 'on-time' });
    expect(startResult(one(entry('a', 5)), TZ, LATER)).toEqual({ kind: 'on-time' });
    expect(startResult(one(entry('a', 5.9)), TZ, LATER)).toEqual({ kind: 'on-time' });
    expect(startResult(one(entry('a', 6)), TZ, LATER)).toMatchObject({ kind: 'late', minutes: 6 });
  });

  it("leaves out shifts to come, and one on now until it's late", () => {
    expect(startResult(one(null, at('15:00')), TZ, at('15:00'))).toBeNull();
    expect(startResult(one(null, at('16:05')), TZ, at('16:05'))).toBeNull();
    expect(startResult(one(null, at('16:06')), TZ, at('16:06'))).toEqual({ kind: 'not-started' });
    expect(startResult(one(null), TZ, LATER)).toEqual({ kind: 'not-started' });
  });

  it("goes by the teacher's own start after an admin's correction", () => {
    const corrected = entry('a', 0, {
      endedBy: 'admin',
      original: { segments: entry('a', 20).segments, workedMinutes: 100, endedBy: 'teacher' },
    });
    expect(startResult(one(corrected), TZ, LATER)).toMatchObject({ kind: 'late', minutes: 20 });
    expect(startResult(one(entry('a', 0, { endedBy: 'admin', original: null })), TZ, LATER)).toEqual({ kind: 'added' });
  });

  it('leaves out a shift deleted after it was worked', () => {
    expect(startResult(rows([], [entry('a', 20)])[0], TZ, LATER)).toBeNull();
  });
});

describe('pressedEnd', () => {
  it('tells End from a shift that ended by itself, corrections aside', () => {
    expect(pressedEnd(one(entry('a', 0)))).toBe(true);
    expect(pressedEnd(one(entry('a', 0, { endedBy: 'schedule' })))).toBe(false);
    const original = { segments: entry('a', 0).segments, workedMinutes: 120 };
    expect(pressedEnd(one(entry('a', 0, { endedBy: 'admin', original: { ...original, endedBy: 'teacher' } })))).toBe(true);
    expect(pressedEnd(one(entry('a', 0, { endedBy: 'admin', original: { ...original, endedBy: 'schedule' } })))).toBe(false);
  });

  it('leaves out shifts still on, never started, or added by an admin', () => {
    const running = entry('a', 0, { status: 'running', endedBy: undefined, segments: [{ start: ts(at('16:00')), end: null }] });
    expect(pressedEnd(one(running, at('17:00')))).toBeNull();
    expect(pressedEnd(one(running))).toBe(false); // over, about to be closed
    expect(pressedEnd(one(null))).toBeNull();
    expect(pressedEnd(one(entry('a', 0, { original: null })))).toBeNull();
  });
});

describe('buildReport', () => {
  const shifts = ['a', 'b', 'c', 'd'].map((id) => shift(id));
  const mixed = person('Aisha', rows(shifts, [entry('a', 0), entry('b', 10), entry('c', 21)]));
  const good = person('Yusuf', rows([shift('a')], [entry('a', 2)]));
  const idle = person('Zed', []);

  it('counts who started on time, worst first', () => {
    const r = buildReport('on-time', [good, mixed, idle], TZ, LATER);
    expect(r.headline).toBe('2 of 5 shifts started on time (40%)');
    expect(r.breakdown).toEqual(['2 late · 1 not started', '1 of 2 people on time for every shift']);
    expect(r.people.map((p) => p.name)).toEqual(['Aisha', 'Yusuf']);
    expect(r.people[0].summary).toBe('1 of 4 on time · 2 late · 1 not started · 16 min late on average');
    expect(r.people[0].lines.map((l) => l.detail)).toEqual([
      'Started 4:10 PM, 10 min late',
      'Started 4:21 PM, 21 min late',
      'Not started',
    ]);
    expect(r.people[1].lines).toEqual([]);
    expect(r.totals).toEqual(['5', '2', '2', '1', '—', '16 min']);
  });

  it('says what late means, and that a shift starts when Start is pressed', () => {
    const notes = buildReport('on-time', [good], TZ, LATER).notes.join(' ');
    expect(notes).toMatch(/more than 5 minutes/);
    expect(notes).toMatch(/presses Start/);
  });

  it('never rounds up to 100%', () => {
    const many = Array.from({ length: 200 }, (_, i) => shift(`s${i}`));
    const r = buildReport('on-time', [person('A', rows(many, many.map((s, i) => entry(s.id, i ? 0 : 30))))], TZ, LATER);
    expect(r.headline).toContain('(99%)');
  });

  it('counts shifts that ended by themselves', () => {
    const p = person('Aisha', rows(shifts, [entry('a', 0), entry('b', 0, { endedBy: 'schedule' })]));
    const r = buildReport('clock-out', [p], TZ, LATER);
    expect(r.headline).toBe('1 of 2 shifts ended without pressing End (50%)');
    expect(r.people[0].lines.map((l) => l.detail)).toEqual(['Ended by itself at 6:00 PM']);
  });

  it('compares hours over shifts that are over only', () => {
    const p = person('Aisha', rows([...shifts.slice(0, 2), shift('x', '2026-12-08')], [entry('a', 30)]));
    const r = buildReport('hours', [p], TZ, LATER);
    expect(r.headline).toBe('1h 30m worked of 4h scheduled');
    expect(r.totals).toEqual(['4h', '1h 30m', '2h 30m']);
    expect(r.people[0].lines).toHaveLength(2);
  });

  it('has no headline with nothing to report', () => {
    for (const kind of ['on-time', 'clock-out', 'hours'] as const) {
      const r = buildReport(kind, [idle], TZ, LATER);
      expect(r.headline).toBeNull();
      expect(r.people).toEqual([]);
    }
  });
});

describe('reportHtml', () => {
  it('has the numbers and the rules, with names escaped', () => {
    const report = buildReport('on-time', [person('<b>A</b>', rows([shift('a')], [entry('a', 9)]))], TZ, LATER);
    const html = reportHtml({
      orgName: 'A & B', range: { from: DAY, to: DAY }, timezone: TZ, report, preparedAt: 'now',
    });
    expect(html).toContain('A &amp; B');
    expect(html).toContain('&lt;b&gt;A&lt;/b&gt;');
    expect(html).not.toContain('<b>A');
    expect(html).toContain('0 of 1 shift started on time (0%)');
    expect(html).toContain('more than 5 minutes');
    expect(html).toContain('Started 4:09 PM, 9 min late');
  });
});
