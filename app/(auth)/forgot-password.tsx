import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  } from 'react-native';
import { Text } from 'react-native-paper';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Link } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { emailMatches, INVALID_EMAIL } from '../../src/utils/email';
import { useAuth } from '../../src/contexts/AuthContext';
import { Button, Input, FormError, useFormError } from '../../src/components/common';
import { showAuthError } from '../../src/utils/authErrors';
import { colors, fontWeight, spacing, typography } from '../../src/constants/theme';

const schema = yup.object({
  email: yup
    .string()
    .trim()
    .email(INVALID_EMAIL)
    .matches(...emailMatches)
    .required('Email is required'),
});

type FormData = yup.InferType<typeof schema>;

export default function ForgotPasswordScreen() {
  const { resetPassword } = useAuth();
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  const { control, handleSubmit, setError, watch } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      email: '',
    },
  });
  const [formError, setFormError] = useFormError(watch);
  const ready = !!useWatch({ control, name: 'email' })?.trim();

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    setFormError(null);

    try {
      await resetPassword(data.email);
      setSuccess(true);
    } catch (err: unknown) {
      console.error('Password reset error:', err);
      // An unknown email shows the same screen as a known one.
      if (!showAuthError(err, 'resetPassword', setError, setFormError)) setSuccess(true);
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <View style={styles.container}>
        <View style={styles.successContent}>
          <Text variant={typography.h1} style={styles.successTitle}>
            Check your email
          </Text>
          <Text variant={typography.bodyLarge} style={styles.successMessage}>
            If there&apos;s an account with that email, we&apos;ve sent it a link to
            reset your password. Check your inbox, and your spam folder too.
          </Text>
          <Link href="/(auth)/login" asChild>
            <Button>Back to Sign In</Button>
          </Link>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAwareScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      bottomOffset={16}
    >
      <View style={styles.header}>
        <Text variant={typography.h1} style={styles.title}>
          Reset Password
        </Text>
        <Text variant={typography.bodyLarge} style={styles.subtitle}>
          Enter your email address and we&apos;ll send you a link to reset your
          password.
        </Text>
      </View>

      <View style={styles.form}>
        <Input
          control={control}
          name="email"
          label="Email *"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
        />

        <FormError message={formError} />
        <Button onPress={handleSubmit(onSubmit)} loading={loading} disabled={loading || !ready}>
          Send Reset Link
        </Button>
      </View>

      <View style={styles.footer}>
        <Link href="/(auth)/login" asChild>
          <Button mode="text" icon="arrow-left">
            Back to Sign In
          </Button>
        </Link>
      </View>
    </KeyboardAwareScrollView>
  );
}

// Raises the screen above the middle by LIFT, as on sign in (login.tsx). The
// content is centred, so extra padding below it moves it up by half that.
const LIFT = 40;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
    paddingBottom: spacing.xl + 2 * LIFT,
  },
  header: {
    marginBottom: 32,
  },
  title: {
    fontWeight: fontWeight.bold,
    color: colors.primary,
    marginBottom: spacing.sm,
  },
  subtitle: {
    color: colors.textSecondary,
  },
  form: {
    marginBottom: spacing.xl,
  },
  footer: {
    alignItems: 'center',
  },
  successContent: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl,
    alignItems: 'center',
  },
  successTitle: {
    fontWeight: fontWeight.bold,
    color: colors.text,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  successMessage: {
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 32,
  },
});
