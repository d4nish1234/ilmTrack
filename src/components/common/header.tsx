import React from 'react';
import { Platform, type ColorValue } from 'react-native';
import type { NativeStackHeaderItem, NativeStackNavigationOptions } from 'expo-router/native-stack';
import { colors, fontWeight, headerButtonColor } from '../../constants/theme';
import { HeaderBack } from './HeaderBack';

type HeaderButton = (props: { tintColor?: ColorValue }) => React.ReactNode;

/** One custom header item with iOS 26's glass pill turned off. */
function plain(element: React.ReactNode): NativeStackHeaderItem[] {
  return element == null || element === false
    ? []
    : [{ type: 'custom', element: element as React.ReactElement, hidesSharedBackground: true }];
}

/**
 * A screen's header buttons, spread into its options:
 * `...headerButtons({ right: () => <IconButton ... /> })`. Use it for every
 * header button, never `headerLeft` / `headerRight` directly: iOS 26 draws
 * those on a glass pill, and on iOS a screen's `headerLeft` is ignored
 * anyway, because headerOptions sets the left items (the back arrow).
 */
export function headerButtons({ left, right }: { left?: HeaderButton | null; right?: HeaderButton }) {
  const tint = { tintColor: headerButtonColor };
  return {
    // null takes a left button away again (a multi-step sheet back on its
    // first step); undefined leaves the header's own.
    ...(left === null ? { headerLeft: () => null, unstable_headerLeftItems: () => [] } : {}),
    ...(left ? { headerLeft: left, unstable_headerLeftItems: () => plain(left(tint)) } : {}),
    ...(right ? { headerRight: right, unstable_headerRightItems: () => plain(right(tint)) } : {}),
  } satisfies NativeStackNavigationOptions;
}

/**
 * Every stack's header, spread into screenOptions: the brand colour, a white
 * title, and white buttons with no glass pill. Back is the arrow alone, never
 * the previous screen's title. On iOS it's our own arrow (HeaderBack) rather
 * than iOS's, whose pill can't be turned off; swipe-back is off in every
 * stack, so nothing is lost.
 */
export const headerOptions = {
  headerStyle: { backgroundColor: colors.brand },
  headerTintColor: headerButtonColor,
  headerTitleStyle: { fontWeight: fontWeight.semibold, color: colors.onPrimary },
  headerBackButtonDisplayMode: 'minimal',
  unstable_headerLeftItems: ({ canGoBack }) => (canGoBack ? plain(<HeaderBack />) : []),
} satisfies NativeStackNavigationOptions;

/**
 * Every sheet that slides up over a screen (add homework, evaluate, the Time
 * sheet, the shift sheet...). Spread into the route's options with
 * `...headerButtons({ right: () => <HeaderClose /> })`, and pin the sheet's
 * buttons in a SheetFooter.
 *
 * On iOS a full-height form sheet with the grabber line, dragged down to
 * close. The stacks turn gestures off (an accidental swipe-back mid-edit), but
 * this drag is on the sheet itself, so it's deliberate; a screen with unsaved
 * changes (useUnsavedChanges) still asks before it closes, because a drag
 * can't dismiss a sheet whose removal is prevented. Android has no sheet to
 * drag: a full-screen modal, closed with the X or the back button. A sheet
 * has no back arrow (it's in the same stack as the screen under it).
 */
export const sheetOptions = (
  Platform.OS === 'ios'
    ? {
        presentation: 'formSheet',
        sheetAllowedDetents: [1],
        sheetGrabberVisible: true,
        gestureEnabled: true,
        unstable_headerLeftItems: () => [],
      }
    : { presentation: 'modal' }
) satisfies NativeStackNavigationOptions;

/**
 * A sheet with little in it (a co-teacher): half the screen, so what it was
 * opened from stays in view. Otherwise the same as sheetOptions.
 */
export const shortSheetOptions = {
  ...sheetOptions,
  ...(Platform.OS === 'ios' ? { sheetAllowedDetents: [0.5] } : {}),
} satisfies NativeStackNavigationOptions;
