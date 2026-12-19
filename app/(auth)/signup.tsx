import React, { useState, useEffect } from 'react';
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
import { Button, Input, FormError, SegmentedToggle, useFormError } from '../../src/components/common';
import { UserRole } from '../../src/types';
import { showAuthError } from '../../src/utils/authErrors';
import { getInvitedParentInfo } from '../../src/services/student.service';
import { colors, fontSize, fontWeight, spacing, typography } from '../../src/constants/theme';

const schema = yup.object({
  firstName: yup.string().trim().required('First name is required'),
  lastName: yup.string().trim().required('Last name is required'),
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
  confirmPassword: yup
    .string()
    .oneOf([yup.ref('password')], 'Passwords must match')
    .required('Please confirm your password'),
});

type FormData = yup.InferType<typeof schema>;

export default function SignupScreen() {
  const { signUp } = useAuth();
  const [loading, setLoading] = useState(false);
  const [role, setRole] = useState<UserRole>('parent');
  const [inviteFound, setInviteFound] = useState(false);

  const { control, handleSubmit, setValue, getValues, setError, watch } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });
  const [formError, setFormError] = useFormError(watch);

  // Watch email field to check for invites when role is parent
  const emailValue = useWatch({ control, name: 'email' });
  const [firstNameValue, lastNameValue, passwordValue, confirmValue] = useWatch({
    control,
    name: ['firstName', 'lastName', 'password', 'confirmPassword'],
  });
  const ready =
    !!firstNameValue?.trim() && !!lastNameValue?.trim() && !!emailValue?.trim() && !!passwordValue && !!confirmValue;

  // Check for parent invite when email changes and role is parent
  useEffect(() => {
    if (role !== 'parent' || !emailValue || emailValue.length < 5) {
      setInviteFound(false);
      return;
    }

    const checkInvite = async () => {
      try {
        const parentInfo = await getInvitedParentInfo(emailValue);
        if (parentInfo) {
          // Only pre-fill if fields are empty
          const currentFirst = getValues('firstName');
          const currentLast = getValues('lastName');
          if (!currentFirst && !currentLast) {
            setValue('firstName', parentInfo.firstName);
            setValue('lastName', parentInfo.lastName);
            setInviteFound(true);
          }
        } else {
          setInviteFound(false);
        }
      } catch {
        // Silently fail - invite check requires authentication
        // Pre-fill won't work but signup will still succeed
      }
    };

    // Debounce the check
    const timeout = setTimeout(checkInvite, 500);
    return () => clearTimeout(timeout);
  }, [emailValue, role, setValue, getValues]);

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    setFormError(null);

    try {
      await signUp(
        data.email,
        data.password,
        role,
        data.firstName,
        data.lastName
      );
      // Navigation is handled by the root layout based on user role
    } catch (err: unknown) {
      console.error('Signup error:', err);
      showAuthError(err, 'signUp', setError, setFormError);
    } finally {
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
        <Text variant={typography.bodyLarge} style={styles.subtitle}>
          Create your account
        </Text>
      </View>

      <View style={styles.form}>
        <Text variant={typography.h4} style={styles.roleLabel}>
          I am a:
        </Text>
        <SegmentedToggle
          value={role}
          onValueChange={(value) => setRole(value as UserRole)}
          buttons={[
            { value: 'parent', label: 'Parent' },
            { value: 'teacher', label: 'Teacher' },
          ]}
          style={styles.segmentedButtons}
        />
        <Text variant={typography.caption} style={styles.roleHint}>
          {role === 'parent'
            ? "Use the email your child's teacher has for you, so your children show up."
            : "You'll create classes and add your students."}
        </Text>

        <View style={styles.nameRow}>
          <View style={styles.nameField}>
            <Input
              control={control}
              name="firstName"
              label="First Name *"
              autoCapitalize="words"
              autoComplete="name"
            />
          </View>
          <View style={styles.nameField}>
            <Input
              control={control}
              name="lastName"
              label="Last Name *"
              autoCapitalize="words"
              autoComplete="name"
            />
          </View>
        </View>

        <Input
          control={control}
          name="email"
          label="Email *"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
        />

        {role === 'parent' && inviteFound && (
          <Text style={styles.inviteFound}>
            ✓ We found your invitation! Your name has been pre-filled.
          </Text>
        )}

        <Input
          control={control}
          name="password"
          label="Password *"
          secureTextEntry
          autoComplete="password"
        />

        <Input
          control={control}
          name="confirmPassword"
          label="Confirm Password *"
          secureTextEntry
          autoComplete="password"
        />

        <FormError message={formError} />
        <Button onPress={handleSubmit(onSubmit)} loading={loading} disabled={loading || !ready}>
          Create Account
        </Button>
      </View>

      <View style={styles.footer}>
        <Text variant={typography.body}>Already have an account?</Text>
        <Link href="/(auth)/login" asChild>
          <Button mode="text">Sign In</Button>
        </Link>
      </View>
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  title: {
    fontWeight: fontWeight.bold,
    color: colors.primary,
  },
  subtitle: {
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
  form: {
    marginBottom: spacing.xl,
  },
  roleLabel: {
    marginBottom: spacing.sm,
    color: colors.text,
  },
  segmentedButtons: {
    marginBottom: spacing.sm,
  },
  roleHint: {
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  nameRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  nameField: {
    flex: 1,
  },
  inviteFound: {
    color: colors.success,
    fontSize: fontSize.sm,
    marginTop: -8,
    marginBottom: spacing.sm,
  },
  footer: {
    alignItems: 'center',
  },
});
