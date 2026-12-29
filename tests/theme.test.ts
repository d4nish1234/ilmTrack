/**
 * Keeps the look in one place (src/constants/theme.ts): screens and
 * components use its colours, type scale and weights, never their own. If
 * this fails, use a theme token, or add one to the theme if nothing fits.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// The theme itself, and the PDFs, whose HTML has its own CSS.
const ALLOWED = new Set([
  'src/constants/theme.ts',
  'src/utils/reportUtils.ts',
  'src/utils/timesheetExport.ts',
  // The shared Button wraps Paper's.
  'src/components/common/Button.tsx',
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !ALLOWED.has(path) ? [path] : [];
  });
}

const files = [...sourceFiles('app'), ...sourceFiles('src')];

function offenders(pattern: RegExp): string[] {
  return files.flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, i) => (pattern.test(line) ? [`${path}:${i + 1}  ${line.trim()}`] : []))
  );
}

describe('the theme is the only place for the look', () => {
  it('has no hard-coded colours outside it', () => {
    expect(offenders(/['"]#[0-9a-fA-F]{3,8}['"]|rgba?\(/)).toEqual([]);
  });

  it('has no literal font weights or Paper variant names outside it', () => {
    expect(offenders(/fontWeight: ['"]|variant="(display|headline|title|body|label)/)).toEqual([]);
  });

  it("uses the shared components: Tappable, not TouchableOpacity; the shared Button, not Paper's", () => {
    expect(offenders(/<TouchableOpacity|import \{[^}]*\bButton\b[^}]*\} from 'react-native-paper'/)).toEqual([]);
  });

  it('keeps every signed-in page grey, with white cards', () => {
    // Whole pages only: sign-in stays white, and so do bars, sheets' footers and tables.
    const white = files
      .filter((path) => !path.includes('(auth)') && !path.endsWith('VersionGate.tsx') && !path.endsWith('ReportModal.tsx'))
      .filter((path) => /\n  container: \{\n    flex: 1,\n    backgroundColor: colors\.(background|card),/.test(readFileSync(path, 'utf8')));
    expect(white).toEqual([]);
  });

  it('shows a stored status only through StatusLabel or statusText', () => {
    // Printed as stored, a parent is "accepted" and attendance is lower case.
    expect(offenders(/^\s*\{[\w.?]*\.(status|inviteStatus)\}\s*$/)).toEqual([]);
  });
});
