import { describe, expect, it } from 'vitest';
import { monthLabel, monthOf, monthRange, shiftMonth } from '../src/utils/months';

describe('months', () => {
  it('is named by its first day, whatever day it is', () => {
    expect(monthOf(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-01');
    expect(monthOf(new Date(2026, 11, 1, 0, 0))).toBe('2026-12-01');
    expect(monthLabel('2026-12-01')).toBe('December 2026');
  });

  it('steps across a new year', () => {
    expect(shiftMonth('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonth('2027-01-01', -1)).toBe('2026-12-01');
  });

  it('runs from the first moment to the last, in a short month too', () => {
    const { start, end } = monthRange('2028-02-01');
    expect(start).toEqual(new Date(2028, 1, 1, 0, 0, 0, 0));
    expect(end).toEqual(new Date(2028, 1, 29, 23, 59, 59, 999));
  });
});
