import React from 'react';
import { StyleSheet } from 'react-native';
import { Snackbar, Portal } from 'react-native-paper';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { colors } from '../../constants/theme';

interface AppSnackbarProps {
  type?: 'error' | 'success';
  message: string | null;
  onDismiss: () => void;
  wrapInPortal?: boolean;
}

export function AppSnackbar({
  type = 'error',
  message,
  onDismiss,
  wrapInPortal = true,
}: AppSnackbarProps) {
  // Paper pins the snackbar to the bottom of the screen, which is under the
  // keyboard whenever one is open. Lift it by the keyboard's height.
  const keyboardHeight = useKeyboardState((state) => (state.isVisible ? state.height : 0));

  const snackbar = (
    <Snackbar
      visible={!!message}
      onDismiss={onDismiss}
      duration={type === 'success' ? 2000 : 4000}
      style={type === 'success' ? styles.success : undefined}
      wrapperStyle={keyboardHeight ? { bottom: keyboardHeight } : undefined}
    >
      {message}
    </Snackbar>
  );

  if (wrapInPortal) {
    return <Portal>{snackbar}</Portal>;
  }

  return snackbar;
}

const styles = StyleSheet.create({
  success: {
    backgroundColor: colors.success,
  },
});
