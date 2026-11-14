import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack, HeaderClose, headerOptions, sheetOptions, headerButtons } from '../../../../src/components/common';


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
          ...sheetOptions,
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
