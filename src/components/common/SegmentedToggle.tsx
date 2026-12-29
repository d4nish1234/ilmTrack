import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SegmentedButtons, useTheme } from 'react-native-paper';
import { colors, spacing } from '../../constants/theme';

type Button = React.ComponentProps<typeof SegmentedButtons>['buttons'][number];

interface Props {
  value: string;
  onValueChange: (value: string) => void;
  buttons: Button[];
  style?: StyleProp<ViewStyle>;
}

// Paper's MD3 segmented buttons: a 1 px outline, corners 5 × roundness.
const OUTLINE = 1;

/**
 * Paper's SegmentedButtons, single-select. Use it instead of SegmentedButtons
 * everywhere.
 *
 * It looks the same, but the segments draw no borders of their own. Paper
 * gives each segment a border with rounded corners on one side only, and iOS
 * draws such a border as a stretched image: when the view is resized after it
 * was first drawn (a sheet sized to its contents), the image stretches with it
 * and the grey edge smears into a fade. Here one frame with uniform corners
 * draws the outline, the dividers are 1 px gaps showing the frame's colour
 * through, and every segment is filled.
 */
export function SegmentedToggle({ value, onValueChange, buttons, style }: Props) {
  const { roundness } = useTheme();

  return (
    <View style={[styles.frame, { borderRadius: 5 * roundness }, style]}>
      <SegmentedButtons
        value={value}
        onValueChange={onValueChange}
        style={styles.row}
        buttons={buttons.map((b) => ({
          ...b,
          // Paper's side padding would cut words short when there are four.
          labelStyle: buttons.length > 3 ? styles.tightLabel : undefined,
          style: [
            styles.segment,
            { backgroundColor: b.value === value ? colors.primarySoft : colors.card },
            b.style,
          ],
        }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    borderWidth: OUTLINE,
    borderColor: colors.border,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    gap: OUTLINE,
  },
  tightLabel: {
    marginHorizontal: -spacing.md,
  },
  segment: {
    borderWidth: 0,
    borderRadius: 0,
  },
});
