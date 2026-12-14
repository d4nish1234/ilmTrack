/**
 * Pure logic for importStudents: checking each row and spotting students who
 * are already in the class. No Firestore here, so it is tested without the
 * emulator (tests/importStudentsCore.test.ts).
 *
 * The rules match the app's add-student form
 * (app/(teacher)/classes/[classId]/students/add.tsx): a student needs a first
 * and last name and one or two parents, each with a first name, last name and
 * a valid email.
 */

export const IMPORT_LIMITS = {
  /** Rows per call. Keeps one import inside the function's timeout. */
  maxRows: 200,
  /** The app's form allows two parents. */
  maxParents: 2,
  maxNameLength: 100,
  maxEmailLength: 254,
} as const;

export interface ImportParent {
  firstName: string;
  lastName: string;
  email: string;
}

export interface ImportRow {
  firstName: string;
  lastName: string;
  parents: ImportParent[];
}

/** A student already in the class, as much as duplicate checks need. */
export interface ExistingStudent {
  id: string;
  firstName?: string;
  lastName?: string;
  parents?: { email?: string }[];
}

export type RowResult =
  | { row: number; status: 'ready'; student: ImportRow }
  | { row: number; status: 'invalid'; message: string }
  /** Already in the class (`studentId`) or earlier in this same file (`sameAsRow`). */
  | { row: number; status: 'duplicate'; studentId?: string; sameAsRow?: number };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const clean = (value: unknown): string =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';

const nameKey = (first?: string, last?: string) =>
  `${clean(first)} ${clean(last)}`.toLowerCase();

/** Check one row. Returns the cleaned student, or why it can't be added. */
export function checkRow(raw: unknown): { student: ImportRow } | { message: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const firstName = clean(r.firstName);
  const lastName = clean(r.lastName);

  if (!firstName || !lastName) return { message: 'Student first and last name are required.' };
  if (firstName.length > IMPORT_LIMITS.maxNameLength || lastName.length > IMPORT_LIMITS.maxNameLength) {
    return { message: 'Student name is too long.' };
  }

  const rawParents = Array.isArray(r.parents) ? r.parents : [];
  // A parent column left blank is not a parent; ignore it rather than fail.
  const filled = rawParents.filter((p) => {
    const q = (p ?? {}) as Record<string, unknown>;
    return clean(q.firstName) || clean(q.lastName) || clean(q.email);
  });

  if (filled.length === 0) return { message: 'At least one parent is required.' };
  if (filled.length > IMPORT_LIMITS.maxParents) return { message: 'At most 2 parents per student.' };

  const parents: ImportParent[] = [];
  for (const [i, p] of filled.entries()) {
    const q = p as Record<string, unknown>;
    const parent = {
      firstName: clean(q.firstName),
      lastName: clean(q.lastName),
      email: clean(q.email).toLowerCase(),
    };
    const label = `Parent ${i + 1}`;
    if (!parent.firstName || !parent.lastName) return { message: `${label} needs a first and last name.` };
    if (parent.firstName.length > IMPORT_LIMITS.maxNameLength || parent.lastName.length > IMPORT_LIMITS.maxNameLength) {
      return { message: `${label}'s name is too long.` };
    }
    if (!parent.email || parent.email.length > IMPORT_LIMITS.maxEmailLength || !EMAIL.test(parent.email)) {
      return { message: `${label}'s email doesn't look right.` };
    }
    parents.push(parent);
  }

  if (parents.length === 2 && parents[0].email === parents[1].email) {
    return { message: 'The two parents have the same email.' };
  }

  return { student: { firstName, lastName, parents } };
}

/**
 * Decide what happens to every row.
 *
 * A duplicate is the same name *and* a shared parent email, the same test the
 * console's transfer-student guard uses. A shared parent email alone means
 * brothers and sisters, which is normal and must not be skipped.
 *
 * That test is also what makes an import safe to run again: rows created by an
 * earlier, interrupted run now match a student in the class and are skipped.
 */
export function planImport(rows: unknown[], existing: ExistingStudent[]): RowResult[] {
  const known = existing.map((s) => ({
    key: nameKey(s.firstName, s.lastName),
    emails: new Set((s.parents ?? []).map((p) => clean(p.email).toLowerCase()).filter(Boolean)),
    studentId: s.id as string | undefined,
    row: undefined as number | undefined,
  }));

  return rows.map((raw, index) => {
    const row = index + 1;
    const checked = checkRow(raw);
    if ('message' in checked) return { row, status: 'invalid', message: checked.message };

    const { student } = checked;
    const key = nameKey(student.firstName, student.lastName);
    const emails = student.parents.map((p) => p.email);
    const match = known.find((k) => k.key === key && emails.some((e) => k.emails.has(e)));

    if (match) {
      return match.studentId
        ? { row, status: 'duplicate', studentId: match.studentId }
        : { row, status: 'duplicate', sameAsRow: match.row };
    }

    known.push({ key, emails: new Set(emails), studentId: undefined, row });
    return { row, status: 'ready', student };
  });
}
