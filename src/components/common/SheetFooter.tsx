import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, spacing } from '../../constants/theme';

/**
 * A sheet's buttons (its main action, Cancel or Close), pinned to the bottom
 * below the scrolling form, so they're always in reach however long the form
 * is. Put it after the ScrollView, inside the SafeAreaView (edges bottom),
 * and inside the KeyboardAvoidingView if there is one so it rides above the
 * keyboard.
 */
export function SheetFooter({ children }: { children: React.ReactNode }) {
  return <View style={styles.footer}>{children}</View>;
}

const styles = StyleSheet.create({
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.background,
  },
});
