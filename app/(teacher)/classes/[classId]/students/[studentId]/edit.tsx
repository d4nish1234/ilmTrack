import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  Alert,
} from 'react-native';
import { Text, Divider } from 'react-native-paper';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getStudent, updateStudent, removeStudentFromClass } from '../../../../../../src/services/student.service';
import { Button, Input, LoadingSpinner, AppSnackbar, SheetFooter, headerButtons, useFinish, useUnsavedChanges } from '../../../../../../src/components/common';
import { Student } from '../../../../../../src/types';
import { colors, fontWeight, radius, spacing, typography } from '../../../../../../src/constants/theme';

const schema = yup.object({
  firstName: yup.string().trim().required('First name is required'),
  lastName: yup.string().trim().required('Last name is required'),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Edit Student, an edit screen (see "Edit screens" in app/(teacher)/CLAUDE.md):
 * no tab bar, Save pinned to the bottom and enabled once something changed, no
 * Cancel (back asks first), and back after a save. Remove from Class is at the
 * end of the form.
 */
export default function EditStudentScreen() {
  const { classId, studentId } = useLocalSearchParams<{
    classId: string;
    studentId: string;
  }>();
  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // After a save, go back (see useFinish).
  const { done, finish } = useFinish(() => router.back());
  // After removing them, dismiss all stacked screens (student detail, etc.)
  // to avoid stale listeners on the student, then go to class detail.
  const { done: removed, finish: finishRemoval } = useFinish(() => {
    router.dismissAll();
    router.replace(`/(teacher)/classes/${classId}`);
  });

  const {
    control,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      firstName: '',
      lastName: '',
    },
  });
  const [firstName, lastName] = useWatch({ control, name: ['firstName', 'lastName'] });
  const ready = !!firstName?.trim() && !!lastName?.trim();

  useEffect(() => {
    if (!studentId) return;

    const fetchStudent = async () => {
      try {
        const data = await getStudent(studentId);
        setStudent(data);
        if (data) {
          reset({
            firstName: data.firstName,
            lastName: data.lastName,
          });
        }
      } catch (err) {
        console.error('Error fetching student:', err);
        setError('Failed to load student data');
      } finally {
        setLoading(false);
      }
    };

    fetchStudent();
  }, [studentId, reset]);

  const onSubmit = async (data: FormData) => {
    if (!studentId) return;

    setSaving(true);
    setError(null);

    try {
      await updateStudent(studentId, {
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
      });
      finish();
    } catch (err: any) {
      console.error('Error updating student:', err);
      setError('Failed to update student. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = () => {
    const name = student?.firstName ?? 'this student';
    Alert.alert(
      'Remove from Class',
      `Are you sure you want to remove ${name} from this class? Their homework and attendance in this class will be permanently deleted. If this is their only class, the student is deleted too. Any other class they're in isn't affected. This action cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            if (!studentId || !classId) return;
            setRemoving(true);
            try {
              await removeStudentFromClass(studentId, classId);
              finishRemoval();
            } catch (error) {
              console.error('Error removing student:', error);
              setError('Failed to remove student. Please try again.');
              setRemoving(false);
            }
          },
        },
      ]
    );
  };

  const changed = !done && !removed && isDirty;
  const unsaved = useUnsavedChanges(changed, saving || removing || !ready ? undefined : handleSubmit(onSubmit));

  if (loading) {
    return <LoadingSpinner message="Loading..." />;
  }

  if (!student) {
    return (
      <View style={styles.errorContainer}>
        <Text>Student not found</Text>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Edit Student',
          ...headerButtons({ left: unsaved.headerLeft }),
        }}
      />
      <SafeAreaView style={styles.container} edges={[]}>
        <KeyboardAvoidingView
          style={styles.keyboardView}
          behavior="padding"
          // Counts the header above it; without this the keyboard covers Save.
          automaticOffset
        >
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View style={styles.section}>
              <Text variant={typography.h4} style={styles.sectionTitle}>
                Student Details
              </Text>

              <Input
                control={control}
                name="firstName"
                label="First Name *"
                autoCapitalize="words"
              />

              <Input
                control={control}
                name="lastName"
                label="Last Name *"
                autoCapitalize="words"
              />
            </View>

            <Divider style={styles.dangerDivider} />
            <View style={styles.dangerZone}>
              <Text variant={typography.h4} style={styles.dangerTitle}>
                Danger Zone
              </Text>
              <Text variant={typography.caption} style={styles.dangerNote}>
                Removing this student permanently deletes their homework and attendance in this class.
              </Text>
              <Button
                mode="outlined"
                onPress={handleRemove}
                loading={removing}
                disabled={removing || saving}
                textColor={colors.danger}
                style={styles.deleteButton}
              >
                Remove from Class
              </Button>
            </View>
          </ScrollView>

          {!done && !removed && (
            <SheetFooter>
              <Button
                onPress={handleSubmit(onSubmit)}
                loading={saving}
                disabled={!changed || saving || removing || !ready}
              >
                Save
              </Button>
            </SheetFooter>
          )}
        </KeyboardAvoidingView>

        <AppSnackbar message={error} onDismiss={() => setError(null)} />
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  section: {
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.md,
  },
  dangerDivider: {
    marginTop: 32,
    marginBottom: spacing.lg,
  },
  dangerZone: {
    padding: spacing.lg,
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    marginBottom: 32,
  },
  dangerTitle: {
    fontWeight: fontWeight.semibold,
    color: colors.danger,
    marginBottom: spacing.sm,
  },
  dangerNote: {
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  deleteButton: {
    borderColor: colors.danger,
  },
});
