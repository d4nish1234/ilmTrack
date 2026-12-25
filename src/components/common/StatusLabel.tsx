import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { colors, fontWeight, radius, spacing, statusSoftColor, statusTextColor, typography } from '../../constants/theme';
import { statusText } from '../../utils/statusText';

interface StatusLabelProps {
  /** As stored: 'accepted', 'late'... Sets the colour, and the words. */
  status: string;
  /** Other words in this status's colour, e.g. a homework's rating. */
  children?: string;
}

/** A status, on every screen: a soft fill with the words on it. Not tappable. */
export function StatusLabel({ status, children }: StatusLabelProps) {
  const text = children ?? statusText(status);
  if (!text) return null;
  return (
    <View style={[styles.label, { backgroundColor: statusSoftColor(status) }]}>
      <Text variant={typography.caption} style={[styles.text, { color: statusTextColor(status) }]}>
        {text}
      </Text>
    </View>
  );
}

/** Not a status but the same shape, in the brand's colour: "Viewing". */
export function PlainLabel({ children }: { children: string }) {
  return (
    <View style={[styles.label, { backgroundColor: colors.primarySoft }]}>
      <Text variant={typography.caption} style={[styles.text, { color: colors.primaryDark }]}>
        {children}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  label: {
    // Long words wrap rather than push the row's title out.
    flexShrink: 1,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: spacing.xs,
  },
  text: {
    fontWeight: fontWeight.semibold,
  },
});
