import React from 'react';
import { router } from 'expo-router';
import { HeaderBackButton } from 'expo-router/react-navigation';
import { headerButtonColor } from '../../constants/theme';

/**
 * The back button for a screen whose header has none of its own: the first
 * screen of a nested stack (a class, a student, their homework or attendance
 * history), which has nothing earlier in its own stack. The outer stacks'
 * headers are hidden so there's one header bar, and this takes their place.
 *
 * The same arrow as the native back button (and useUnsavedChanges'), without
 * the previous screen's title. Put it in the layout's options, not the
 * screen's, so it's there while the screen is loading too.
 */
export function HeaderBack() {
  return (
    <HeaderBackButton
      tintColor={headerButtonColor}
      displayMode="minimal"
      onPress={() => router.back()}
      accessibilityLabel="Back"
    />
  );
}
