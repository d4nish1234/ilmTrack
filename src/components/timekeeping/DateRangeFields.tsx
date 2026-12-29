import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { DateField } from './DateField';
import { endAfterStartMoves } from '../../utils/scheduleTemplates';
import { rangeProblem, type DateRange } from '../../utils/timesheetExport';
import { colors, spacing, typography } from '../../constants/theme';

interface Props {
  range: DateRange;
  onChange: (range: DateRange) => void;
}

/** Which dates: From and To. No quick choices (This week, Last month): kept simple. */
export function DateRangeFields({ range, onChange }: Props) {
  const problem = rangeProblem(range);

  return (
    <View>
      <View style={styles.row}>
        <Text variant={typography.bodyLarge}>From</Text>
        <DateField
          value={range.from}
          onChange={(from) => onChange({ from, to: endAfterStartMoves(range.from, from, range.to) })}
        />
      </View>
      <View style={styles.row}>
        <Text variant={typography.bodyLarge}>To</Text>
        <DateField value={range.to} onChange={(to) => onChange({ ...range, to })} minimumDate={range.from} />
      </View>
      {problem && (
        <Text variant={typography.body} style={styles.error}>
          {problem}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
  },
  error: {
    color: colors.danger,
    marginVertical: spacing.sm,
  },
});
