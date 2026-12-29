import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { colors, fontWeight, radius, spacing, typography } from '../../constants/theme';
import { Skeleton } from './Skeleton';
import { Tappable } from './Tappable';

/**
 * The look of a white card on a grey page. SectionCard has it; use it directly
 * only for a long list, as a FlatList's contentContainerStyle.
 */
export const cardSurface = {
  backgroundColor: colors.card,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colors.border,
  overflow: 'hidden',
} as const;

interface SectionCardProps {
  title?: string;
  /** At the right of the title: "View All". */
  action?: { label: string; onPress: () => void };
  /** The Danger Zone: a red title. */
  danger?: boolean;
  children: ReactNode;
}

/**
 * One section of a screen: a white card, on a grey page (`colors.surface`).
 * Its rows are CardRows. Leave a gap of `spacing.md` between cards.
 */
export function SectionCard({ title, action, danger, children }: SectionCardProps) {
  return (
    <View style={styles.card}>
      {title && (
        <View style={styles.header}>
          <Text variant={typography.h4} style={[styles.title, danger && styles.danger]} accessibilityRole="header">
            {title}
          </Text>
          {action && (
            <Tappable onPress={action.onPress} style={styles.action} accessibilityLabel={`${action.label}: ${title}`}>
              <Text variant={typography.label} style={styles.link}>
                {action.label}
              </Text>
            </Tappable>
          )}
        </View>
      )}
      {children}
    </View>
  );
}

interface CardRowProps {
  /** Null while it loads: a grey bar holds its place. */
  title: string | null;
  /** Under the title, smaller: an email, a date. Null while it loads. */
  detail?: string | null;
  /** The detail is a sentence, not an email: up to two lines, cut at the end. */
  wrap?: boolean;
  /** At the left. */
  icon?: string;
  /** The icon and title's colour, for a row that isn't ordinary: Sign Out. */
  color?: string;
  /** At the right: a StatusLabel, a button. */
  right?: ReactNode;
  /** Opens something, and so shows a ">". Leave out when it opens nothing. */
  onPress?: () => void;
  disabled?: boolean;
  /** No line above it: the first thing in a card with no title. */
  alone?: boolean;
}

/** One row of a SectionCard, with a line above it. */
export function CardRow({ title, detail, wrap, icon, color, right, onPress, disabled, alone }: CardRowProps) {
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
      </View>
      {right}
      {onPress && <Icon source="chevron-right" size={24} color={colors.textSecondary} />}
    </>
  );
  return onPress ? (
    <Tappable onPress={onPress} disabled={disabled} style={[styles.row, alone && styles.alone, disabled && styles.disabled]}>
      {body}
    </Tappable>
  ) : (
    <View style={[styles.row, alone && styles.alone]}>{body}</View>
  );
}

/** The last row of a list that can grow: "+ Add Parent". */
export function CardAddRow({ label, onPress, alone }: { label: string; onPress: () => void; alone?: boolean }) {
  return (
    <Tappable onPress={onPress} style={[styles.row, alone && styles.alone]}>
      <Icon source="plus" size={22} color={colors.primary} />
      <Text variant={typography.label} style={styles.link}>
        {label}
      </Text>
    </Tappable>
  );
}

/** Text in a card where it has no rows, or to explain them. */
export function CardNote({ children }: { children: ReactNode }) {
  return (
    <Text variant={typography.caption} style={styles.note}>
      {children}
    </Text>
  );
}

/** The name of someone who has signed up: theirs to change, so not a field. */
export function CardFixedName({ firstName, lastName }: { firstName: string; lastName: string }) {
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
      <CardNote>{firstName} can change this name in their own Settings.</CardNote>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    ...cardSurface,
    paddingHorizontal: spacing.lg,
    paddingVertical: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  title: {
    fontWeight: fontWeight.semibold,
  },
  danger: {
    color: colors.danger,
  },
  action: {
    minHeight: 44,
    justifyContent: 'center',
    paddingLeft: spacing.lg,
  },
  link: {
    color: colors.primary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  alone: {
    borderTopWidth: 0,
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
