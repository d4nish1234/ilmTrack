import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconButton, Text } from 'react-native-paper';
import { Tappable } from '../common';
import { colors, spacing, typography } from '../../constants/theme';
import { useDatePicker } from './DateField';

interface DatePagerProps {
  unit: 'week' | 'month';
  /** The dates shown: "Dec 21 – 27". */
  label: string;
  /** A day in the period shown ('yyyy-MM-dd'), where the calendar opens. */
  value: string;
  /** The last day that can be picked, if there is one. */
  maximumDate?: string;
  isCurrent: boolean;
  /** Go to this week or month. */
  onCurrent: () => void;
  onStep: (by: 1 | -1) => void;
  /** Any day; the screen works out the week or month it is in. */
  onPick: (date: string) => void;
  nextDisabled?: boolean;
}

/**
 * `< dates >`, for every screen that shows a week or a month: the arrows step,
 * tapping the dates goes back to the current one, and the calendar beside
 * them jumps to any other.
 */
export function DatePager({
  unit, label, value, maximumDate, isCurrent, onCurrent, onStep, onPick, nextDisabled,
}: DatePagerProps) {
  const { show, picker } = useDatePicker({ value, onChange: onPick, maximumDate });
  return (
    <View style={styles.pager}>
      <IconButton icon="chevron-left" onPress={() => onStep(-1)} accessibilityLabel={`Previous ${unit}`} />
      <View style={styles.middle}>
        {/* As wide as the calendar button, so the dates stay centred. */}
        <View style={styles.balance} />
        <Tappable
          onPress={onCurrent}
          disabled={isCurrent}
          style={styles.dates}
          accessibilityRole="button"
          accessibilityLabel={`${label}${isCurrent ? `, this ${unit}` : `. Go to this ${unit}`}`}
        >
          <Text variant={typography.h4}>{label}</Text>
          <Text variant={typography.caption} style={styles.muted}>
            {isCurrent ? `This ${unit}` : `Tap for this ${unit}`}
          </Text>
        </Tappable>
        <IconButton
          icon="calendar-month-outline"
          iconColor={colors.primary}
          size={BUTTON - 16}
          onPress={show}
          style={styles.calendar}
          accessibilityLabel={`Choose a ${unit}`}
        />
      </View>
      <IconButton icon="chevron-right" onPress={() => onStep(1)} disabled={nextDisabled} accessibilityLabel={`Next ${unit}`} />
      {picker}
    </View>
  );
}

const BUTTON = 40;

const styles = StyleSheet.create({
  pager: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  middle: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  balance: {
    width: BUTTON,
  },
  dates: {
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs,
  },
  calendar: {
    width: BUTTON,
    height: BUTTON,
    margin: 0,
  },
  muted: {
    color: colors.textSecondary,
  },
});
