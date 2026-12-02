import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { FieldValues, UseFormWatch } from 'react-hook-form';
import { colors, radius, spacing, typography } from '../../constants/theme';

/**
 * The error from submitting a form ("Incorrect email or password", "Couldn't
 * save"), shown inside the form above its main button. Unlike a snackbar it
 * can't end up behind the keyboard and doesn't time out: it stays until the
 * user edits a field or submits again. Renders nothing when there's no error.
 *
 * Use AppSnackbar for confirmations and for errors that aren't about a form.
 */
export function FormError({ message }: { message: string | null }) {
  useEffect(() => {
    // Android reads the live region below; iOS needs an explicit announcement.
    if (message && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message]);

  if (!message) return null;

  return (
    <View style={styles.box} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <MaterialCommunityIcons name="alert-circle-outline" size={20} color={colors.danger} />
      <Text variant={typography.body} style={styles.text}>
        {message}
      </Text>
    </View>
  );
}

/**
 * State for a FormError that clears itself as soon as any field changes, so a
 * stale "Incorrect password" doesn't sit there while the user retypes it.
 */
export function useFormError<T extends FieldValues>(watch: UseFormWatch<T>) {
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const subscription = watch(() => setError(null));
    return () => subscription.unsubscribe();
  }, [watch]);

  return [error, setError] as const;
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerSoft,
    borderColor: colors.dangerBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  text: {
    flex: 1,
    color: colors.danger,
  },
});
