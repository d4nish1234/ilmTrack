import React, { useState, type ReactElement, type ReactNode } from 'react';
import { FlatList, StyleSheet } from 'react-native';
import { Divider, Text } from 'react-native-paper';
import { colors, spacing, typography } from '../../constants/theme';
import { filterBySearch } from '../../utils/search';
import { PickRowSkeleton } from './PickRow';
import { SearchField } from './SearchField';

interface SearchListProps<T> {
  /** Everything there is to pick from; null while it loads. */
  items: T[] | null;
  keyOf: (item: T) => string;
  /** What the search looks in. */
  textOf: (item: T) => string;
  /** In the search box: "Search 12 students...". */
  placeholder: string;
  /** A PickRow. */
  renderItem: (item: T) => ReactElement;
  /** When there is nothing at all to pick from. */
  empty: string;
  /** Above the search box, given what it currently shows. */
  header?: (shown: T[], searching: boolean) => ReactNode;
  /** Under the last row. */
  note?: string;
  /** Set where a KeyboardAvoidingView around it already makes room. */
  keyboardHandled?: boolean;
}

/**
 * A long list to pick from (people, classes, students): a search box that
 * stays at the top, then edge-to-edge PickRows on a white page. The search box
 * is left out when there is only one thing.
 */
export function SearchList<T>({
  items,
  keyOf,
  textOf,
  placeholder,
  renderItem,
  empty,
  header,
  note,
  keyboardHandled = false,
}: SearchListProps<T>) {
  const [search, setSearch] = useState('');
  const canSearch = !items || items.length > 1;
  const searching = canSearch && search.trim() !== '';
  const shown = searching ? filterBySearch(items ?? [], textOf, search) : (items ?? []);

  return (
    <>
      {header?.(shown, searching)}
      {canSearch && (
        <SearchField
          placeholder={placeholder}
          value={search}
          onChangeText={setSearch}
          style={[styles.search, !!header && styles.underHeader]}
          autoCorrect={false}
          autoCapitalize="none"
        />
      )}
      <FlatList
        style={styles.list}
        data={shown}
        keyExtractor={keyOf}
        ItemSeparatorComponent={Divider}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={!keyboardHandled}
        renderItem={({ item }) => renderItem(item)}
        ListEmptyComponent={
          items ? (
            <Text variant={typography.body} style={styles.note}>
              {searching ? 'No matches.' : empty}
            </Text>
          ) : (
            <>
              {[0, 1, 2, 3, 4].map((i) => (
                <PickRowSkeleton key={i} />
              ))}
            </>
          )
        }
        ListFooterComponent={
          items && note ? (
            <Text variant={typography.caption} style={styles.note}>
              {note}
            </Text>
          ) : undefined
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  search: {
    margin: spacing.lg,
    marginBottom: spacing.sm,
  },
  underHeader: {
    marginTop: 0,
  },
  list: {
    flex: 1,
  },
  note: {
    color: colors.textSecondary,
    padding: spacing.lg,
  },
});
