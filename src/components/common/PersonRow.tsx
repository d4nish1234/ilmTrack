import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Checkbox, RadioButton, Text } from 'react-native-paper';
import { colors, spacing, typography } from '../../constants/theme';
import { Skeleton } from './Skeleton';
import { Tappable } from './Tappable';

interface PersonRowProps {
  name: string;
  /** Left out for someone whose email isn't known, e.g. a former member. */
  email?: string;
  selected: boolean;
  /** 'one' shows a circle, 'many' a tick box. */
  pick: 'one' | 'many';
  onPress: () => void;
}

/**
 * Someone to pick, in any list of people: the name, with their email under it
 * to tell two people with one name apart. The whole row is the tap target.
 */
export function PersonRow({ name, email, selected, pick, onPress }: PersonRowProps) {
  const status = selected ? 'checked' : 'unchecked';
  // Someone without a name is listed by their email; don't say it twice.
  const showEmail = !!email && email !== name;
  return (
    <Tappable
      onPress={onPress}
      style={styles.row}
      accessibilityRole={pick === 'one' ? 'radio' : 'checkbox'}
      aria-checked={selected}
      accessibilityLabel={showEmail ? `${name}, ${email}` : name}
    >
      {/* The Android look on both: the iOS one shows nothing until it's picked. */}
      <View pointerEvents="none">
        {pick === 'one' ? (
          <RadioButton.Android value={name} status={status} />
        ) : (
          <Checkbox.Android status={status} />
        )}
      </View>
      <View style={styles.text}>
        <Text variant={typography.bodyLarge}>{name}</Text>
        {showEmail && (
          <Text variant={typography.caption} style={styles.email} numberOfLines={1} ellipsizeMode="middle">
            {email}
          </Text>
        )}
      </View>
    </Tappable>
  );
}

/** Holds a PersonRow's place while the list loads. */
export function PersonRowSkeleton() {
  return (
    <View style={styles.row}>
      <View style={styles.circle}>
        <Skeleton width={20} height={20} />
      </View>
      <View style={[styles.text, styles.bars]}>
        <Skeleton width="45%" />
        <Skeleton width="65%" height={10} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 72,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  text: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  // As wide as the circle or tick box.
  circle: {
    width: 36,
    alignItems: 'center',
  },
  bars: {
    gap: spacing.sm,
  },
  email: {
    color: colors.textSecondary,
  },
});
