import type { Student } from '../types';

const nameOf = (s: Student) => `${s.firstName.toLowerCase()}-${s.lastName.toLowerCase()}`;

/** Each child once: one child can have a record per class, under the same name. */
export function uniqueChildrenOf(students: Student[]): Student[] {
  const seen = new Map<string, Student>();
  for (const student of students) {
    if (!seen.has(nameOf(student))) seen.set(nameOf(student), student);
  }
  return Array.from(seen.values());
}

/** All the chosen child's records, or null for every child (also when the chosen one is gone). */
export function studentIdsOfChild(students: Student[], childId: string | null): string[] | null {
  const child = students.find((s) => s.id === childId);
  if (!child) return null;
  return students.filter((s) => nameOf(s) === nameOf(child)).map((s) => s.id);
}
