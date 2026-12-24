/**
 * Organizations: read-only from the app. Created and staffed in ilmtrack-admin.
 *
 * Two different relationships, kept apart on purpose:
 * - Administering an organization: `members` / `memberUserIds` on the
 *   organization document. Only these people see the Organization tab.
 * - Teaching in one: being the owner or a co-teacher of a class whose `orgId`
 *   points at it. Read from each class's `adminUserIds`, never from
 *   `users/{uid}.adminClassIds` (a UI hint known to drift) and never from
 *   `invitedTeacherIds` on records (being removed in phase 4).
 */
import {
  collection,
  getDocs,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { firestore, functions } from '../config/firebase';
import type { Class, Organization, OrgTeacher } from '../types';

const organizationsRef = collection(firestore, 'organizations');
const classesRef = collection(firestore, 'classes');

/** The organizations this person administers, live. Empty for everyone else. */
export function subscribeToMyOrganizations(
  uid: string,
  onUpdate: (orgs: Organization[]) => void,
  onError: (error: Error) => void
): () => void {
  // The array-contains filter is what lets the rule's memberUserIds check pass
  // for a list query.
  const q = query(organizationsRef, where('memberUserIds', 'array-contains', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const orgs = snapshot.docs
        .map((d) => ({ ...d.data(), id: d.id }) as Organization)
        .sort((a, b) => a.name.localeCompare(b.name));
      onUpdate(orgs);
    },
    onError
  );
}

/**
 * Everyone who teaches one of these classes: each owner plus accepted
 * co-teachers. The owner is added explicitly in case `adminUserIds` has not
 * been written yet by the trigger.
 */
export function orgTeacherIds(
  classes: Pick<Class, 'teacherId' | 'adminUserIds'>[]
): string[] {
  const ids = new Set<string>();
  for (const cls of classes) {
    if (cls.teacherId) ids.add(cls.teacherId);
    for (const uid of cls.adminUserIds ?? []) ids.add(uid);
  }
  return [...ids];
}

/** The organization's classes, live, by name. Only its admins may read them all. */
export function subscribeToOrgClasses(
  orgId: string,
  onUpdate: (classes: Class[]) => void,
  onError: (error: Error) => void
): () => void {
  return onSnapshot(
    query(classesRef, where('orgId', '==', orgId)),
    (snapshot) =>
      onUpdate(
        snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as Class).sort((a, b) => a.name.localeCompare(b.name))
      ),
    onError
  );
}

/**
 * The organization's teachers with names, sorted by name. `alsoInclude` adds
 * people who don't teach one of its classes — its admins, who may track their
 * own time — so they can be scheduled too.
 */
export async function getOrgTeachers(orgId: string, alsoInclude: string[] = []): Promise<OrgTeacher[]> {
  const [classSnap, people] = await Promise.all([
    getDocs(query(classesRef, where('orgId', '==', orgId))),
    fetchPeople({ orgId, uids: alsoInclude, teachers: true }),
  ]);
  return toOrgTeachers(people, classSnap.docs.map((d) => ({ ...d.data(), id: d.id }) as Class));
}

/**
 * Just these people, for adding to a list already loaded with
 * getOrgTeachers: the Timekeeping screen fetches only the people a new week
 * brings in rather than the whole organization again. No classes are read, so
 * `classNames` is empty; anyone who teaches one of the organization's classes
 * is already in the first load.
 */
export async function getPeople(orgId: string, uids: string[]): Promise<OrgTeacher[]> {
  return toOrgTeachers(await fetchPeople({ orgId, uids: [...new Set(uids)] }), []);
}

type Person = Pick<OrgTeacher, 'uid' | 'firstName' | 'lastName' | 'email'>;

/** No client may read another person's `users` document; the function returns names and emails. */
async function fetchPeople(ask: { orgId: string; uids: string[]; teachers?: boolean }): Promise<Person[]> {
  return (await httpsCallable<typeof ask, { people: Person[] }>(functions, 'getOrgPeople')(ask)).data.people;
}

function toOrgTeachers(people: Person[], classes: Class[]): OrgTeacher[] {
  return people
    .map((person) => ({
      ...person,
      classNames: classes
        .filter((c) => orgTeacherIds([c]).includes(person.uid))
        .map((c) => c.name)
        .sort((a, b) => a.localeCompare(b)),
    }))
    .sort(byName);
}

/** By first then last name. */
export const byName = (a: OrgTeacher, b: OrgTeacher) =>
  `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);

export interface RosterStudent {
  id: string;
  firstName: string;
  lastName: string;
  parentCount: number;
}

/** Who is in one of the school's classes, by last name, for its admins. */
export async function getClassRoster(classId: string): Promise<RosterStudent[]> {
  const get = httpsCallable<{ classId: string }, { students: RosterStudent[] }>(functions, 'getClassRoster');
  return (await get({ classId })).data.students;
}
