import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack, HeaderClose, headerOptions, headerButtons, sheetOptions } from '../../../../../../src/components/common';


export default function StudentDetailLayout() {
  return (
    <Stack
      screenOptions={{
        ...headerOptions,
        gestureEnabled: false,
      }}
    >
      <Stack.Screen
        name="index"
        options={{
          title: 'Student',
          ...headerButtons({ left: () => <HeaderBack /> }),
        }}
      />
      <Stack.Screen
        name="homework"
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="attendance"
        options={{
          headerShown: false,
        }}
      />
      <Stack.Screen
        name="edit"
        options={{
          title: 'Edit Student',
        }}
      />
      <Stack.Screen
        name="parent"
        options={{
          title: 'Parent',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
    </Stack>
  );
}
