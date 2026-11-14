import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../../constants/theme';

/**
 * A sheet's buttons (its main action, Cancel or Close), pinned to the bottom
 * below the scrolling form, so they're always in reach however long the form
 * is. Put it after the ScrollView, inside the KeyboardAvoidingView if there is
 * one so it rides above the keyboard.
 *
 * It runs to the very bottom of the screen and takes the home-indicator
 * space itself, so nothing scrolls into view below it: its container must
 * not add the bottom safe area too (a SafeAreaView with `edges={[]}`, or a
 * plain View).
 */
export function SheetFooter({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  // The buttons' own margin already gives spacing.sm below the last one.
  const bottom = Math.max(insets.bottom - spacing.sm, 0);
  return <View style={[styles.footer, { paddingBottom: bottom }]}>{children}</View>;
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
