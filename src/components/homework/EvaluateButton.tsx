import React from 'react';
import { StyleSheet } from 'react-native';
import { IconButton } from 'react-native-paper';
import { colors } from '../../constants/theme';

/** Size of a round action button: the smallest comfortable touch target. */
const SIZE = 44;

/** Evaluate homework: the same round button on the Classes screen and student details. */
export function EvaluateButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <IconButton
      icon="clipboard-check-outline"
      mode="outlined"
      iconColor={colors.primary}
      size={20}
      style={styles.button}
      onPress={onPress}
      accessibilityLabel={label}
    />
  );
}

const styles = StyleSheet.create({
  button: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    margin: 0,
    borderColor: colors.border,
  },
});
