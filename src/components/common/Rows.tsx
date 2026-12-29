import React, { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { Divider } from 'react-native-paper';

/**
 * A list's rows, with a line between them and never above the first or below
 * the last. Every list uses it (a FlatList: `ItemSeparatorComponent={Divider}`),
 * so rows never draw lines of their own. Give it the rows themselves, not a
 * fragment of them: a fragment counts as one row.
 */
export function Rows({ children }: { children: ReactNode }) {
  return (
    <View>
      {Children.toArray(children).map((row, i) => (
        <Fragment key={isValidElement(row) && row.key != null ? row.key : i}>
          {i > 0 && <Divider />}
          {row}
        </Fragment>
      ))}
    </View>
  );
}
