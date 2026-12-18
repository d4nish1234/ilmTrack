import React from 'react';
import { Stack } from 'expo-router';
import { HeaderClose, headerOptions, sheetOptions, headerButtons } from '../../../../../src/components/common';


export default function StudentsLayout() {
  return (
    <Stack
      screenOptions={{
        ...headerOptions,
        gestureEnabled: false,
      }}
    >
      <Stack.Screen
        name="add"
        options={{
          title: 'Add Student',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      {/* How to import a whole class on the website: a native bottom sheet
          over Add Student, as tall as its content, closed by Got it, a swipe
          or a tap outside (see "Feature help" in app/(teacher)/CLAUDE.md). */}
      <Stack.Screen
        name="add-many"
        options={{
          presentation: 'formSheet',
          sheetAllowedDetents: 'fitToContents',
          sheetGrabberVisible: true,
          sheetLargestUndimmedDetentIndex: 'none',
          gestureEnabled: true,
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="[studentId]"
        // Its own stack draws the header: one bar, not two.
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
