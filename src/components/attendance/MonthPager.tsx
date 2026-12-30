import React from 'react';
import { format, parseISO } from 'date-fns';
import { DatePager } from '../timekeeping/DatePager';
import { monthLabel, monthOf, shiftMonth } from '../../utils/months';

/** `< December 2026 >` over a list of attendance; it stops at this month. */
export function MonthPager({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const today = new Date();
  const thisMonth = monthOf(today);
  return (
    <DatePager
      unit="month"
      label={monthLabel(month)}
      value={month}
      maximumDate={format(today, 'yyyy-MM-dd')}
      isCurrent={month === thisMonth}
      onCurrent={() => onChange(thisMonth)}
      onStep={(by) => onChange(shiftMonth(month, by))}
      onPick={(date) => onChange(monthOf(parseISO(date)))}
      nextDisabled={month >= thisMonth}
    />
  );
}
