import React from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Searchbar } from 'react-native-paper';
import { colors, control, fontSize } from '../../constants/theme';

interface SearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  /** Margins and the like; the size and look are fixed. */
  style?: StyleProp<ViewStyle>;
  autoCorrect?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
}

/**
 * Every search box in the app: Paper's Searchbar at the shared field size
 * (`control` in constants/theme), grey with a thin border and the app's
 * corners, so it matches the class dropdown beside it. Paper's own is a
 * taller, borderless pill. Use this, never Searchbar directly.
 */
export function SearchField({ style, ...props }: SearchFieldProps) {
  return (
    <Searchbar
      {...props}
      elevation={0}
      style={[styles.bar, style]}
      inputStyle={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  bar: {
    height: control.height,
    borderRadius: control.radius,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: {
    // Paper gives the text a minimum height of 56, taller than the box.
    minHeight: 0,
    paddingVertical: 0,
    fontSize: fontSize.lg,
  },
});
