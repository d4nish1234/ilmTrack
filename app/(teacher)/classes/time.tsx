import React, { useEffect } from 'react';
import { router } from 'expo-router';
import { TimeClockSheet } from '../../../src/components/timeclock/TimeClockSheet';
import { logEvent } from '../../../src/services/event.service';

/** The Time sheet, opened from the bar on the Classes screen. */
export default function TimeScreen() {
  useEffect(() => logEvent('timesheet_opened'), []);
  return <TimeClockSheet onDone={() => router.back()} />;
}
