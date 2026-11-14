import React from 'react';
import { Stack } from 'expo-router';
import { HeaderClose } from '../../../../../src/components/common';
import { headerOptions, sheetOptions } from '../../../../../src/constants/theme';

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
          headerRight: () => <HeaderClose />,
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
