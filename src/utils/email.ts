/**
 * The app's email check. yup's `.email()` alone accepts "name@school" (no
 * dot in the domain), which can never receive an invitation, so every email
 * field adds this pattern: the same one the import function uses
 * (functions/src/importStudentsCore.ts).
 */
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const INVALID_EMAIL = 'Please enter a valid email';

/** For yup: `.matches(...emailMatches)`. Empty is left to `.required()`. */
export const emailMatches = [EMAIL_PATTERN, { message: INVALID_EMAIL, excludeEmptyString: true }] as const;

/** Lower-cased and trimmed, for comparing two emails. */
export const emailKey = (email: string | undefined) => (email ?? '').trim().toLowerCase();
