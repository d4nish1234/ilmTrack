import { Tabs, router, useSegments } from 'expo-router';
import { SelectedClassProvider } from '../../src/contexts/SelectedClassContext';
import { useOrganizations } from '../../src/contexts/OrganizationContext';
import { TimeClockProvider } from '../../src/contexts/TimeClockContext';
import { colors } from '../../src/constants/theme';
import { headerOptions, tabIcon } from '../../src/components/common';

/**
 * Organization screens shown without the tab bar, so the action pinned to
 * their bottom (Save, Export, Continue) sits where the tabs were. Add every
 * edit screen here: see "Edit screens" in app/(teacher)/CLAUDE.md. (Sheets
 * opened with presentation: 'modal' already cover the tabs.)
 */
const NO_TAB_BAR = new Set(['schedule', 'timesheet-export', 'choose-people', 'location']);

export default function TeacherLayout() {
  const { organizations } = useOrganizations();
  const segments = useSegments() as string[];
  const hideTabBar = segments[1] === 'organization' && NO_TAB_BAR.has(segments[2] ?? '');

  return (
    <SelectedClassProvider>
      <TimeClockProvider>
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
              href: null, // Hide from tab bar
            }}
          />
          <Tabs.Screen
            name="classes"
            options={{
              title: 'Classes',
              tabBarIcon: tabIcon('school'),
              headerShown: false,
            }}
            listeners={{
              tabPress: (e) => {
                router.navigate('/(teacher)/classes');
              },
            }}
          />
          <Tabs.Screen
            name="organization"
            options={{
              title: 'Organization',
              // Only for people who administer an organization.
              href: organizations.length > 0 ? undefined : null,
              tabBarStyle: hideTabBar ? { display: 'none' } : undefined,
              tabBarIcon: tabIcon('office-building'),
              headerShown: false,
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
      </TimeClockProvider>
    </SelectedClassProvider>
  );
}
