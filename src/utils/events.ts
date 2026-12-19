/**
 * The usage events the app may record (services/event.service.ts), for the
 * console's Activity page. A fixed list: firestore.rules accepts these names
 * and no others (tests/events.test.ts keeps the two in step), and nothing a
 * person typed is ever part of an event.
 */

/** A form started (its first change), saved, or given up on (Discard). */
export const FORM_EVENTS = ['form_started', 'form_saved', 'form_discarded'] as const;

export const EVENT_NAMES = [
  ...FORM_EVENTS,
  /** A parent opened the Homework tab. */
  'homework_viewed',
  /** Someone tapped a push notification. */
  'notification_opened',
  /** Someone opened a homework's Quran link (the mushaf). */
  'quran_link_opened',
  /** A teacher opened their Time sheet (time clock). */
  'timesheet_opened',
  /** An org admin opened Timekeeping. */
  'timekeeping_opened',
] as const;

/** The forms whose start, save and discard are counted. */
export const FORM_NAMES = [
  'add_homework',
  'evaluate',
  'add_attendance',
  'add_student',
  'create_class',
  'add_shift',
  'edit_shift',
] as const;

export type EventName = (typeof EVENT_NAMES)[number];
export type FormEventName = (typeof FORM_EVENTS)[number];
export type FormName = (typeof FORM_NAMES)[number];

/** Optional context: which form, and the class or organization it was about. */
export interface EventContext {
  form?: FormName;
  classId?: string;
  orgId?: string;
}
