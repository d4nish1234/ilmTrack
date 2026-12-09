import { QURAN_SURAHS, composeSurahAyahTitle } from '../data/quranSurahs';

/**
 * The website the book icon opens, and how it links to an ayah. This is the
 * only place that names the site: to switch sites, change these two lines
 * (and the expected links in tests/quranLink.test.ts).
 *
 * Tanzil, because it shows the Arabic without a translation. Quran.com was
 * tried first, but it opens in its English translation view and no link can
 * turn that off.
 */
export const QURAN_SITE = 'https://tanzil.net';
const ayahUrl = (surah: number, ayah: number) => `${QURAN_SITE}/#${surah}:${ayah}`;

/** Where a Quran Mode homework starts, and the link that opens it. */
export interface QuranLink {
  surahName: string;
  surah: number;
  ayah: number;
  /** QURAN_SITE at the first ayah of the homework. */
  url: string;
}

// "Al-Baqarah 2:255 - Al-Baqarah 2:257": the shape composeSurahAyahTitle writes.
const QURAN_TITLE = /^.+ (\d{1,3}):(\d{1,3}) - .+ (\d{1,3}):(\d{1,3})$/;

/**
 * The QURAN_SITE link for a Quran Mode homework, or null for any other.
 *
 * Quran Mode stores the range only in the title, so this reads it back from
 * there. A title counts only if it is exactly what Quran Mode would write for
 * those numbers (surah names included), so a typed or hand-edited title never
 * gets a link to the wrong place.
 *
 * Links to the first ayah; a range spanning surahs has no single page.
 */
export function quranLinkForTitle(title: string | undefined | null): QuranLink | null {
  const match = title?.trim().match(QURAN_TITLE);
  if (!match) return null;
  const [fromSurah, fromAyah, toSurah, toAyah] = match.slice(1).map(Number);

  const surah = QURAN_SURAHS.find((s) => s.number === fromSurah);
  const end = QURAN_SURAHS.find((s) => s.number === toSurah);
  if (!surah || !end) return null;
  if (fromAyah < 1 || fromAyah > surah.ayahCount || toAyah < 1 || toAyah > end.ayahCount) return null;
  if (composeSurahAyahTitle(fromSurah, fromAyah, toSurah, toAyah) !== title!.trim()) return null;

  return {
    surahName: surah.name,
    surah: fromSurah,
    ayah: fromAyah,
    url: ayahUrl(fromSurah, fromAyah),
  };
}
