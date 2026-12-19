import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, firestore } from '../config/firebase';
import type { EventContext, EventName } from '../utils/events';

/**
 * Records one usage event in `events` (see utils/events.ts and "Usage events"
 * in CLAUDE.md). Fire and forget: it never waits, never throws, and a failed
 * or offline write is simply dropped or sent later by Firestore, so it can't
 * slow down or break what the person is doing. Signed out, it does nothing.
 */
export function logEvent(name: EventName, context: EventContext = {}): void {
  // Waits for the saved sign-in to load: a notification tapped to open the
  // app arrives before it has.
  auth
    .authStateReady()
    .then(() => write(name, context))
    .catch(() => {});
}

function write(name: EventName, context: EventContext) {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const data: Record<string, unknown> = {
    uid,
    name,
    at: serverTimestamp(),
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    appVersion: Constants.expoConfig?.version ?? '',
  };
  // Only the keys given: the rules refuse empty or unknown ones.
  if (context.form) data.form = context.form;
  if (context.classId) data.classId = context.classId;
  if (context.orgId) data.orgId = context.orgId;
  try {
    addDoc(collection(firestore, 'events'), data).catch(() => {});
  } catch {
    // Never let counting get in the way.
  }
}
