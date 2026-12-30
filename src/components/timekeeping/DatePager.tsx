import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconButton, Text } from 'react-native-paper';
import { Tappable } from '../common';
import { colors, fontWeight, spacing, typography } from '../../constants/theme';
import { useDatePicker } from './DateField';

interface DatePagerProps {
  /** What a step is, for screen readers: "Previous week". */
  unit: 'week' | 'month';
  /** The dates shown: "Dec 21 – 27". */
  label: string;
  /** A day in the period shown ('yyyy-MM-dd'), where the calendar opens. */
  value: string;
  /** The last day that can be picked. */
  maximumDate?: string;
  onStep: (by: 1 | -1) => void;
  /** Any day; the screen works out the week or month it is in. */
  onPick: (date: string) => void;
  nextDisabled?: boolean;
}

/** `< dates >`: the arrows step one period, and the dates open the calendar to jump to any other. */
export function DatePager({ unit, label, value, maximumDate, onStep, onPick, nextDisabled }: DatePagerProps) {
  const { show, picker } = useDatePicker({ value, onChange: onPick, maximumDate });
  return (
    <View style={styles.pager}>
      <IconButton icon="chevron-left" onPress={() => onStep(-1)} accessibilityLabel={`Previous ${unit}`} />
      <Tappable onPress={show} style={styles.dates} accessibilityRole="button" accessibilityLabel={`${label}. Choose a ${unit}`}>
        <Text variant={typography.h4} style={styles.label}>
          {label}
        </Text>
      </Tappable>
      <IconButton icon="chevron-right" onPress={() => onStep(1)} disabled={nextDisabled} accessibilityLabel={`Next ${unit}`} />
      {picker}
    </View>
  );
}

const styles = StyleSheet.create({
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dates: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  label: {
    color: colors.primary,
    fontWeight: fontWeight.semibold,
  },
});
