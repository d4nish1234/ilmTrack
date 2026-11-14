import React from 'react';
import { router } from 'expo-router';
import { IconButton } from 'react-native-paper';
import { headerButtonColor } from '../../constants/theme';

/**
 * The back arrow for the first screen of a nested stack (a class, a student,
 * their homework or attendance history). Those screens have nothing earlier in
 * their own stack, so iOS shows no back button of its own; the outer stacks'
 * headers are hidden so there's one header bar, and this takes their place.
 *
 * Put it in the layout's options, not the screen's, so it's there while the
 * screen is loading or has nothing to show too.
 */
export function HeaderBack() {
  return (
    <IconButton
      icon="arrow-left"
      iconColor={headerButtonColor}
      size={24}
      style={{ margin: 0 }}
      onPress={() => router.back()}
      accessibilityLabel="Back"
    />
  );
}
