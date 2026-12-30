import React, { useState } from 'react';
import { Alert, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../contexts/AuthContext';
import { getAuthErrorMessage } from '../../utils/authErrors';
import { AppSnackbar, Button, FormError, Input, SheetFooter, useFinish, useFormError, useUnsavedChanges } from '../common';
import { colors, spacing } from '../../constants/theme';

// The same rules as signing up.
const schema = yup.object({
  oldPassword: yup.string().required('Old password is required'),
  newPassword: yup
    .string()
    .min(6, 'Password must be at least 6 characters')
    .notOneOf([yup.ref('oldPassword')], 'Choose a password different from the old one')
    .required('New password is required'),
  confirmPassword: yup
    .string()
    .oneOf([yup.ref('newPassword')], 'Passwords must match')
    .required('Please confirm your new password'),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Change Password, a sheet opened from Settings, shared by teachers and
 * parents. The old password is checked first, so a phone left unlocked isn't
 * enough to take over the account. Whoever forgot it can still get the emailed
 * reset link.
 */
export function ChangePasswordScreen() {
  const { user, changePassword, resetPassword } = useAuth();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; type: 'error' | 'success' } | null>(null);
  const { control, handleSubmit, setError, watch, formState: { isDirty } } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: { oldPassword: '', newPassword: '', confirmPassword: '' },
  });
  const [formError, setFormError] = useFormError(watch);
  const values = useWatch({ control, name: ['oldPassword', 'newPassword', 'confirmPassword'] });
  const ready = values.every(Boolean);
  // Long enough to read "Password changed".
  const { done, finish } = useFinish(() => router.back(), 1200);

  const onSubmit = async ({ oldPassword, newPassword }: FormData) => {
    setSaving(true);
    setFormError(null);
    try {
      await changePassword(oldPassword, newPassword);
      setMessage({ text: 'Password changed', type: 'success' });
      finish();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setError('oldPassword', { type: 'server', message: "That isn't your current password" });
      } else if (code === 'auth/weak-password') {
        setError('newPassword', { type: 'server', message: getAuthErrorMessage(error as { code: string }) });
      } else {
        setFormError(getAuthErrorMessage(error as { code?: string; message?: string }));
      }
      setSaving(false);
    }
  };

  const forgot = () => {
    if (!user?.email) return;
    Alert.alert('Forgot your password?', `We'll send a password reset link to ${user.email}. You can use that link to set a new password.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Send Link',
        onPress: async () => {
          try {
            await resetPassword(user.email);
            setMessage({ text: 'Password reset link sent. Check your inbox and spam folder.', type: 'success' });
          } catch (error) {
            console.error('Error sending password reset:', error);
            setMessage({ text: "Couldn't send the reset link. Please try again.", type: 'error' });
          }
        },
      },
    ]);
  };

  // Not counted as a form (utils/events.ts): rarely used, and nothing to learn from it.
  useUnsavedChanges(!done && isDirty, saving || !ready ? undefined : handleSubmit(onSubmit));

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <KeyboardAwareScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
        // Room for the button and a message above it.
        bottomOffset={128}
      >
        <Input control={control} name="oldPassword" label="Old Password *" secureTextEntry autoCapitalize="none" autoComplete="password" />
        <Input control={control} name="newPassword" label="New Password *" secureTextEntry autoCapitalize="none" autoComplete="new-password" />
        <Input control={control} name="confirmPassword" label="Confirm New Password *" secureTextEntry autoCapitalize="none" autoComplete="new-password" />
        <Button mode="text" onPress={forgot}>
          Forgot Password?
        </Button>
      </KeyboardAwareScrollView>

      <KeyboardStickyView>
        <SheetFooter>
          <FormError message={formError} />
          <Button onPress={handleSubmit(onSubmit)} loading={saving && !done} disabled={saving || !ready}>
            Change Password
          </Button>
        </SheetFooter>
      </KeyboardStickyView>

      <AppSnackbar type={message?.type} message={message?.text ?? null} onDismiss={() => setMessage(null)} wrapInPortal={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  form: {
    padding: spacing.lg,
  },
});
