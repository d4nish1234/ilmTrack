import { Tabs, router, useSegments } from 'expo-router';
import { SelectedClassProvider } from '../../src/contexts/SelectedClassContext';
import { useOrganizations } from '../../src/contexts/OrganizationContext';
import { TimeClockProvider } from '../../src/contexts/TimeClockContext';
import { colors } from '../../src/constants/theme';
import { headerOptions, tabIcon } from '../../src/components/common';

/**
 * Screens shown without the tab bar, so the action pinned to their bottom
 * (Save, Export, Continue) sits where the tabs were: the route path under the
 * tab. Add every edit screen here: see "Edit screens" in
 * app/(teacher)/CLAUDE.md. (Sheets already cover the tabs.)
 */
const NO_TAB_BAR = new Set([
  'organization/schedule',
  'organization/timesheet-export',
  'organization/timekeeping-reports',
  'organization/choose-people',
  'organization/location',
  // Each edit screen with the sheet over it, or the tabs come back under the sheet.
  'organization/class/[classId]/edit',
  'organization/class/[classId]/teacher',
  'organization/class/[classId]/students/[studentId]/edit',
  'organization/class/[classId]/students/[studentId]/parent',
  // A sheet, but the first screen of its own stack, which iOS shows full screen, tabs and all.
  'classes/[classId]/students/add',
  'classes/[classId]/students/add-many',
  'classes/[classId]/edit',
  'classes/[classId]/teacher',
  'classes/[classId]/students/[studentId]/edit',
  'classes/[classId]/students/[studentId]/parent',
]);


// Tab icons: outlined, filled on the tab you're on. Made once, not per render.
const schoolIcon = tabIcon('school');
const officeBuildingIcon = tabIcon('office-building');
const cogIcon = tabIcon('cog');

export default function TeacherLayout() {
  const { organizations } = useOrganizations();
  const segments = useSegments() as string[];
  const hideTabBar = NO_TAB_BAR.has(segments.slice(1).join('/'));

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
              tabBarStyle: hideTabBar ? { display: 'none' } : undefined,
              tabBarIcon: schoolIcon,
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
              tabBarIcon: officeBuildingIcon,
              headerShown: false,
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
      </TimeClockProvider>
    </SelectedClassProvider>
  );
}
