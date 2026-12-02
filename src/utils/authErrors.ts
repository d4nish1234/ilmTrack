import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';

/** One message for a wrong email or a wrong password, so sign-in never reveals which emails have an account. */
export const SIGN_IN_FAILED = 'Incorrect email or password.';

/**
 * Translates Firebase Auth error codes to user-friendly messages
 */
export function getAuthErrorMessage(error: { code?: string; message?: string }): string {
  const errorCode = error.code || '';

  switch (errorCode) {
    // Sign In Errors
    case 'auth/user-not-found':
      return 'No account found with this email. Please check the email or sign up.';
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return SIGN_IN_FAILED;
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes before trying again.';

    // Sign Up Errors
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters with a mix of letters and numbers.';
    case 'auth/operation-not-allowed':
      return 'Account creation is currently disabled. Please try again later.';

    // Password Reset Errors
    case 'auth/expired-action-code':
      return 'This password reset link has expired. Please request a new one.';
    case 'auth/invalid-action-code':
      return 'This password reset link is invalid. Please request a new one.';

    // Network Errors
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';

    // Credential Errors
    case 'auth/requires-recent-login':
      return 'Please sign out and sign in again to complete this action.';

    // Generic Errors
    case 'auth/internal-error':
      return 'An unexpected error occurred. Please try again.';

    default:
      // Log unknown errors for debugging
      console.warn('Unknown auth error:', errorCode, error.message);

      // Check if there's a readable message from Firebase
      if (error.message && !error.message.includes('Firebase')) {
        return error.message;
      }

      return 'Something went wrong. Please try again.';
  }
}

export type AuthFlow = 'signIn' | 'signUp' | 'resetPassword';

export type AuthErrorPlacement =
  /** About one field: shown under it, like a format error. */
  | { kind: 'field'; field: 'email' | 'password'; message: string }
  /** Not about one field: shown in the form's FormError box. */
  | { kind: 'form'; message: string }
  /** Shown as if it worked, so the screen doesn't reveal whether an account exists. */
  | { kind: 'success' };

/**
 * Where an auth error belongs on a given screen. An error about one field goes
 * on that field, so it looks the same as the form's own validation errors.
 */
export function placeAuthError(
  error: { code?: string; message?: string },
  flow: AuthFlow
): AuthErrorPlacement {
  const code = error.code || '';

  if (flow === 'signIn') {
    // Never say which of the two was wrong.
    if (
      code === 'auth/user-not-found' ||
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/invalid-email'
    ) {
      return { kind: 'form', message: SIGN_IN_FAILED };
    }
  }

  if (flow === 'resetPassword' && code === 'auth/user-not-found') {
    // Production Firebase (email enumeration protection) succeeds here anyway.
    return { kind: 'success' };
  }

  switch (code) {
    case 'auth/invalid-email':
    case 'auth/email-already-in-use':
      return { kind: 'field', field: 'email', message: getAuthErrorMessage(error) };
    case 'auth/weak-password':
      return { kind: 'field', field: 'password', message: getAuthErrorMessage(error) };
    default:
      return { kind: 'form', message: getAuthErrorMessage(error) };
  }
}

/**
 * Shows an auth error where placeAuthError puts it: on the field through
 * react-hook-form (cleared when the field changes), or in the FormError box.
 * Returns true if an error was shown, false if the screen should carry on as
 * if it worked.
 */
export function showAuthError<T extends FieldValues>(
  error: unknown,
  flow: AuthFlow,
  setFieldError: UseFormSetError<T>,
  setFormError: (message: string) => void
): boolean {
  const placement = placeAuthError(error as { code?: string; message?: string }, flow);
  switch (placement.kind) {
    case 'success':
      return false;
    case 'field':
      // Each flow's form has the fields its errors can name (email, password).
      setFieldError(placement.field as Path<T>, { type: 'server', message: placement.message });
      return true;
    case 'form':
      setFormError(placement.message);
      return true;
  }
}
