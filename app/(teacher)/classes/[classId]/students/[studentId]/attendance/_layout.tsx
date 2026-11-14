import React from 'react';
import { Stack } from 'expo-router';
import { HeaderBack, headerOptions, headerButtons } from '../../../../../../../src/components/common';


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
          ...headerButtons({ left: () => <HeaderBack /> }),
        }}
      />
    </Stack>
  );
}
