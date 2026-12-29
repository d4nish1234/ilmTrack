import React, { type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { colors, radius, spacing, typography } from '../../constants/theme';
import { SectionHeading } from './SectionHeading';

interface FormSectionProps {
  title?: string;
  /** At the right of the title: "Remove". */
  action?: { label: string; onPress: () => void };
  children: ReactNode;
}

/**
 * One section of a form, or of a page about one thing laid out like one
 * (student details, reports): a full white page (`colors.background`), not
 * cards. Its rows are CardRow, CardAddRow and CardNote. Leave a gap of
 * `spacing.lg`.
 */
export function FormSection({ title, action, children }: FormSectionProps) {
  return (
    <View>
      {title && <SectionHeading title={title} action={action} />}
      {children}
    </View>
  );
}

/** What can't be undone, in a red box at the end of a page: a sentence, then the button. */
export function DangerZone({ note, children }: { note: string; children: ReactNode }) {
  return (
    <View style={styles.danger}>
      <SectionHeading title="Danger Zone" danger style={styles.dangerTitle} />
      <Text variant={typography.caption} style={styles.note}>
        {note}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  danger: {
    padding: spacing.lg,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
  },
  dangerTitle: {
    minHeight: 0,
    paddingVertical: 0,
    marginBottom: spacing.sm,
  },
  note: {
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
});
