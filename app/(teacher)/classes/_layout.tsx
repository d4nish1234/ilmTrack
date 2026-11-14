import { Stack } from 'expo-router';
import { headerOptions } from '../../../src/constants/theme';

export default function ClassesLayout() {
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
          title: 'Classes',
        }}
      />
      <Stack.Screen
        name="create"
        options={{
          title: 'Create Class',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="time"
        options={{
          title: 'Time',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="add-attendance"
        options={{
          title: 'Add Attendance',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="evaluate-homework"
        options={{
          title: 'Evaluate Homework',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="add-homework"
        options={{
          title: 'Add Homework',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="[classId]"
        // Its own stack draws the header: one bar, not two.
        options={{ headerShown: false }}
      />
    </Stack>
  );
}
