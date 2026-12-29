/**
 * The items whose text has every word typed, in any order and any case, so
 * "taha lateef" finds "Lateef, Taha". Nothing typed is everything.
 */
export function filterBySearch<T>(items: T[], textOf: (item: T) => string, search: string): T[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const text = textOf(item).toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
