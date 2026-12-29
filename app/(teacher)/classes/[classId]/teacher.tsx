import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { addAdmin, removeAdmin } from '../../../../src/services/class.service';
import { serverMessage } from '../../../../src/utils/serverError';
import { emailMatches, INVALID_EMAIL } from '../../../../src/utils/email';
import {
  AppSnackbar,
  Button,
  CardNote,
  CardRow,
  Input,
  FormSection,
  SheetFooter,
  StatusLabel,
  useFinish,
  useUnsavedChanges,
} from '../../../../src/components/common';
import { colors, spacing } from '../../../../src/constants/theme';

const schema = yup.object({
  email: yup.string().trim().email(INVALID_EMAIL).matches(...emailMatches).required('Email is required'),
});

type FormData = yup.InferType<typeof schema>;
type Params = { classId: string; email?: string; name?: string; status?: string };

/**
 * Add Teacher, or with `email` one of the class's co-teachers, to remove them:
 * a short sheet over Edit Class. Both save by themselves.
 */
export default function TeacherSheet() {
  const { email } = useLocalSearchParams<Params>();
  return (
    <>
      <Stack.Screen options={{ title: email ? 'Teacher' : 'Add Teacher' }} />
      {email ? <CoTeacher /> : <AddTeacher />}
    </>
  );
}

function AddTeacher() {
  const { classId } = useLocalSearchParams<Params>();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { done, finish } = useFinish(() => router.back());
  const { control, handleSubmit, formState: { isDirty } } = useForm<FormData>({
    resolver: yupResolver(schema),
    mode: 'onTouched',
    defaultValues: { email: '' },
  });
  const ready = !!useWatch({ control, name: 'email' })?.trim();

  const submit = handleSubmit(async ({ email }) => {
    setAdding(true);
    try {
      await addAdmin(classId, email);
      finish();
    } catch (err) {
      console.error('Error adding the teacher:', err);
      setError(serverMessage(err, "Couldn't add this teacher. Please try again."));
    } finally {
      setAdding(false);
    }
  });
  useUnsavedChanges(!done && isDirty, adding || !ready ? undefined : submit);

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior="padding"
        // Counts the header above it; without this the keyboard covers the button.
        automaticOffset
      >
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <FormSection title="Teacher">
            <Input
              control={control}
              name="email"
              label="Email *"
              placeholder="teacher@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
            <CardNote>
              If they already use ilmTrack, they&apos;ll get access right away. If not, we&apos;ll email them an invitation.
            </CardNote>
          </FormSection>
        </ScrollView>
        <SheetFooter>
          <Button onPress={submit} loading={adding} disabled={adding || done || !ready}>
            Add Teacher
          </Button>
        </SheetFooter>
      </KeyboardAvoidingView>
      <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
    </SafeAreaView>
  );
}

function CoTeacher() {
  const { classId, email = '', name, status = 'pending' } = useLocalSearchParams<Params>();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { finish } = useFinish(() => router.back());
  const signedUp = status === 'accepted';
  const who = name || email;

  const confirm = () =>
    Alert.alert(
      `Remove ${who}?`,
      signedUp
        ? "They'll no longer be able to open this class or its students. Anything they recorded stays with the class."
        : 'Their invitation will be cancelled.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemoving(true);
            try {
              await removeAdmin(classId, email);
              finish();
            } catch (err) {
              console.error('Error removing the teacher:', err);
              setError(serverMessage(err, "Couldn't remove this teacher. Please try again."));
              setRemoving(false);
            }
          },
        },
      ]
    );

  return (
    // Wrapped like Add Teacher: a scroll view directly in a short sheet shows blank on iOS.
    <SafeAreaView style={styles.container} edges={[]}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
        <FormSection>
          <CardRow alone title={who} detail={name ? email : undefined} right={<StatusLabel status={status} />} />
        </FormSection>
        <FormSection>
          <View style={styles.remove}>
            <CardNote>
              {signedUp
                ? `If you remove ${who}, they'll no longer be able to open this class or its students.`
                : `Removing ${who} cancels their invitation.`}
            </CardNote>
            <Button
              mode="outlined"
              onPress={confirm}
              loading={removing}
              disabled={removing}
              textColor={colors.danger}
              style={styles.removeButton}
            >
              Remove from Class
            </Button>
          </View>
        </FormSection>
      </ScrollView>
      <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  remove: {
    paddingTop: spacing.sm,
  },
  removeButton: {
    borderColor: colors.danger,
    marginTop: 0,
  },
});
