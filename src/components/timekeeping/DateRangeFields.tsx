import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Chip, Text } from 'react-native-paper';
import { DateField } from './DateField';
import { endAfterStartMoves } from '../../utils/scheduleTemplates';
import { RANGE_PRESETS, matchingPreset, presetRange, rangeProblem, type DateRange } from '../../utils/timesheetExport';
import { colors, spacing, typography } from '../../constants/theme';

interface Props {
  range: DateRange;
  onChange: (range: DateRange) => void;
  /** Today at the organization, 'yyyy-MM-dd'. */
  today: string;
}

/** Which dates: This week / Last week / This month / Last month, or From and To. */
export function DateRangeFields({ range, onChange, today }: Props) {
  const preset = matchingPreset(range, today);
  const problem = rangeProblem(range);

  return (
    <View>
      <View style={styles.chips}>
        {RANGE_PRESETS.map(({ key, label }) => (
          <Chip
            key={key}
            selected={preset === key}
            showSelectedOverlay
            onPress={() => onChange(presetRange(key, today))}
            style={styles.chip}
            accessibilityLabel={`${label}${preset === key ? ', selected' : ''}`}
          >
            {label}
          </Chip>
        ))}
      </View>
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: spacing.sm,
  },
  chip: {
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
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
