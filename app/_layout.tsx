import { useEffect, useRef } from 'react';
import { Stack, ThemeProvider, useRouter, useSegments } from 'expo-router';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { StyleSheet } from 'react-native';
import { AuthProvider, useAuth } from '../src/contexts/AuthContext';
import { OrganizationProvider } from '../src/contexts/OrganizationContext';
import { LoadingSpinner, KeyboardAccessory } from '../src/components/common';
import VersionGate from '../src/components/VersionGate';
import {
  setupNotificationChannel,
  addNotificationListeners,
} from '../src/services/notification.service';
import { logEvent } from '../src/services/event.service';
import { auth } from '../src/config/firebase';
import { navigationTheme, theme } from '../src/constants/theme';


function RootLayoutNav() {
  const { user, loading, emailVerified, registerPushNotifications } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const notificationsRegistered = useRef(false);

  // Set up notification channel and listeners
  useEffect(() => {
    setupNotificationChannel();

    const cleanup = addNotificationListeners(
      (notification) => {
        console.log('Notification received:', notification);
      },
      (response) => {
        console.log('Notification tapped:', response);
        logEvent('notification_opened');
        // Navigate based on notification data if needed
        const data = response.notification.request.content.data;
        if (data?.type === 'homework' && data?.studentId) {
          // Could navigate to homework screen
        }
      }
    );

    return cleanup;
  }, []);

  // Register for push notifications when user is verified
  useEffect(() => {
    if (user && emailVerified && !notificationsRegistered.current) {
      notificationsRegistered.current = true;
      registerPushNotifications();
    }
    if (!user) {
      notificationsRegistered.current = false;
    }
  }, [user, emailVerified, registerPushNotifications]);

  useEffect(() => {
    if (loading) return;

    const inAuthGroup = segments[0] === '(auth)';
    const inTeacherGroup = segments[0] === '(teacher)';
    const inParentGroup = segments[0] === '(parent)';
    const onVerifyPage = segments[1] === 'verify-email';

    // Check auth.currentUser directly to avoid stale context state
    const isEmailVerified = emailVerified || auth.currentUser?.emailVerified;

    if (!user && !inAuthGroup) {
      // User is not signed in, redirect to login
      router.replace('/(auth)/login');
    } else if (user) {
      // Check if email is verified
      if (!isEmailVerified) {
        // User needs to verify email
        if (!onVerifyPage) {
          router.replace('/(auth)/verify-email');
        }
      } else if (inAuthGroup) {
        // Email is verified, redirect from auth pages to appropriate home
        if (user.role === 'teacher') {
          router.replace('/(teacher)');
        } else {
          router.replace('/(parent)');
        }
      } else if (user.role === 'teacher' && inParentGroup) {
        // Teacher trying to access parent routes
        router.replace('/(teacher)');
      } else if (user.role === 'parent' && inTeacherGroup) {
        // Parent trying to access teacher routes
        router.replace('/(parent)');
      }
    }
  }, [user, loading, emailVerified, segments, router]);

  if (loading) {
    return <LoadingSpinner message="Loading..." />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // Disable swipe gestures to prevent accidental navigation on older devices
        gestureEnabled: false,
      }}
    >
      {/* The status bar colour is set here, per screen, not with expo-status-bar's
          <StatusBar>: on iOS each native-stack screen reports its own style and
          ignores <StatusBar>. Screens inside inherit it. White text over the
          purple header once signed in; dark on the white sign-in screens. */}
      <Stack.Screen name="(auth)" options={{ statusBarStyle: 'dark' }} />
      <Stack.Screen name="(teacher)" options={{ statusBarStyle: 'light' }} />
      <Stack.Screen name="(parent)" options={{ statusBarStyle: 'light' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.container}>
      <SafeAreaProvider>
        {/* Keyboard tracking for KeyboardAwareScrollView in the sheet forms. */}
        <KeyboardProvider>
          <PaperProvider theme={theme}>
            {/* Above AuthProvider on purpose: an unsupported build is stopped
                before it can sign in or issue a query. */}
            <VersionGate>
              <AuthProvider>
                {/* Subscribes only for teachers; parents get an empty list. */}
                <OrganizationProvider>
                  <ThemeProvider value={navigationTheme}>
                    <RootLayoutNav />
                  </ThemeProvider>
                </OrganizationProvider>
              </AuthProvider>
            </VersionGate>
          </PaperProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
      {/* iOS keyboard accessory with "Done" button */}
      <KeyboardAccessory />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
