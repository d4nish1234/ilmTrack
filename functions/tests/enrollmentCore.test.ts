import { describe, expect, it } from 'vitest';
import { looksLikeSameChild, mayOffer } from '../src/enrollmentCore';

const n = (full: string) => {
  const [firstName, ...rest] = full.split(' ');
  return { firstName, lastName: rest.join(' ') };
};

describe('looksLikeSameChild', () => {
  it.each([
    ['Ahmed Khan', 'Ahmed Khan'],
    ['Ahmed Khan', 'ahmad  khan'],
    ['Mohammed Ali', 'Muhammad Ali'],
    ['Abdul Rahman', 'Abdullah Rahman'],
    ['Zoë Malik', 'Zoe Malik'],
    ['Asiya Khan', 'Asiya Mahmood'], // the other parent's last name
    ['Khan Ahmed', 'Ahmed Khan'],
    ['فاطمة علي', 'فاطمة علي'],
  ])('%s / %s: ask', (a, b) => expect(looksLikeSameChild(n(a), n(b))).toBe(true));

  it.each([
    ['Fatima Ali', 'Ibrahim Ali'],
    ['Yusuf Khan', 'Maryam Khan'],
    ['Ali Khan', 'Eva Khan'],
    ['Jo Khan', 'Mo Khan'],
  ])('%s / %s: brothers and sisters', (a, b) => expect(looksLikeSameChild(n(a), n(b))).toBe(false));

  it('says nothing about a missing name', () => {
    expect(looksLikeSameChild({ lastName: 'Khan' }, n('Ali Khan'))).toBe(false);
  });
});

describe('mayOffer', () => {
  const c = (id: string, orgId?: string, teaches = false) => ({ id, orgId, teaches });

  it('offers a child from another teacher of the same school', () =>
    expect(mayOffer(c('t', 'x', true), [c('a', 'x')])).toBe(true));
  it('offers a child from a class the caller teaches', () =>
    expect(mayOffer(c('t', undefined, true), [c('a', undefined, true)])).toBe(true));
  it('hides an unrelated teacher', () => expect(mayOffer(c('t', undefined, true), [c('a')])).toBe(false));
  it('does not treat two classes with no school as one school', () =>
    expect(mayOffer(c('t'), [c('a')])).toBe(false));
  it('hides another school, even from someone who teaches at both', () =>
    expect(mayOffer(c('t', 'x', true), [c('a', 'y', true)])).toBe(false));
  it('keeps the schools apart when a private class links them', () =>
    expect(mayOffer(c('t', 'x', true), [c('mine', undefined, true), c('a', 'y')])).toBe(false));
  it('hides a child in no class', () => expect(mayOffer(c('t', 'x', true), [])).toBe(false));
});
