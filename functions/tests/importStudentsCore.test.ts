import { describe, expect, it } from 'vitest';
import { checkRow, planImport } from '../src/importStudentsCore';

const parent = (email: string, firstName = 'Zainab', lastName = 'Ali') => ({ firstName, lastName, email });
const row = (firstName: string, lastName: string, ...parents: object[]) => ({ firstName, lastName, parents });

describe('checkRow', () => {
  it('accepts a student with one parent, tidying spaces and email case', () => {
    expect(checkRow(row('  Fatima ', 'Ali', parent(' Zainab.Ali@Example.com ')))).toEqual({
      student: { firstName: 'Fatima', lastName: 'Ali', parents: [parent('zainab.ali@example.com')] },
    });
  });

  it('ignores a parent whose columns are all blank', () => {
    const r = checkRow(row('Fatima', 'Ali', parent('z@example.com'), { firstName: '', lastName: ' ', email: '' }));
    expect('student' in r && r.student.parents).toHaveLength(1);
  });

  it.each([
    [row('', 'Ali', parent('z@example.com')), 'Student first and last name are required.'],
    [row('Fatima', 'Ali'), 'At least one parent is required.'],
    [row('Fatima', 'Ali', parent('a@x.co'), parent('b@x.co'), parent('c@x.co')), 'At most 2 parents per student.'],
    [row('Fatima', 'Ali', { firstName: 'Zainab', lastName: '', email: 'z@x.co' }), 'Parent 1 needs a first and last name.'],
    [row('Fatima', 'Ali', parent('zainab@gmial')), "Parent 1's email doesn't look right."],
    [row('Fatima', 'Ali', parent('z@x.co'), parent('Z@x.co', 'Omar')), 'The two parents have the same email.'],
  ])('refuses %#', (input, message) => {
    expect(checkRow(input)).toEqual({ message });
  });
});

describe('planImport', () => {
  const existing = [{ id: 's1', firstName: 'Fatima', lastName: 'Ali', parents: [{ email: 'zainab@x.co' }] }];

  it('skips a student already in the class: same name and a shared parent', () => {
    expect(planImport([row('fatima', 'ALI', parent('Zainab@x.co'))], existing)[0]).toEqual({
      row: 1,
      status: 'duplicate',
      studentId: 's1',
    });
  });

  it('adds a sibling: shared parent, different name', () => {
    expect(planImport([row('Ibrahim', 'Ali', parent('zainab@x.co'))], existing)[0].status).toBe('ready');
  });

  it('adds a namesake: same name, different parents', () => {
    expect(planImport([row('Fatima', 'Ali', parent('other@x.co'))], existing)[0].status).toBe('ready');
  });

  it('skips a row repeated later in the same file', () => {
    const plan = planImport([row('Musa', 'R', parent('m@x.co')), row('Musa', 'R', parent('m@x.co'))], []);
    expect(plan.map((r) => r.status)).toEqual(['ready', 'duplicate']);
    expect(plan[1]).toMatchObject({ sameAsRow: 1 });
  });

  it('numbers rows from 1 and keeps going past a bad one', () => {
    const plan = planImport([row('', '', parent('a@x.co')), row('Musa', 'R', parent('m@x.co'))], []);
    expect(plan.map((r) => [r.row, r.status])).toEqual([[1, 'invalid'], [2, 'ready']]);
  });
});
