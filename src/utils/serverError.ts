/**
 * What to show when a Cloud Function refused. Its own refusals are written to
 * be read ("This teacher already has access"); anything else (offline, a
 * crash) gets the screen's fallback instead of "internal".
 */
const WRITTEN_FOR_PEOPLE = new Set(
  ['invalid-argument', 'already-exists', 'failed-precondition', 'not-found', 'permission-denied', 'aborted'].map((c) => `functions/${c}`)
);

export function serverMessage(err: unknown, fallback: string): string {
  const { code, message } = (err ?? {}) as { code?: string; message?: string };
  // Firebase adds the HTTP status to the end: "... first. [404]".
  return code && message && WRITTEN_FOR_PEOPLE.has(code) ? message.replace(/\s*\[\d{3}\]$/, '') : fallback;
}
