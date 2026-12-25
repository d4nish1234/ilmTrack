import React, { useCallback, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  Alert,
} from 'react-native';
import { Text } from 'react-native-paper';
import { router, Stack, useFocusEffect, type Href } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  getStudentProfile,
  removeStudentFromClass,
  updateStudentName,
  type StudentProfile,
} from '../../../../../../src/services/student.service';
import { serverMessage } from '../../../../../../src/utils/serverError';
import { useStudentRoute } from '../../../../../../src/hooks/useStudentRoute';
import {
  AppSnackbar,
  Button,
  CardAddRow,
  CardNote,
  CardRow,
  Input,
  LoadingSpinner,
  SectionCard,
  SheetFooter,
  StatusLabel,
  headerButtons,
  useFinish,
  useUnsavedChanges,
} from '../../../../../../src/components/common';
import { colors, spacing } from '../../../../../../src/constants/theme';

const schema = yup.object({
  firstName: yup.string().trim().required('First name is required'),
  lastName: yup.string().trim().required('Last name is required'),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Edit Student, an edit screen (see "Edit screens" in app/(teacher)/CLAUDE.md):
 * no tab bar, Save pinned to the bottom and enabled once something changed, no
 * Cancel (back asks first), and back after a save. Save is for the name;
 * parents are added and changed one at a time in a sheet (parent.tsx), which
 * saves by itself. Remove from Class is at the end. For the class's teachers
 * and, from the Organization tab, the school's admins.
 */
export default function EditStudentScreen() {
  const { classId, studentId, asOrgAdmin, classPath, studentPath } = useStudentRoute();
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // After a save, go back (see useFinish).
  const { done, finish } = useFinish(() => router.back());
  // After removing them, dismiss all stacked screens (student detail, etc.)
  // to avoid stale listeners on the student, then go to class detail.
  const { done: removed, finish: finishRemoval } = useFinish(() => {
    if (asOrgAdmin) {
      router.dismissTo(classPath);
      return;
    }
    router.dismissAll();
    router.replace(classPath);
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

  // On return from the parent sheet too. What was being typed stays; only the
  // first load fills the form.
  const filled = useRef(false);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      getStudentProfile(studentId, classId, asOrgAdmin)
        .then((found) => {
          if (!current) return;
          setStudent(found);
          if (!found || filled.current) return;
          filled.current = true;
          reset({ firstName: found.firstName, lastName: found.lastName });
        })
        .catch((err) => {
          console.error('Error loading the student:', err);
          if (current) setError("Couldn't load this student. Please try again.");
        })
        .finally(() => {
          if (current) setLoading(false);
        });
      return () => {
        current = false;
      };
    }, [studentId, classId, asOrgAdmin, reset])
  );

  const onSubmit = async (data: FormData) => {
    setSaving(true);
    setError(null);

    try {
      await updateStudentName(studentId, classId, {
        firstName: data.firstName.trim(),
        lastName: data.lastName.trim(),
      });
      finish();
    } catch (err) {
      console.error('Error updating student:', err);
      setError(serverMessage(err, 'Failed to update student. Please try again.'));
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
            <SectionCard title="Name">
              <Input control={control} name="firstName" label="First Name *" autoCapitalize="words" />
              <Input control={control} name="lastName" label="Last Name *" autoCapitalize="words" />
            </SectionCard>

            <SectionCard title="Parents">
              {student.parents.map((parent) => (
                <CardRow
                  key={parent.email}
                  title={`${parent.firstName} ${parent.lastName}`}
                  detail={parent.email}
                  right={<StatusLabel status={parent.inviteStatus} />}
                  onPress={() => router.push({ pathname: `${studentPath}/parent`, params: { email: parent.email } } as Href)}
                />
              ))}
              {student.parents.length < 2 && (
                <CardAddRow label="Add Parent" onPress={() => router.push(`${studentPath}/parent` as Href)} />
              )}
            </SectionCard>

            <SectionCard title="Danger Zone" danger>
              <CardNote>
                Removing {student.firstName} permanently deletes their homework and attendance in this class.
              </CardNote>
              <Button
                mode="outlined"
                onPress={handleRemove}
                loading={removing}
                disabled={removing || saving}
                textColor={colors.danger}
                style={styles.dangerButton}
              >
                Remove from Class
              </Button>
            </SectionCard>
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
    backgroundColor: colors.surface,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dangerButton: {
    borderColor: colors.danger,
    marginTop: 0,
    marginBottom: spacing.md,
  },
});
