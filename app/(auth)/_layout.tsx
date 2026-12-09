import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        gestureEnabled: false,
      }}
    >
      <Stack.Screen name="login" />
      <Stack.Screen name="signup" />
      <Stack.Screen name="forgot-password" />
      <Stack.Screen name="verify-email" />
      {/* A help sheet (see "Feature help" in app/(teacher)/CLAUDE.md). */}
      <Stack.Screen
        name="how-it-works"
        options={{
          presentation: 'formSheet',
          sheetAllowedDetents: 'fitToContents',
          sheetGrabberVisible: true,
          sheetLargestUndimmedDetentIndex: 'none',
          gestureEnabled: true,
        }}
      />
      <Stack.Screen name="demo" options={{ presentation: 'fullScreenModal' }} />
    </Stack>
  );
}
