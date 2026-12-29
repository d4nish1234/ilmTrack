/**
 * Keeps headers, sheets and tab icons working the one way they're built (see
 * "Sheets" and "Headers" in app/(teacher)/CLAUDE.md). Each rule here stops a
 * bug we've had from coming back; if one fails, follow the pattern rather
 * than loosening the test.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

const files = [...sourceFiles('app'), ...sourceFiles('src')].map((path) => ({
  path,
  text: readFileSync(path, 'utf8'),
}));

/** Lines matching `pattern`, as "path:line  text", for a readable failure. */
function linesMatching(pattern: RegExp, only: (path: string) => boolean = () => true): string[] {
  return files
    .filter((f) => only(f.path))
    .flatMap(({ path, text }) =>
      text.split('\n').flatMap((line, i) => (pattern.test(line) ? [`${path}:${i + 1}  ${line.trim()}`] : []))
    );
}

/** Each `<Tag ...>` opening (props included) in a file, with its line number. */
function openingTags(text: string, tag: string): { line: number; tag: string }[] {
  return [...text.matchAll(new RegExp(`<${tag}\\b[^>]*>`, 'g'))].map((m) => ({
    line: text.slice(0, m.index).split('\n').length,
    tag: m[0],
  }));
}

describe('headers', () => {
  it('adds header buttons only through headerButtons()', () => {
    // headerLeft / headerRight set directly get iOS 26's glass pill, and on
    // iOS a screen's own headerLeft is ignored (headerOptions sets the items).
    const allowed = new Set(['src/components/common/header.tsx', 'src/components/common/useUnsavedChanges.tsx']);
    expect(linesMatching(/\bheader(Left|Right)\s*:/, (p) => !allowed.has(p))).toEqual([]);
  });

  it('never colours a header button with colors.onPrimary', () => {
    // headerButtonColor is the one setting for header buttons.
    const headerIcon = /iconColor=\{colors\.onPrimary\}/;
    const inHeaders = files.flatMap(({ path, text }) => {
      const blocks = [...text.matchAll(/headerButtons\(\{[\s\S]*?\}\)/g)].map((m) => m[0]);
      return blocks.some((b) => headerIcon.test(b)) ? [path] : [];
    });
    expect(inHeaders).toEqual([]);
  });
});

