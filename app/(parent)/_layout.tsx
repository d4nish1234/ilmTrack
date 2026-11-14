import { Tabs } from 'expo-router';
import { ChildFilterProvider } from '../../src/contexts/ChildFilterContext';
import { colors } from '../../src/constants/theme';
import { headerOptions, tabIcon } from '../../src/components/common';

export default function ParentLayout() {
  return (
    <ChildFilterProvider>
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
          tabBarIcon: tabIcon('home'),
        }}
      />
      <Tabs.Screen
        name="homework"
        options={{
          title: 'Homework',
          tabBarIcon: tabIcon('book-open'),
        }}
      />
      <Tabs.Screen
        name="attendance"
        options={{
          title: 'Attendance',
          tabBarIcon: tabIcon('clipboard-check'),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          headerShown: false,
          tabBarIcon: tabIcon('cog'),
        }}
      />
      </Tabs>
    </ChildFilterProvider>
  );
}
