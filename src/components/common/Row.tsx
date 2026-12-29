import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { colors, spacing, typography } from '../../constants/theme';
import { Skeleton } from './Skeleton';
import { Tappable } from './Tappable';

interface RowProps {
  /** Null while it loads: a grey bar holds its place. */
  title: string | null;
  /** Under the title, smaller: an email, a date. Null while it loads. */
  detail?: string | null;
  /** The detail is a sentence, not an email: up to two lines, cut at the end. */
  wrap?: boolean;
  /** Under the detail, in full: what a teacher wrote. */
  note?: string;
  /** At the left. */
  icon?: string;
  /** The icon and title's colour, for a row that isn't ordinary: Sign Out. */
  color?: string;
  /** At the right: a StatusLabel, a button. */
  right?: ReactNode;
  /** Opens something, and so shows a ">". Leave out when it opens nothing. */
  onPress?: () => void;
  disabled?: boolean;
}

/** One row of a list on a plain page. Put them in Rows, which draws the lines between them. */
export function Row({ title, detail, wrap, note, icon, color, right, onPress, disabled }: RowProps) {
  const body = (
    <>
      {icon && <Icon source={icon} size={24} color={color ?? colors.textSecondary} />}
      <View style={styles.text}>
        {title === null ? <Skeleton width="55%" /> : <Text variant={typography.bodyLarge} style={!!color && { color }}>{title}</Text>}
        {detail === null && (
          <View style={styles.detailLoading}>
            <Skeleton width="75%" height={10} />
          </View>
        )}
        {!!detail && (
          <Text variant={typography.caption} style={styles.detail} numberOfLines={wrap ? 2 : 1} ellipsizeMode={wrap ? 'tail' : 'middle'}>
            {detail}
          </Text>
        )}
        {!!note && (
          <Text variant={typography.caption} style={[styles.detail, styles.italic]}>
            {note}
          </Text>
        )}
      </View>
      {right}
      {onPress && <Icon source="chevron-right" size={24} color={colors.textSecondary} />}
    </>
  );
  return onPress ? (
    <Tappable onPress={onPress} disabled={disabled} style={[styles.row, disabled && styles.disabled]}>
      {body}
    </Tappable>
  ) : (
    <View style={styles.row}>{body}</View>
  );
}

/** The last row of a list that can grow: "+ Add Parent". */
export function AddRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} style={styles.row}>
      <Icon source="plus" size={22} color={colors.primary} />
      <Text variant={typography.label} style={styles.link}>
        {label}
      </Text>
    </Tappable>
  );
}

/** Text in a section where it has no rows, or to explain them. */
export function Note({ children }: { children: ReactNode }) {
  return (
    <Text variant={typography.caption} style={styles.note}>
      {children}
    </Text>
  );
}

/** The name of someone who has signed up: theirs to change, so not a field. */
export function FixedName({ firstName, lastName }: { firstName: string; lastName: string }) {
  return (
    <>
      <View style={styles.names}>
        {[['First Name', firstName], ['Last Name', lastName]].map(([label, value]) => (
          <View key={label} style={styles.name} accessible>
            <Text variant={typography.caption} style={styles.nameLabel}>
              {label}
            </Text>
            <Text variant={typography.bodyLarge}>{value}</Text>
          </View>
        ))}
      </View>
      <Note>{firstName} can change this name in their own Settings.</Note>
    </>
  );
}

const styles = StyleSheet.create({
  link: {
    color: colors.primary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: spacing.sm,
  },
  disabled: {
    opacity: 0.5,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  detail: {
    color: colors.textSecondary,
    marginTop: 2,
  },
  italic: {
    fontStyle: 'italic',
  },
  detailLoading: {
    marginTop: spacing.sm,
  },
  names: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingBottom: spacing.sm,
  },
  name: {
    flex: 1,
  },
  nameLabel: {
    color: colors.textSecondary,
  },
  note: {
    color: colors.textSecondary,
    paddingBottom: spacing.md,
  },
});
