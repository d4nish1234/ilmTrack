import { describe, expect, it } from 'vitest';
import { serverMessage } from '../src/utils/serverError';

describe('serverMessage', () => {
  it("shows a function's own refusal, without the status Firebase adds", () => {
    expect(serverMessage({ code: 'functions/not-found', message: 'No teacher account uses that email. [404]' }, 'x')).toBe(
      'No teacher account uses that email.'
    );
  });
  it('falls back for a crash, being offline, or anything else', () => {
    for (const code of ['functions/internal', 'functions/unavailable', undefined]) {
      expect(serverMessage({ code, message: 'internal' }, 'Please try again.')).toBe('Please try again.');
    }
    expect(serverMessage(null, 'Please try again.')).toBe('Please try again.');
  });
});
