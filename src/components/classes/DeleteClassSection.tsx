import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { Button, CardNote, SectionCard } from '../common';
import { deleteClass } from '../../services/class.service';
import { serverMessage } from '../../utils/serverError';
import { colors, spacing } from '../../constants/theme';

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
    <SectionCard title="Danger Zone" danger>
      <CardNote>
        Deleting this class permanently deletes its homework and attendance, and every student who isn&apos;t in another class.
      </CardNote>
      <Button mode="outlined" onPress={confirm} loading={deleting} disabled={deleting} textColor={colors.danger} style={styles.button}>
        Delete Class
      </Button>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  button: {
    borderColor: colors.danger,
    marginTop: 0,
    marginBottom: spacing.md,
  },
});
