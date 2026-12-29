import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from 'react-native-paper';
import { colors, fontWeight, spacing, typography } from '../../constants/theme';
import { Tappable } from './Tappable';

interface SectionHeadingProps {
  title: string;
  /** At the right of the title: "View All". */
  action?: { label: string; onPress: () => void };
  /** The Danger Zone: a red title. */
  danger?: boolean;
  /** `inset` on a page whose rows run edge to edge. */
  inset?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The title of a section, the same on every screen: inside a card
 * (SectionCard), on a form (FormSection), or above plain rows. Never Paper's
 * List.Subheader or Card.Title, or a Text of your own.
 */
export function SectionHeading({ title, action, danger, inset, style }: SectionHeadingProps) {
  return (
    <View style={[styles.header, inset && styles.inset, style]}>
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
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    // For a title that takes two lines.
    paddingVertical: spacing.sm,
  },
  inset: {
    paddingHorizontal: spacing.lg,
  },
  title: {
    flexShrink: 1,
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
});
