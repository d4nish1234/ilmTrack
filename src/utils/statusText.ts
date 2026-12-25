/**
 * The words shown for a stored status, the same on every screen ("Status
 * words" in CLAUDE.md). Only what's shown changes: never store these.
 */
const WORDS: Record<string, string> = {
  accepted: 'Signed up',
  pending: 'Invited',
  sent: 'Invited',
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  excused: 'Excused',
  assigned: 'Assigned',
  completed: 'Completed',
  incomplete: 'Incomplete',
};

export const statusText = (status: string | null | undefined): string => WORDS[status ?? ''] ?? '';
