import React, { useState, useEffect } from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { doc, getDoc } from 'firebase/firestore';
import { firestore } from '../../../../../../../src/config/firebase';
import { updateHomework } from '../../../../../../../src/services/homework.service';
import {
  Button,
  Input,
  AppSnackbar,
  LoadingSpinner,
  SectionCard,
  SheetFooter,
  useFinish,
  useUnsavedChanges,
} from '../../../../../../../src/components/common';
import { colors, spacing } from '../../../../../../../src/constants/theme';

const schema = yup.object({
  title: yup.string().trim().required('Title is required'),
  description: yup.string(),
  notes: yup.string(),
});

type FormData = yup.InferType<typeof schema>;

export default function EditHomeworkScreen() {
  const { homeworkId } = useLocalSearchParams<{ homeworkId: string }>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: { title: '', description: '', notes: '' },
  });
  const ready = !!useWatch({ control, name: 'title' })?.trim();
  // After a save, close the sheet (see useFinish).
  const { done, finish } = useFinish(() => router.back());

  useEffect(() => {
    if (!homeworkId) return;
    const fetch = async () => {
      try {
        const snap = await getDoc(doc(firestore, 'homework', homeworkId));
        if (snap.exists()) {
          const data = snap.data();
          reset({
            title: data.title ?? '',
            description: data.description ?? '',
            notes: data.notes ?? '',
          });
        }
      } catch (err) {
        console.error('Error fetching homework:', err);
        setError('Failed to load homework.');
      } finally {
        setLoading(false);
      }
    };
    fetch();
  }, [homeworkId, reset]);

  const onSubmit = async (data: FormData) => {
    if (!homeworkId) return;
    setSaving(true);
    setError(null);
    try {
      await updateHomework(homeworkId, {
        title: data.title,
        description: data.description,
        notes: data.notes,
      });
      finish();
    } catch (err: any) {
      console.error('Error updating homework:', err);
      setError('Failed to update homework. Please try again.');
      setSaving(false);
    }
  };

  // Closing with edits asks first (the X and a drag down both). The loaded
  // homework is the form's starting point (reset), so isDirty means edited.
  useUnsavedChanges(!done && isDirty, saving || !ready ? undefined : handleSubmit(onSubmit));

  if (loading) {
    return <LoadingSpinner message="Loading..." />;
  }

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior="padding"
        // Counts the header above it; without this the keyboard covers the button.
        automaticOffset
      >
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <SectionCard title="Homework">
            <Input
              control={control}
              name="title"
              label="Title *"
              placeholder="e.g., Chapter 5 Exercises"
            />

            <Input
              control={control}
              name="description"
              label="Description (Optional)"
              multiline
              numberOfLines={4}
            />

            <Input
              control={control}
              name="notes"
              label="Notes (Optional)"
              placeholder="Any additional notes for the student"
              multiline
              numberOfLines={2}
            />
          </SectionCard>
        </ScrollView>

        <SheetFooter>
          <Button onPress={handleSubmit(onSubmit)} loading={saving} disabled={saving || !ready}>
            Save Changes
          </Button>
        </SheetFooter>
      </KeyboardAvoidingView>

      <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
    </SafeAreaView>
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
  },
});
