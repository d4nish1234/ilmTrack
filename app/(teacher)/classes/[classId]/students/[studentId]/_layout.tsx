import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack } from '../../../../../../src/components/common';
import { headerOptions } from '../../../../../../src/constants/theme';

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
          headerLeft: () => <HeaderBack />,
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
    </Stack>
  );
}
