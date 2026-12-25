import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack, HeaderClose, headerOptions, sheetOptions, shortSheetOptions, headerButtons } from '../../../../src/components/common';


export default function ClassDetailLayout() {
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
          title: 'Class',
          ...headerButtons({ left: () => <HeaderBack /> }),
        }}
      />
      <Stack.Screen
        name="students"
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="edit"
        options={{
          title: 'Edit Class',
          // An edit screen, pushed (see "Edit screens"); the screen swaps in
          // the guarded back button once loaded.
          ...headerButtons({ left: () => <HeaderBack /> }),
        }}
      />
      <Stack.Screen
        name="choose-owner"
        options={{
          title: 'Class Owner',
          ...headerButtons({ left: () => <HeaderBack /> }),
        }}
      />
      <Stack.Screen
        name="teacher"
        options={{
          title: 'Teacher',
          ...shortSheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
      <Stack.Screen
        name="reports"
        options={{
          title: 'Reports',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
    </Stack>
  );
}
