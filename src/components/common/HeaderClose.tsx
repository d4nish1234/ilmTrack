import React from 'react';
import { router } from 'expo-router';
import { IconButton } from 'react-native-paper';
import { headerButtonColor } from '../../constants/theme';

/**
 * The X at the top right of every sheet (see sheetOptions in theme.ts). Put it
 * in the route's options in the layout, so it's there while the sheet is
 * loading too. It goes back from JavaScript, so a sheet with unsaved changes
 * (useUnsavedChanges) still asks first.
 */
export function HeaderClose() {
  return (
    <IconButton
      icon="close"
      iconColor={headerButtonColor}
      size={24}
      style={{ margin: 0 }}
      onPress={() => router.back()}
      accessibilityLabel="Close"
    />
  );
}
