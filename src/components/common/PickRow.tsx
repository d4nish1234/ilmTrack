import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Checkbox, Icon, RadioButton, Text } from 'react-native-paper';
import { colors, spacing, typography } from '../../constants/theme';
import { Skeleton } from './Skeleton';
import { Tappable } from './Tappable';

interface PickRowProps {
  title: string;
  /** Under the title, smaller: an email, a class's teacher. */
  detail?: string;
  /** 'one' shows a circle, 'many' a tick box, 'open' a ">" at the right. */
  pick: 'one' | 'many' | 'open';
  selected?: boolean;
  /** Can't be picked: greyed, with the detail saying why. */
  disabled?: boolean;
  onPress: () => void;
}

/**
 * One thing to pick from a long list (SearchList): a person, class or student.
 * For people the detail is their email, to tell two with one name apart. The
 * whole row is the tap target.
 */
export function PickRow({ title, detail, pick, selected = false, disabled = false, onPress }: PickRowProps) {
  const status = selected ? 'checked' : 'unchecked';
  // Someone without a name is listed by their email; don't say it twice.
  const shownDetail = detail && detail !== title ? detail : undefined;
  return (
    <Tappable
      onPress={onPress}
      disabled={disabled}
      style={[styles.row, disabled && styles.disabled]}
      accessibilityRole={pick === 'open' ? 'button' : pick === 'one' ? 'radio' : 'checkbox'}
      aria-checked={pick === 'open' ? undefined : selected}
      accessibilityLabel={shownDetail ? `${title}, ${shownDetail}` : title}
    >
      {/* The Android look on both: the iOS one shows nothing until it's picked. */}
      {pick !== 'open' && (
        <View pointerEvents="none" style={styles.control}>
          {pick === 'one' ? (
            <RadioButton.Android value={title} status={status} />
          ) : (
            <Checkbox.Android status={status} />
          )}
        </View>
      )}
      <View style={styles.text}>
        <Text variant={typography.bodyLarge}>{title}</Text>
        {!!shownDetail && (
          <Text variant={typography.caption} style={styles.detail} numberOfLines={1} ellipsizeMode="middle">
            {shownDetail}
          </Text>
        )}
      </View>
      {pick === 'open' && <Icon source="chevron-right" size={24} color={colors.textSecondary} />}
    </Tappable>
  );
}

/** Holds a PickRow's place while the list loads. */
export function PickRowSkeleton() {
  return (
    <View style={[styles.row, styles.bars]}>
      <Skeleton width="45%" />
      <Skeleton width="65%" height={10} />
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
  disabled: {
    opacity: 0.5,
  },
  control: {
    marginRight: spacing.sm,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  bars: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  detail: {
    color: colors.textSecondary,
  },
});
