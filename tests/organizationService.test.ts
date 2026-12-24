import { describe, it, expect, vi } from 'vitest';

// The service creates collection references at load time. Stub Firebase so
// the pure helper can be tested without a network, as studentService.test.ts does.
vi.mock('../src/config/firebase', () => ({
  firestore: {},
  functions: {},
}));

const askPeople = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', () => ({ httpsCallable: () => askPeople }));

vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  query: () => ({}),
  where: () => ({}),
}));

import { getDocs } from 'firebase/firestore';
import { getOrgTeachers, getPeople, orgTeacherIds } from '../src/services/organization.service';

const snap = (docs: { id: string; data: object }[]) => ({ docs: docs.map((d) => ({ id: d.id, data: () => d.data })) });

describe('orgTeacherIds', () => {
  it('includes owners and co-teachers, once each', () => {
    expect(
      orgTeacherIds([
        { teacherId: 'a', adminUserIds: ['a', 'b'] },
        { teacherId: 'c', adminUserIds: ['c', 'b'] },
      ]).sort()
    ).toEqual(['a', 'b', 'c']);
  });

  it('includes the owner even before the trigger has written adminUserIds', () => {
    expect(orgTeacherIds([{ teacherId: 'a' }])).toEqual(['a']);
  });

  it('is empty for an organization with no classes', () => {
    expect(orgTeacherIds([])).toEqual([]);
  });
});

const person = (uid: string, firstName: string) => ({ uid, firstName, lastName: 'M', email: `${uid}@x.com` });

describe('getOrgTeachers', () => {
  it("includes the org's admins, who may track time without teaching a class", async () => {
    vi.mocked(getDocs).mockResolvedValueOnce(
      snap([{ id: 'c1', data: { name: 'Hifz A', teacherId: 't1', adminUserIds: ['t1'] } }]) as never
    );
    askPeople.mockResolvedValueOnce({ data: { people: [person('t1', 'Sara'), person('a1', 'Ali')] } });
    const teachers = await getOrgTeachers('org1', ['a1', 't1']);
    expect(askPeople).toHaveBeenCalledWith({ orgId: 'org1', uids: ['a1', 't1'], teachers: true });
    expect(teachers.map((t) => [t.uid, t.classNames])).toEqual([
      ['a1', []],
      ['t1', ['Hifz A']],
    ]);
  });
});

describe('getPeople', () => {
  it('asks for only those people, once each, and reads no classes', async () => {
    vi.mocked(getDocs).mockReset();
    askPeople.mockResolvedValueOnce({ data: { people: [person('b', 'Zara'), person('a', 'Ali')] } });
    const people = await getPeople('org1', ['b', 'a', 'a']);
    expect(askPeople).toHaveBeenLastCalledWith({ orgId: 'org1', uids: ['b', 'a'] });
    expect(vi.mocked(getDocs)).not.toHaveBeenCalled();
    expect(people.map((p) => p.uid)).toEqual(['a', 'b']);
  });
});
