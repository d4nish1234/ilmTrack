import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

/**
 * A bottom tab's icon: outlined, and filled on the tab you're on. Pass the
 * filled icon's name; its outline is the same name with `-outline`.
 *
 *   tabBarIcon: tabIcon('cog')
 */
export function tabIcon(filled: IconName) {
  const outline = `${filled}-outline` as IconName;
  // Cast: @expo/vector-icons' types predate React Native 0.88's ColorValue;
  // tab colours are always strings here.
  function TabIcon({ focused, color, size }: { focused: boolean; color: unknown; size: number }) {
    return <MaterialCommunityIcons name={focused ? filled : outline} size={size} color={color as string} />;
  }
  return TabIcon;
}
