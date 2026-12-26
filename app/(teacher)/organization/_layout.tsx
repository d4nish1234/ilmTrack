import React from 'react';
import { Stack } from 'expo-router';
import { HeaderClose, headerOptions, sheetOptions, shortSheetOptions, headerButtons } from '../../../src/components/common';


export default function OrganizationLayout() {
  return (
    <Stack
      screenOptions={{
        ...headerOptions,
        // Disable swipe-to-go-back gesture to prevent accidental navigation on older devices
        gestureEnabled: false,
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: 'Organization',
        }}
      />
      <Stack.Screen
        name="timekeeping"
        options={{
          title: 'Timekeeping',
        }}
      />
      <Stack.Screen
        name="timekeeping-settings"
        options={{
          title: 'Timekeeping Settings',
        }}
      />
      <Stack.Screen
        name="schedules"
        options={{
          title: 'Schedules',
        }}
      />
      <Stack.Screen
        name="schedule"
        options={{
          title: 'Schedule',
        }}
      />
      <Stack.Screen
        name="timesheet-export"
        options={{
          title: 'Export Timesheet',
        }}
      />
      <Stack.Screen
        name="timekeeping-reports"
        options={{
          title: 'Timekeeping Reports',
        }}
      />
      <Stack.Screen
        name="classes"
        options={{
          title: 'Classes',
        }}
      />
      <Stack.Screen
        name="class/[classId]/index"
        options={{
          title: 'Class',
        }}
      />
      <Stack.Screen
        name="class/[classId]/edit"
        options={{
          title: 'Edit Class',
        }}
      />
      <Stack.Screen
        name="class/[classId]/choose-owner"
        options={{
          title: 'Class Owner',
        }}
      />
      <Stack.Screen
        name="class/[classId]/teacher"
        options={{
          title: 'Teacher',
          ...shortSheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="class/[classId]/students/[studentId]/index"
        options={{
          title: 'Student',
        }}
      />
      <Stack.Screen
        name="class/[classId]/students/[studentId]/edit"
        options={{
          title: 'Edit Student',
        }}
      />
      <Stack.Screen
        name="class/[classId]/students/[studentId]/parent"
        options={{
          title: 'Parent',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="class/[classId]/students/[studentId]/homework"
        options={{
          title: 'Homework History',
        }}
      />
      <Stack.Screen
        name="class/[classId]/students/[studentId]/attendance"
        options={{
          title: 'Attendance History',
        }}
      />
      <Stack.Screen
        name="choose-people"
        options={{
          title: 'Choose People',
        }}
      />
      <Stack.Screen
        name="teacher/[teacherId]"
        options={{
          title: 'Shifts',
        }}
      />
      {/* Editors open as sheets, like Add Homework and Evaluate. */}
      <Stack.Screen
        name="shift"
        options={{
          title: 'Shift',
          // Dragged down to close; unsaved changes still ask (sheetOptions).
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      {/* Feature help: a native bottom sheet, as tall as its content. Unlike
          the editors, it can be swiped down or closed by tapping the dimmed
          screen behind it (nothing to lose); each counts as dismissing it. */}
      <Stack.Screen
        name="timekeeping-help"
        options={{
          presentation: 'formSheet',
          sheetAllowedDetents: 'fitToContents',
          sheetGrabberVisible: true,
          sheetLargestUndimmedDetentIndex: 'none',
          gestureEnabled: true,
          headerShown: false,
        }}
      />
      {/* An edit screen: back button, Save pinned to the bottom (see "Edit screens"). */}
      <Stack.Screen
        name="location"
        options={{
          title: 'Location',
        }}
      />
    </Stack>
  );
}
