import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { colors, spacing } from '../../constants/theme';

/**
 * A sheet's main action (never Cancel or Close: the X does both), pinned to the bottom
 * below the scrolling form, so they're always in reach however long the form
 * is. Put it after the ScrollView, inside the KeyboardAvoidingView if there is
 * one so it rides above the keyboard.
 *
 * It runs to the very bottom of the screen and takes the home-indicator
 * space itself, so nothing scrolls into view below it: its container must
 * not add the bottom safe area too (a SafeAreaView with `edges={[]}`, or a
 * plain View). With the keyboard up, the keyboard covers the home indicator,
 * so the footer drops that space and sits just above the keyboard.
 */
export function SheetFooter({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardState((state) => state.isVisible);
  // The buttons' own margin already gives spacing.sm below the last one.
  const bottom = keyboardUp ? 0 : Math.max(insets.bottom - spacing.sm, 0);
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
