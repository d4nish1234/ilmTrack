import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack } from '../../../../../../../src/components/common';
import { headerOptions } from '../../../../../../../src/constants/theme';

export default function AttendanceLayout() {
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
          title: 'Attendance History',
          headerLeft: () => <HeaderBack />,
        }}
      />
    </Stack>
  );
}
