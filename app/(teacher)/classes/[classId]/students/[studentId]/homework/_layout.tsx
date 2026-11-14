import React from 'react';
import { Stack } from 'expo-router';
import { HeaderClose, HeaderBack, headerOptions, sheetOptions, headerButtons } from '../../../../../../../src/components/common';


export default function HomeworkLayout() {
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
          title: 'Homework History',
          ...headerButtons({ left: () => <HeaderBack /> }),
        }}
      />
      <Stack.Screen
        name="edit"
        options={{
          title: 'Edit Homework',
          ...sheetOptions,
          ...headerButtons({ right: () => <HeaderClose /> }),
        }}
      />
    </Stack>
  );
}
