import { describe, expect, it } from 'vitest';
import type { Student } from '../src/types';
import { studentIdsOfChild, uniqueChildrenOf } from '../src/utils/children';

const kid = (id: string, firstName: string) => ({ id, firstName, lastName: 'Khan' }) as Student;
const students = [kid('1', 'Sara'), kid('2', 'Ali'), kid('3', 'sara')];

describe("a parent's children", () => {
  it('shows a child in two classes once', () => {
    expect(uniqueChildrenOf(students).map((s) => s.id)).toEqual(['1', '2']);
  });
  it('asks for both records of that child', () => {
    expect(studentIdsOfChild(students, '1')).toEqual(['1', '3']);
    expect(studentIdsOfChild(students, '2')).toEqual(['2']);
  });
  it('means everyone when none is chosen, or the chosen one is gone', () => {
    expect(studentIdsOfChild(students, null)).toBeNull();
    expect(studentIdsOfChild(students, 'gone')).toBeNull();
  });
});
