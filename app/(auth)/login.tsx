import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Linking,
} from 'react-native';
import { Text } from 'react-native-paper';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Link, router } from 'expo-router';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { emailMatches, INVALID_EMAIL } from '../../src/utils/email';
import { useAuth } from '../../src/contexts/AuthContext';
import { Button, HelpLink, Input, FormError, useFormError } from '../../src/components/common';
import { showAuthError } from '../../src/utils/authErrors';
import { colors, fontWeight, spacing, typography } from '../../src/constants/theme';

const schema = yup.object({
  email: yup
    .string()
    .trim()
    .email(INVALID_EMAIL)
    .matches(...emailMatches)
    .required('Email is required'),
  password: yup
    .string()
    .min(6, 'Password must be at least 6 characters')
    .required('Password is required'),
});

type FormData = yup.InferType<typeof schema>;

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [loading, setLoading] = useState(false);

  const { control, handleSubmit, setError, watch } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      email: '',
      password: '',
    },
  });
  const [formError, setFormError] = useFormError(watch);
  const [email, password] = useWatch({ control, name: ['email', 'password'] });
  const ready = !!email?.trim() && !!password;

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    setFormError(null);

    try {
      // Resolves once the account has loaded. The root layout then moves on
      // from this screen, so the spinner stays until it's gone.
      await signIn(data.email, data.password);
    } catch (err: unknown) {
      console.error('Login error:', err);
      showAuthError(err, 'signIn', setError, setFormError);
      setLoading(false);
    }
  };

  return (
    <KeyboardAwareScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      bottomOffset={16}
    >
      <View style={styles.header}>
        <Text variant={typography.display} style={styles.title}>
          ilmTrack
        </Text>
        <Text variant={typography.caption} style={styles.byLine}>
          by{' '}
          <Text
            style={styles.byLineLink}
            onPress={() => Linking.openURL('https://youngmomins.com')}
          >
            Young Momins
          </Text>
        </Text>
        <Text variant={typography.bodyLarge} style={styles.subtitle}>
          Sign in to continue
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

        <Input
          control={control}
          name="password"
          label="Password *"
          secureTextEntry
          autoComplete="password"
        />

        <FormError message={formError} />
        <Button onPress={handleSubmit(onSubmit)} loading={loading} disabled={loading || !ready}>
          Sign In
        </Button>

        <Link href="/(auth)/forgot-password" asChild>
          <Button mode="text">Forgot Password?</Button>
        </Link>
      </View>

      <View style={styles.footer}>
        <Text variant={typography.body}>Don&apos;t have an account?</Text>
        <Link href="/(auth)/signup" asChild>
          <Button mode="text">Sign Up</Button>
        </Link>
        <HelpLink
          label="How ilmTrack works"
          onPress={() => router.push('/(auth)/how-it-works')}
          style={styles.howItWorks}
        />
      </View>
    </KeyboardAwareScrollView>
  );
}

// Raises the logo and form above the middle of the screen. The form is centred
// with the footer, so adding LIFT below the form and below the content moves
// the logo and form up by LIFT and leaves the footer where it was.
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
    paddingBottom: spacing.xl + LIFT,
  },
  header: {
    alignItems: 'center',
    marginBottom: 40,
  },
  title: {
    fontWeight: fontWeight.bold,
    color: colors.primary,
  },
  byLine: {
    color: colors.textDisabled,
    marginTop: 2,
  },
  byLineLink: {
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  subtitle: {
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
  form: {
    marginBottom: spacing.xl + LIFT,
  },
  footer: {
    alignItems: 'center',
  },
  howItWorks: {
    alignSelf: 'center',
    marginTop: spacing.sm,
  },
});
