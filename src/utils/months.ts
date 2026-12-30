import { addMonths, endOfMonth, format, parseISO, startOfMonth } from 'date-fns';

/** A month is its first day, 'yyyy-MM-01', on the phone's own calendar. */
export const monthOf = (date: Date): string => format(startOfMonth(date), 'yyyy-MM-dd');

export const shiftMonth = (month: string, by: number): string => monthOf(addMonths(parseISO(month), by));

/** Its first and last moments, for a query. */
export const monthRange = (month: string): { start: Date; end: Date } => ({
  start: startOfMonth(parseISO(month)),
  end: endOfMonth(parseISO(month)),
});

export const monthLabel = (month: string): string => format(parseISO(month), 'MMMM yyyy');
