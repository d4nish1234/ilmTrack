/**
 * One naming style per kind of file (see "File names" in CLAUDE.md). If this
 * fails, rename the file rather than loosening the test.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'fs';
import { basename, join } from 'path';

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesIn(path);
    return /\.(ts|tsx|mjs|sh)$/.test(name) ? [path] : [];
  });
}

/** The name without its extensions or the kind suffix: `class.service.ts` → `class`. */
const stem = (path: string) => basename(path).split('.')[0];

const kebab = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const camel = /^[a-z][a-zA-Z0-9]*$/;
const pascal = /^[A-Z][a-zA-Z0-9]*$/;
// expo-router's own names: _layout, index, [classId].
const routerName = /^(_layout|index|\[[a-zA-Z]+\])$/;

function misnamed(paths: string[], ok: (stem: string, path: string) => boolean): string[] {
  return paths.filter((p) => !ok(stem(p), p));
}

describe('file names', () => {
  it('screens in app/ are kebab-case', () => {
    expect(misnamed(filesIn('app'), (s) => routerName.test(s) || kebab.test(s))).toEqual([]);
  });

  it('components and contexts are PascalCase (camelCase when they export functions, not a component)', () => {
    const paths = [...filesIn('src/components'), ...filesIn('src/contexts')];
    expect(misnamed(paths, (s) => pascal.test(s) || camel.test(s))).toEqual([]);
    expect(misnamed(filesIn('src/contexts'), (s) => pascal.test(s))).toEqual([]);
  });

  it('everything else in src/, functions/src/ and tests/ is camelCase', () => {
    const paths = [
      ...filesIn('src').filter((p) => !/src\/(components|contexts)\//.test(p)),
      ...filesIn('functions/src'),
      ...filesIn('tests'),
    ];
    expect(misnamed(paths, (s) => camel.test(s))).toEqual([]);
  });

  it('scripts are kebab-case', () => {
    expect(misnamed(filesIn('scripts'), (s) => kebab.test(s))).toEqual([]);
  });
});
