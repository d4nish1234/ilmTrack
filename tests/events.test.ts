import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { EVENT_NAMES, FORM_EVENTS, FORM_NAMES } from '../src/utils/events';

// The rules list the allowed names by hand (rules can't import); keep them in step.
const rules = readFileSync('firestore.rules', 'utf8');
const block = rules.slice(rules.indexOf('match /events/{eventId}'), rules.indexOf('// Users collection'));
const listAfter = (marker: string) => {
  const start = block.indexOf('[', block.indexOf(marker));
  return [...block.slice(start, block.indexOf(']', start)).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
};

describe('usage event names', () => {
  it('match the names firestore.rules allows', () => {
    expect(listAfter('ev().name in').sort()).toEqual([...EVENT_NAMES].sort());
  });

  it('match the forms firestore.rules allows', () => {
    expect(listAfter('ev().form in').sort()).toEqual([...FORM_NAMES].sort());
  });

  it('start with form_ exactly when they are form events (the rules rely on it)', () => {
    for (const name of EVENT_NAMES) {
      expect(name.startsWith('form_')).toBe((FORM_EVENTS as readonly string[]).includes(name));
    }
  });
});
