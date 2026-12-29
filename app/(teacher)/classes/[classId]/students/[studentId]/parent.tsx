import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  getStudentProfile,
  removeParent,
  saveParent,
  type StudentProfile,
} from '../../../../../../src/services/student.service';
import { serverMessage } from '../../../../../../src/utils/serverError';
import { emailKey, emailMatches, INVALID_EMAIL } from '../../../../../../src/utils/email';
import { useStudentRoute } from '../../../../../../src/hooks/useStudentRoute';
import { useParentLookup } from '../../../../../../src/hooks/useParentLookup';
import { ParentName } from '../../../../../../src/components/classes/ParentName';
import {
  AppSnackbar,
  Button,
  CardNote,
  Input,
  LoadingSpinner,
  FormSection,
  SheetFooter,
  StatusLabel,
  useFinish,
  useUnsavedChanges,
} from '../../../../../../src/components/common';
import { colors, spacing, typography } from '../../../../../../src/constants/theme';

const schema = yup.object({
  firstName: yup.string().trim().required('First name is required'),
  lastName: yup.string().trim().required('Last name is required'),
  email: yup.string().trim().email(INVALID_EMAIL).matches(...emailMatches).required('Email is required'),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Add Parent, or with `email` Edit Parent: a sheet over Edit Student (see
 * "Sheets" in app/(teacher)/CLAUDE.md). It saves by itself; Edit Student's
 * Save is only for the student's name. The email comes first, and a new one is
 * looked up before its name is shown (useParentLookup). A student always keeps
 * one parent.
 */
export default function ParentSheet() {
  const { classId, studentId, asOrgAdmin } = useStudentRoute();
  const { email } = useLocalSearchParams<{ email?: string }>();
  const [student, setStudent] = useState<StudentProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'saving' | 'removing' | null>(null);
  // Saved, with the "Invitation sent" alert up.
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { done, finish } = useFinish(() => router.back());
  const lookup = useParentLookup(classId);
  const { setChecked } = lookup;

  const { control, handleSubmit, reset, trigger, setError: setFieldError, setValue, formState: { isDirty } } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: { firstName: '', lastName: '', email: '' },
  });

  useEffect(() => {
    let current = true;
    getStudentProfile(studentId, classId, asOrgAdmin)
      .then((found) => {
        if (!current) return;
        setStudent(found);
        const listed = found?.parents.find((p) => p.email === email);
        if (!listed) return;
        reset({ firstName: listed.firstName, lastName: listed.lastName, email: listed.email });
        setChecked({ email: emailKey(listed.email), signedUp: listed.inviteStatus === 'accepted' });
      })
      .catch((err) => console.error('Error loading the parent:', err))
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [studentId, classId, asOrgAdmin, email, reset, setChecked]);

  const values = useWatch({ control });
  const checked = lookup.isChecked(values.email);
  const ready = checked && !!values.firstName?.trim() && !!values.lastName?.trim();
  const parent = student?.parents.find((p) => p.email === email);
  const signedUp = parent?.inviteStatus === 'accepted';
  const changed = !done && !saved && isDirty;

  const lookUp = async () => {
    if (!(await trigger('email'))) return;
    const typed = emailKey(values.email);
    if (student?.parents.some((p) => p !== parent && emailKey(p.email) === typed)) {
      setFieldError('email', { message: 'Another parent already uses this email.' });
      return;
    }
    try {
      const { parent: found } = await lookup.lookUp(typed);
      // Not here yet: most likely the same person's email put right, unless
      // the one being replaced has signed up with theirs.
      const name = found ?? (signedUp ? undefined : parent);
      setValue('firstName', name?.firstName ?? '', { shouldDirty: true });
      setValue('lastName', name?.lastName ?? '', { shouldDirty: true });
    } catch (err) {
      console.error('Error looking up the parent:', err);
      setError("Couldn't look up this email. Please try again.");
    }
  };

  const save = async (data: FormData) => {
    setBusy('saving');
    try {
      const status = await saveParent(studentId, classId, { ...data, ...(parent ? { replaces: parent.email } : {}) });
      if (status === 'saved') {
        finish();
        return;
      }
      // Nothing left to ask about while the alert is up.
      setSaved(true);
      Alert.alert(
        'Invitation sent',
        `We've emailed ${data.firstName} ${data.lastName} at ${emailKey(data.email)}. Once they sign up with that email, they'll see ${student?.firstName}'s homework and attendance.`,
        [{ text: 'OK', onPress: finish }],
        { cancelable: false }
      );
    } catch (err) {
      console.error('Error saving the parent:', err);
      setError(serverMessage(err, "Couldn't save. Please try again."));
    } finally {
      setBusy(null);
    }
  };

  const submit = handleSubmit((data) => {
    if (!signedUp || emailKey(data.email) === emailKey(parent.email)) return save(data);
    // A new email takes away the access of someone who has it now.
    Alert.alert(
      'Change email?',
      `${parent.firstName} will no longer see ${student?.firstName}'s homework and attendance from ${parent.email}. We'll send a new invitation to ${emailKey(data.email)}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Change', style: 'destructive', onPress: () => save(data) },
      ]
    );
  });

  const confirmRemove = () => {
    if (!parent) return;
    Alert.alert(
      `Remove ${parent.firstName} ${parent.lastName}?`,
      signedUp
        ? `They'll no longer see ${student?.firstName}'s homework and attendance.`
        : 'Their invitation will be cancelled.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setBusy('removing');
            try {
              await removeParent(studentId, classId, parent.email);
              finish();
            } catch (err) {
              console.error('Error removing the parent:', err);
              setError(serverMessage(err, "Couldn't remove this parent. Please try again."));
            } finally {
              setBusy(null);
            }
          },
        },
      ]
    );
  };

  useUnsavedChanges(changed, busy || !ready ? undefined : submit);

  const title = <Stack.Screen options={{ title: email ? 'Edit Parent' : 'Add Parent' }} />;
  if (loading) {
    return (
      <>
        {title}
        <LoadingSpinner message="Loading..." />
      </>
    );
  }
  if (!student || (email && !parent)) {
    return (
      <View style={styles.center}>
        {title}
        <Text>Couldn&apos;t load this parent. Please close this and try again.</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      {title}
      <KeyboardAwareScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        // Keeps the field being typed in above the pinned button.
        bottomOffset={96}
      >
        {parent && (
          <FormSection>
            <View style={styles.status}>
              <Text variant={typography.body} style={styles.statusLine}>
                {signedUp
                  ? `${parent.firstName} can see ${student.firstName}'s homework and attendance.`
                  : `${parent.firstName} hasn't signed up yet.`}
              </Text>
              <StatusLabel status={parent.inviteStatus} />
            </View>
          </FormSection>
        )}

        <FormSection title="Details">
          <Input
            control={control}
            name="email"
            label="Email *"
            placeholder="parent@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            disabled={lookup.lookingUp}
          />
          {checked && (
            <ParentName control={control} firstName="firstName" lastName="lastName" signedUp={lookup.signedUp} />
          )}
          <CardNote>
            {!checked && !parent
              ? "We'll check if they're already here."
              : !parent
                ? `They'll get an email inviting them to see ${student.firstName}'s homework and attendance.`
                : signedUp
                  ? `A new email removes ${parent.firstName}'s access and invites the new address.`
                  : 'A new email cancels the old invitation and sends a new one.'}
          </CardNote>
        </FormSection>

        {parent && student.parents.length > 1 && (
          <FormSection>
            <View style={styles.remove}>
              <CardNote>
                {signedUp
                  ? `If you remove ${parent.firstName}, they'll no longer see ${student.firstName}'s homework and attendance.`
                  : `Removing ${parent.firstName} cancels their invitation.`}
              </CardNote>
              <Button
                mode="outlined"
                onPress={confirmRemove}
                loading={busy === 'removing'}
                disabled={!!busy}
                textColor={colors.danger}
                style={styles.removeButton}
              >
                Remove Parent
              </Button>
            </View>
          </FormSection>
        )}
      </KeyboardAwareScrollView>

      <KeyboardStickyView>
        <SheetFooter>
          {checked ? (
            <Button onPress={submit} loading={busy === 'saving'} disabled={!changed || !!busy || !ready}>
              {parent ? 'Save' : 'Send Invite'}
            </Button>
          ) : (
            <Button onPress={lookUp} loading={lookup.lookingUp} disabled={lookup.lookingUp || !!busy || !values.email?.trim()}>
              Continue
            </Button>
          )}
        </SheetFooter>
      </KeyboardStickyView>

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
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  statusLine: {
    flex: 1,
    color: colors.textSecondary,
  },
  remove: {
    paddingTop: spacing.sm,
  },
  removeButton: {
    borderColor: colors.danger,
    marginTop: 0,
  },
});
