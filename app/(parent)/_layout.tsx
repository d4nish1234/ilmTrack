import { StatusBar } from 'expo-status-bar';
import { Tabs } from 'expo-router';
import { ChildFilterProvider } from '../../src/contexts/ChildFilterContext';
import { colors } from '../../src/constants/theme';
import { headerOptions, tabIcon } from '../../src/components/common';


// Tab icons: outlined, filled on the tab you're on. Made once, not per render.
const homeIcon = tabIcon('home');
const bookOpenIcon = tabIcon('book-open');
const clipboardCheckIcon = tabIcon('clipboard-check');
const cogIcon = tabIcon('cog');

export default function ParentLayout() {
  return (
    <ChildFilterProvider>
      {/* White clock, Wi-Fi and battery over the purple header. */}
      <StatusBar style="light" />
      <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.textSecondary,
        headerShown: true,
        ...headerOptions,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: homeIcon,
        }}
      />
      <Tabs.Screen
        name="homework"
        options={{
          title: 'Homework',
          tabBarIcon: bookOpenIcon,
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: 'Attendance',
          tabBarIcon: clipboardCheckIcon,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerShown: false,
          tabBarIcon: cogIcon,
        }}
      />
      </Tabs>
    </ChildFilterProvider>
  );
}
