import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack, HeaderClose } from '../../../../src/components/common';
import { headerOptions, sheetOptions } from '../../../../src/constants/theme';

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
          headerLeft: () => <HeaderBack />,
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
          headerRight: () => <HeaderClose />,
        }}
      />
      <Stack.Screen
        name="reports"
        options={{
          title: 'Reports',
          ...sheetOptions,
          headerRight: () => <HeaderClose />,
        }}
      />
    </Stack>
  );
}
