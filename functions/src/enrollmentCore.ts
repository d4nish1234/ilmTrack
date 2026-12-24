/**
 * Pure logic for enrollment.ts: whose children a teacher may be shown, and
 * which names look like the same child. No Firestore here, so it is tested
 * without the emulator (tests/enrollmentCore.test.ts).
 */

const words = (value: string | undefined) =>
  (value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export interface Name {
  firstName?: string;
  lastName?: string;
}

/** Exactly the same name, give or take capitals, accents and spacing. */
export const sameName = (a: Name, b: Name): boolean =>
  !!words(a.firstName) && words(a.firstName) === words(b.firstName) && words(a.lastName) === words(b.lastName);

/** Edits (add, drop, change a letter) between two words. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** Two spellings of one word: a typo or two, or the short form (Abdul / Abdullah). */
function alike(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && long.startsWith(short)) return true;
  return distance(a, b) <= (short.length >= 6 ? 2 : short.length >= 3 ? 1 : 0);
}

/**
 * Could these be one child spelled two ways? Only ever asked about children
 * who share a parent's email, and only ever used to ask the teacher, never to
 * merge: brothers and sisters often have similar names. The last name doesn't
 * decide it, because one parent's child is often entered under either
 * parent's last name.
 */
export function looksLikeSameChild(a: Name, b: Name): boolean {
  const [aFirst, bFirst] = [words(a.firstName), words(b.firstName)];
  if (!aFirst || !bFirst) return false;
  if (alike(aFirst, bFirst)) return true;
  // First and last name swapped, or split differently between the two fields.
  const all = (n: Name) => `${words(n.firstName)} ${words(n.lastName)}`.trim().split(' ').sort().join(' ');
  return all(a) === all(b);
}

export interface ScopeClass {
  id: string;
  orgId?: string;
  /** The caller owns or co-teaches it. */
  teaches: boolean;
}

/**
 * May a child in `childClasses` be offered to someone adding to `target`?
 *
 * Yes when the child is in a class of the same school, or in one the caller
 * teaches. Never when they are also in a class of a *different* school: each
 * school keeps its own record, and is told nothing about the other's.
 */
export function mayOffer(target: ScopeClass, childClasses: ScopeClass[]): boolean {
  if (target.orgId && childClasses.some((c) => c.orgId && c.orgId !== target.orgId)) return false;
  return childClasses.some((c) => c.teaches || (!!target.orgId && c.orgId === target.orgId));
}
