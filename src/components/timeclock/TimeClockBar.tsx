import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTimeClock } from '../../contexts/TimeClockContext';
import { barContent } from '../../utils/timeclock';
import { fontWeight, radius, spacing, typography, useAppTheme } from '../../constants/theme';

/**
 * One slim row on the Classes screen, so the student list keeps its room.
 * Its colour says where the teacher stands — green on shift, amber on break,
 * teal when a shift can be started, grey otherwise — and a tap opens the Time
 * sheet. Shown when the selected class's organization has timekeeping on,
 * even before the teacher is scheduled, so they know it exists; also while a
 * shift is open anywhere, and for org admins with no classes. Hidden
 * otherwise (utils/timeclock.ts timeClockScope).
 */
export function TimeClockBar() {
  const { focus, now, pendingEndId } = useTimeClock();
  const { colors } = useAppTheme();
  if (focus.kind === 'none') return null;

  const { tone, icon, label, action } = barContent(focus, now, pendingEndId);
  const { bg, fg } = colors.timeClock[tone];
  return (
    <Pressable
      onPress={() => router.push('/(teacher)/classes/time')}
      style={({ pressed }) => [styles.bar, { backgroundColor: bg, opacity: pressed ? 0.7 : 1 }]}
      accessibilityRole="button"
      accessibilityLabel={`${label}. Open time clock.`}
    >
      <MaterialCommunityIcons name={icon as keyof typeof MaterialCommunityIcons.glyphMap} size={18} color={fg} />
      <Text variant={typography.body} style={[styles.label, { color: fg }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.right}>
        {!!action && (
          <Text variant={typography.label} style={{ color: fg }}>
            {action}
          </Text>
        )}
        <MaterialCommunityIcons name="chevron-right" size={18} color={fg} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    // Tall enough to tap easily. Its own gap above, the same as the search
    // has below it, so it isn't flush under the header when there's no
    // class picker (no classes yet, or still loading).
    minHeight: 40,
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    borderRadius: radius.md,
    gap: spacing.sm,
  },
  label: {
    flex: 1,
    fontWeight: fontWeight.semibold,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
});
