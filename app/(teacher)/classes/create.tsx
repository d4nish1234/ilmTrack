import React, { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../src/contexts/AuthContext';
import { createClass } from '../../../src/services/class.service';
import { useSelectedClass } from '../../../src/hooks/useSelectedClass';
import {
  Button,
  Input,
  AppSnackbar,
  SectionCard,
  SheetFooter,
  useFinish,
  useUnsavedChanges,
} from '../../../src/components/common';
import { colors, spacing } from '../../../src/constants/theme';
import { logEvent } from '../../../src/services/event.service';

const schema = yup.object({
  name: yup.string().trim().required('Class name is required'),
  description: yup.string(),
});

type FormData = yup.InferType<typeof schema>;

export default function CreateClassScreen() {
  const { user } = useAuth();
  const { selectClass } = useSelectedClass();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      name: '',
      description: '',
    },
  });
  // After a save, close the sheet (see useFinish).
  const { done, finish } = useFinish(() => router.dismiss(), 500);

  const onSubmit = async (data: FormData) => {
    if (!user) return;

    setLoading(true);
    setError(null);

    try {
      const classId = await createClass(user.uid, {
        name: data.name,
        description: data.description,
      });
      logEvent('form_saved', { form: 'create_class' });
      // Show the new class, not the one that was selected before.
      await selectClass(classId);
      finish();
    } catch (err: any) {
      console.error('Error creating class:', err);
      setError('Failed to create class. Please try again.');
      setLoading(false);
    }
  };

  // Create stays disabled until the required name is filled in.
  const ready = !!useWatch({ control, name: 'name' })?.trim();

  // Closing with something typed asks first (the X and a drag down both).
  useUnsavedChanges(!done && isDirty, loading ? undefined : handleSubmit(onSubmit), { form: 'create_class' });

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
          contentContainerStyle={styles.form}
          keyboardShouldPersistTaps="handled"
        >
          <SectionCard title="Class Details">
            <Input
              control={control}
              name="name"
              label="Class Name *"
              placeholder="e.g., Math 101, Grade 5"
              autoCapitalize="words"
            />

            <Input control={control} name="description" label="Description (Optional)" multiline numberOfLines={3} />
          </SectionCard>
        </ScrollView>

        <SheetFooter>
          <Button onPress={handleSubmit(onSubmit)} loading={loading} disabled={loading || !ready}>
            Create Class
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
  form: {
    padding: spacing.lg,
  },
});
