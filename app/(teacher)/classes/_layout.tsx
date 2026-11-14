import React from 'react';
import { Stack } from 'expo-router';
import { HeaderClose, headerOptions, sheetOptions, headerButtons } from '../../../src/components/common';


export default function ClassesLayout() {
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
          title: 'Classes',
        }}
      />
      <Stack.Screen
        name="create"
        options={{
          title: 'Create Class',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="time"
        options={{
          title: 'Time',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="add-attendance"
        options={{
          title: 'Add Attendance',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="evaluate-homework"
        options={{
          title: 'Evaluate Homework',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="add-homework"
        options={{
          title: 'Add Homework',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="[classId]"
        // Its own stack draws the header: one bar, not two.
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
