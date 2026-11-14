import React from 'react';
import { Stack } from 'expo-router';
import { HeaderClose, HeaderBack } from '../../../../../../../src/components/common';
import { headerOptions, sheetOptions } from '../../../../../../../src/constants/theme';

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
          headerLeft: () => <HeaderBack />,
        }}
      />
      <Stack.Screen
        name="edit"
        options={{
          title: 'Edit Homework',
          ...sheetOptions,
          headerRight: () => <HeaderClose />,
        }}
      />
    </Stack>
  );
}
