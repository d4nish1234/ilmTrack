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
      <Stack.Screen
        name="[studentId]"
        // Its own stack draws the header: one bar, not two.
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
