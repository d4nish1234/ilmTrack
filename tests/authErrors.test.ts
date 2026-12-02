import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getAuthErrorMessage, placeAuthError, SIGN_IN_FAILED } from '../src/utils/authErrors';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('getAuthErrorMessage', () => {
  const cases: Array<[string, RegExp]> = [
    ['auth/user-not-found', /No account found/i],
    ['auth/wrong-password', /Incorrect email or password/i],
    ['auth/invalid-credential', /Incorrect email or password/i],
    ['auth/invalid-email', /valid email/i],
    ['auth/user-disabled', /disabled/i],
    ['auth/too-many-requests', /Too many failed attempts/i],
    ['auth/email-already-in-use', /already exists/i],
    ['auth/weak-password', /too weak/i],
    ['auth/operation-not-allowed', /disabled/i],
    ['auth/expired-action-code', /expired/i],
    ['auth/invalid-action-code', /invalid/i],
    ['auth/network-request-failed', /Network error/i],
    ['auth/requires-recent-login', /sign out and sign in/i],
    ['auth/internal-error', /unexpected error/i],
  ];

  for (const [code, pattern] of cases) {
    it(`maps ${code} to a user-friendly message`, () => {
      expect(getAuthErrorMessage({ code })).toMatch(pattern);
    });
  }

  it('falls back to a generic message for unknown codes', () => {
    expect(getAuthErrorMessage({ code: 'auth/banana' })).toBe(
      'Something went wrong. Please try again.'
    );
  });

  it('passes through non-Firebase error messages on unknown codes', () => {
    expect(getAuthErrorMessage({ code: 'auth/banana', message: 'Pineapple issue' })).toBe(
      'Pineapple issue'
    );
  });

  it('suppresses messages containing the word "Firebase"', () => {
    expect(
      getAuthErrorMessage({ code: 'auth/banana', message: 'Firebase: something internal' })
    ).toBe('Something went wrong. Please try again.');
  });

  it('handles missing code/message gracefully', () => {
    expect(getAuthErrorMessage({})).toBe('Something went wrong. Please try again.');
  });
});

describe('placeAuthError', () => {
  it('sign-in never says whether the email or the password was wrong', () => {
    for (const code of ['auth/user-not-found', 'auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-email']) {
      expect(placeAuthError({ code }, 'signIn')).toEqual({ kind: 'form', message: SIGN_IN_FAILED });
    }
  });

  it('reset password treats an unknown email as sent', () => {
    expect(placeAuthError({ code: 'auth/user-not-found' }, 'resetPassword')).toEqual({ kind: 'success' });
  });

  it('puts errors about one field on that field', () => {
    expect(placeAuthError({ code: 'auth/email-already-in-use' }, 'signUp')).toMatchObject({ kind: 'field', field: 'email' });
    expect(placeAuthError({ code: 'auth/weak-password' }, 'signUp')).toMatchObject({ kind: 'field', field: 'password' });
    expect(placeAuthError({ code: 'auth/invalid-email' }, 'resetPassword')).toMatchObject({ kind: 'field', field: 'email' });
  });

  it('keeps errors that are not about one field in the form box', () => {
    for (const flow of ['signIn', 'signUp', 'resetPassword'] as const) {
      expect(placeAuthError({ code: 'auth/network-request-failed' }, flow)).toMatchObject({ kind: 'form' });
      expect(placeAuthError({ code: 'auth/too-many-requests' }, flow)).toMatchObject({ kind: 'form' });
    }
  });
});
