import { describe, it, expect } from 'vitest';
import { QURAN_SITE, quranLinkForTitle } from '../src/utils/quranLink';
import { composeSurahAyahTitle } from '../src/data/quranSurahs';

/** The link the book icon should open for an ayah. */
const at = (surah: number, ayah: number) => `${QURAN_SITE}/#${surah}:${ayah}`;

describe('quranLinkForTitle (book icon on Quran Mode homework)', () => {
  it('links a Quran Mode title to its first ayah on Tanzil', () => {
    expect(quranLinkForTitle('Al-Baqarah 2:255 - Al-Baqarah 2:257')).toEqual({
      surahName: 'Al-Baqarah',
      surah: 2,
      ayah: 255,
      url: 'https://tanzil.net/#2:255',
    });
  });

  it('links a range across surahs, including one running backwards, to where it starts', () => {
    expect(quranLinkForTitle(composeSurahAyahTitle(78, 1, 79, 5))?.url).toBe(at(78, 1));
    expect(quranLinkForTitle(composeSurahAyahTitle(114, 1, 113, 5))?.url).toBe(at(114, 1));
  });

  it('round-trips every title Quran Mode can write for a surah', () => {
    for (const [s, last] of [[1, 7], [2, 286], [114, 6]]) {
      expect(quranLinkForTitle(composeSurahAyahTitle(s, 1, s, last))?.url).toBe(at(s, 1));
    }
  });

  it('ignores surrounding spaces', () => {
    expect(quranLinkForTitle('  Al-Mulk 67:1 - Al-Mulk 67:10 ')?.url).toBe(at(67, 1));
  });

  it('gives no link for ordinary homework', () => {
    expect(quranLinkForTitle("Practise the du'a for wudu")).toBeNull();
    expect(quranLinkForTitle('Read pages 3:15 - 4:20')).toBeNull();
    expect(quranLinkForTitle('')).toBeNull();
    expect(quranLinkForTitle(undefined)).toBeNull();
  });

  it('gives no link when the numbers do not match the surah names', () => {
    // Hand-edited: right shape, wrong surah name for 2.
    expect(quranLinkForTitle('Al-Fatihah 2:255 - Al-Fatihah 2:257')).toBeNull();
    // Ayah past the end of the surah, or a surah that does not exist.
    expect(quranLinkForTitle('Al-Fatihah 1:8 - Al-Fatihah 1:9')).toBeNull();
    expect(quranLinkForTitle('Al-Fatihah 1:0 - Al-Fatihah 1:7')).toBeNull();
    expect(quranLinkForTitle('Unknown 115:1 - Unknown 115:2')).toBeNull();
  });

  it('gives no link when the teacher added words to the title', () => {
    expect(quranLinkForTitle('Al-Baqarah 2:255 - Al-Baqarah 2:257 (revise)')).toBeNull();
  });
});
