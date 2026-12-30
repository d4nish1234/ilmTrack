import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { format } from 'date-fns';
import { StatusLabel } from '../common';
import type { Attendance } from '../../types';
import { colors, spacing, typography } from '../../constants/theme';

/**
 * One day in a month of attendance, laid out like a shift on Past Weeks: the
 * day, whose it is (for a parent) and any note, then the status and, for a
 * teacher, its menu.
 */
export function AttendanceRow({ record, name, menu }: { record: Attendance; name?: string; menu?: ReactNode }) {
  const date = record.date?.toDate();
  return (
    <View style={styles.row}>
      <View style={styles.day} accessible accessibilityLabel={date ? format(date, 'EEEE, MMMM d') : 'Today'}>
        <Text variant={typography.h5}>{date ? format(date, 'EEE') : 'Today'}</Text>
        {date && (
          <Text variant={typography.caption} style={styles.muted}>
            {format(date, 'd')}
          </Text>
        )}
      </View>
      <View style={styles.main}>
        {name && <Text variant={typography.body}>{name}</Text>}
        {record.notes && (
          <Text variant={typography.caption} style={styles.muted}>
            {record.notes}
          </Text>
        )}
      </View>
      <StatusLabel status={record.status} />
      {menu}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: spacing.sm,
  },
  day: {
    width: 44,
  },
  main: {
    flex: 1,
    marginRight: spacing.sm,
  },
  muted: {
    color: colors.textSecondary,
  },
});
