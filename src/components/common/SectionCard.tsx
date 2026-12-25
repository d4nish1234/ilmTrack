import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { colors, fontWeight, radius, spacing, typography } from '../../constants/theme';
import { Skeleton } from './Skeleton';
import { Tappable } from './Tappable';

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
  /** At the right: a StatusLabel, a button. */
  right?: ReactNode;
  /** Opens something, and so shows a ">". Leave out when it opens nothing. */
  onPress?: () => void;
  /** No line above it: the only thing in its card. */
  alone?: boolean;
}

/** One row of a SectionCard, with a line above it. */
export function CardRow({ title, detail, right, onPress, alone }: CardRowProps) {
  const body = (
    <>
      <View style={styles.text}>
        {title === null ? <Skeleton width="55%" /> : <Text variant={typography.bodyLarge}>{title}</Text>}
        {detail === null && (
          <View style={styles.detailLoading}>
            <Skeleton width="75%" height={10} />
          </View>
        )}
        {!!detail && (
          <Text variant={typography.caption} style={styles.detail} numberOfLines={1} ellipsizeMode="middle">
            {detail}
          </Text>
        )}
      </View>
      {right}
      {onPress && <Icon source="chevron-right" size={24} color={colors.textSecondary} />}
    </>
  );
  return onPress ? (
    <Tappable onPress={onPress} style={[styles.row, alone && styles.alone]}>
      {body}
    </Tappable>
  ) : (
    <View style={[styles.row, alone && styles.alone]}>{body}</View>
  );
}

/** The last row of a list that can grow: "+ Add Parent". */
export function CardAddRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Tappable onPress={onPress} style={styles.row}>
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
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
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
