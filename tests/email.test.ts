import { describe, expect, it } from 'vitest';
import * as yup from 'yup';
import { EMAIL_PATTERN, emailKey, emailMatches, INVALID_EMAIL } from '../src/utils/email';

const field = yup.string().trim().email(INVALID_EMAIL).matches(...emailMatches).required('Email is required');

describe('email check', () => {
  it('accepts ordinary addresses', () => {
    for (const e of ['parent@example.com', 'a.b+c@school.org.uk', ' padded@example.com ']) {
      expect(field.isValidSync(e)).toBe(true);
    }
  });

  it('refuses what yup alone lets through', () => {
    // yup's .email() accepts a domain with no dot.
    expect(yup.string().email().isValidSync('name@school')).toBe(true);
    expect(field.isValidSync('name@school')).toBe(false);
    expect(EMAIL_PATTERN.test('name@school')).toBe(false);
  });

  it('refuses the obviously wrong', () => {
    for (const e of ['abc', 'abc@', '@x.com', 'a b@x.com']) expect(field.isValidSync(e)).toBe(false);
  });

  it('leaves empty to required', () => {
    expect(() => field.validateSync('')).toThrow('Email is required');
  });

  it('compares emails ignoring case and spaces', () => {
    expect(emailKey(' Parent@Example.com ')).toBe(emailKey('parent@example.com'));
    expect(emailKey(undefined)).toBe('');
  });
});
