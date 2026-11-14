import { Stack } from 'expo-router';
import { headerOptions } from '../../../../../src/constants/theme';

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
          presentation: 'modal',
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
