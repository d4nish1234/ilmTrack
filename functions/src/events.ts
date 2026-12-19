/**
 * Usage events (the app's services/event.service.ts) when an account goes.
 *
 * Deleting an account deletes its users/{uid} document (both the parent and
 * the teacher flow do), and this makes that person's events anonymous: the
 * `uid` is removed and the event kept, with its name, form, class or org,
 * time, platform and app version. So past counts on the console's Activity
 * page stay as they happened, and nothing links them to the person any more.
 * Decided 2026-12-19 (anonymise rather than delete, so trends stay accurate).
 *
 * Safe to re-run: an event with no uid is never matched again.
 */
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const BATCH = 400;

/** Removes the uid from every event of this account. Returns how many. */
export async function anonymiseEvents(uid: string): Promise<number> {
  const db = getFirestore();
  let total = 0;
  for (;;) {
    // Each pass picks up what's still linked, so no cursor is needed.
    const page = await db.collection('events').where('uid', '==', uid).limit(BATCH).get();
    if (page.empty) return total;
    const batch = db.batch();
    page.docs.forEach((d) => batch.update(d.ref, { uid: FieldValue.delete() }));
    await batch.commit();
    total += page.size;
  }
}

export const anonymiseEventsOnUserDelete = onDocumentDeleted(
  { document: 'users/{userId}', region: 'us-central1' },
  async (event) => {
    const count = await anonymiseEvents(event.params.userId);
    if (count > 0) console.log('events anonymised', { count });
  }
);