describe('sheets', () => {
  const layouts = files.filter((f) => f.path.endsWith('_layout.tsx'));

  it('gives every sheet route the X', () => {
    // Each `...sheetOptions` or `...shortSheetOptions` in a layout's route options needs a HeaderClose
    // beside it, or the sheet has no way to close but a drag (none on Android).
    const missing = layouts.flatMap(({ path, text }) =>
      [...text.matchAll(/\.\.\.(?:sheet|shortSheet)Options,/g)].flatMap((m) => {
        const options = text.slice(m.index, text.indexOf('}}', m.index));
        return /<HeaderClose \/>/.test(options) ? [] : [`${path}:${text.slice(0, m.index).split('\n').length}`];
      })
    );
    expect(missing).toEqual([]);
  });

  const withFooter = files.filter((f) => f.text.includes('<SheetFooter>'));

  it('lets a pinned footer take the bottom safe area itself', () => {
    // A SafeAreaView with edges={['bottom']} around a SheetFooter leaves a
    // strip below the buttons where the scrolling content shows through.
    const bad = withFooter.flatMap(({ path, text }) =>
      openingTags(text, 'SafeAreaView').flatMap(({ line, tag }) => {
        const start = text.indexOf(tag);
        const body = text.slice(start, text.indexOf('</SafeAreaView>', start));
        return /edges=\{\['bottom'\]\}/.test(tag) && body.includes('<SheetFooter>') ? [`${path}:${line}`] : [];
      })
    );
    expect(bad).toEqual([]);
  });

  it('starts every sheet scroll view below the header', () => {
    // On iOS a form sheet's header sits over its content; without this the
    // first lines hide under it.
    const sheetFiles = [
      ...withFooter.map((f) => f.path),
      'app/(teacher)/classes/[classId]/reports.tsx',
      'src/components/timekeeping/ShiftSheet.tsx',
    ];
    const bad = files
      .filter((f) => sheetFiles.includes(f.path) && !f.path.endsWith('[classId]/edit.tsx'))
      .flatMap(({ path, text }) =>
        ['ScrollView', 'KeyboardAwareScrollView'].flatMap((tag) =>
          openingTags(text, tag)
            .filter((t) => t.tag.includes('contentContainerStyle') && !t.tag.includes('horizontal'))
            .filter((t) => !t.tag.includes('contentInsetAdjustmentBehavior="automatic"'))
            .map((t) => `${path}:${t.line}`)
        )
      );
    expect(bad).toEqual([]);
  });

  it('leaves after saving with useFinish, not a timer', () => {
    // A timer (or a router.back() after an await) goes back again after the
    // sheet was dragged away, taking the screen underneath with it.
    expect(linesMatching(/setTimeout\(\(\) => router\./)).toEqual([]);
  });

  it('guards every sheet form with something to type', () => {
    // Dragging a sheet down closes it, so typed work needs the
    // Keep editing / Discard / Save question. Sheets with only Close in the
    // footer save as you go (Evaluate's status buttons, the Time sheet's End),
    // so they have no form to guard.
    const closeOnly = (text: string) => {
      const footer = text.slice(text.indexOf('<SheetFooter>'), text.indexOf('</SheetFooter>'));
      return /Close/.test(footer) && !/onPress=\{(submit|handleSubmit|save)/.test(footer);
    };
    const unguarded = withFooter
      .filter(({ text }) => /<Input\b|<TextInput\b/.test(text) && !closeOnly(text))
      .filter(({ text }) => !text.includes('useUnsavedChanges('))
      .map((f) => f.path);
    expect(unguarded).toEqual([]);
  });
});

describe('keyboard', () => {
  // See "The keyboard never covers a button" in the root CLAUDE.md.
  const typesText = (text: string) => /<(Input|TextInput|SearchField|SearchList)\b/.test(text);

  it('uses the KeyboardAvoidingView that counts the header', () => {
    // React Native's own one ignores the header's height, so the keyboard
    // covers the buttons. The Surah picker is a Modal with no header or buttons.
    const allowed = new Set(['src/components/homework/SurahPickerModal.tsx']);
    const bad = files.filter(
      ({ path, text }) =>
        !allowed.has(path) && /import \{[^}]*\bKeyboardAvoidingView\b[^}]*\} from 'react-native';/.test(text)
    );
    expect(bad.map((f) => f.path)).toEqual([]);
    const noOffset = files.flatMap(({ path, text }) =>
      allowed.has(path)
        ? []
        : openingTags(text, 'KeyboardAvoidingView')
            .filter((t) => !t.tag.includes('automaticOffset'))
            .map((t) => `${path}:${t.line}`)
    );
    expect(noOffset).toEqual([]);
  });

  it('lifts a pinned footer above the keyboard on every screen with a text field', () => {
    // Evaluate and the Time sheet only have Close in the footer, and save as you go.
    const allowed = new Set([
      'src/components/homework/EvaluateHomeworkForm.tsx',
      'src/components/timeclock/TimeClockSheet.tsx',
    ]);
    const bad = files.filter(
      ({ path, text }) =>
        !allowed.has(path) &&
        text.includes('<SheetFooter>') &&
        typesText(text) &&
        !/<KeyboardAvoidingView\b|<KeyboardStickyView\b/.test(text)
    );
    expect(bad.map((f) => f.path)).toEqual([]);
  });

  it('pins buttons with SheetFooter, not a footer of its own', () => {
    // The sign-in screens' footer is a link inside the scrolling form.
    const bad = files.filter(
      ({ path, text }) => !path.startsWith('app/(auth)/') && typesText(text) && /style=\{styles\.footer\}/.test(text)
    );
    expect(bad.map((f) => f.path)).toEqual([]);
  });

  it('puts pop-ups with a text field in FormPopup', () => {
    // Paper's Modal centres on the whole screen, keyboard or not.
    const bad = files.filter(
      ({ path, text }) =>
        path !== 'src/components/common/FormPopup.tsx' &&
        typesText(text) &&
        /import \{[^}]*\b(Modal|Dialog)\b[^}]*\} from 'react-native-paper';/.test(text)
    );
    expect(bad.map((f) => f.path)).toEqual([]);
  });
});

describe('tab icons', () => {
  const glyphs = JSON.parse(
    readFileSync(
      'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json',
      'utf8'
    )
  ) as Record<string, number>;
  const used = files.flatMap(({ text }) => [...text.matchAll(/tabIcon\('([^']+)'\)/g)].map((m) => m[1]));

  it('are in use', () => {
    expect(used.length).toBeGreaterThan(0);
  });

  it('each has a filled and an outlined version', () => {
    // tabIcon() shows `${name}-outline` off the tab; a missing glyph renders as "?".
    const missing = used.flatMap((name) =>
      [name, `${name}-outline`].filter((glyph) => !(glyph in glyphs))
    );
    expect(missing).toEqual([]);
  });
});
