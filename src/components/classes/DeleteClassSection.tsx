import React, { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Divider, Text } from 'react-native-paper';
import { Button } from '../common';
import { deleteClass } from '../../services/class.service';
import { serverMessage } from '../../utils/serverError';
import { colors, fontWeight, radius, spacing, typography } from '../../constants/theme';

interface DeleteClassSectionProps {
  classId: string;
  className: string;
  /** Deleted; the confirmation is still up. */
  onDeleted?: () => void;
  /** The confirmation was closed: leave the screen. */
  onClose: () => void;
  onError: (message: string) => void;
}

/**
 * The Danger Zone at the end of a class's screen. Show it only to whoever may
 * delete the class: a school's admins for the school's class, otherwise its
 * owner (deleteClassData checks the same).
 */
export function DeleteClassSection({ classId, className, onDeleted, onClose, onError }: DeleteClassSectionProps) {
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    setDeleting(true);
    try {
      await deleteClass(classId);
      onDeleted?.();
      Alert.alert('Class Deleted', 'The class and all its records have been deleted.', [{ text: 'OK', onPress: onClose }], {
        cancelable: false,
      });
    } catch (err) {
      console.error('Error deleting class:', err);
      onError(serverMessage(err, 'Failed to delete class. Please try again.'));
      setDeleting(false);
    }
  };

  const confirm = () =>
    Alert.alert(
      `Delete ${className}?`,
      "This permanently deletes its homework and attendance, and every student who isn't in another class. This action cannot be undone.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: remove },
      ]
    );

  return (
    <>
      <Divider style={styles.divider} />
      <View style={styles.zone}>
        <Text variant={typography.h4} style={styles.title}>
          Danger Zone
        </Text>
        <Text variant={typography.caption} style={styles.note}>
          Deleting this class permanently deletes its homework and attendance, and every student who isn&apos;t in another class.
        </Text>
        <Button mode="outlined" onPress={confirm} loading={deleting} disabled={deleting} textColor={colors.danger} style={styles.button}>
          Delete Class
        </Button>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  divider: {
    marginTop: 32,
    marginBottom: spacing.lg,
  },
  zone: {
    padding: spacing.lg,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginBottom: 32,
  },
  title: {
    fontWeight: fontWeight.semibold,
    color: colors.danger,
    marginBottom: spacing.sm,
  },
  note: {
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  button: {
    borderColor: colors.danger,
  },
});
