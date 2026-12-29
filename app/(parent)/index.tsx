import React, { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, ScrollView, RefreshControl, Linking, Platform, AppState } from 'react-native';
import { Text, IconButton } from 'react-native-paper';
import { router, useNavigation } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useAuth } from '../../src/contexts/AuthContext';
import { CardNote, CardRow, LoadingSpinner, SectionCard, StatusLabel, headerButtons } from '../../src/components/common';
import { QuranLinkButton } from '../../src/components/homework/HomeworkCard';
import { Student, Homework, Attendance } from '../../src/types';
import { firestore } from '../../src/config/firebase';
import { doc, getDoc } from 'firebase/firestore';
import { getHomeworkPaginatedForParent } from '../../src/services/homework.service';
import { getAttendancePaginatedForParent } from '../../src/services/attendance.service';
import { uniqueChildrenOf } from '../../src/utils/children';
import { format } from 'date-fns';
import { colors, fontWeight, radius, spacing, typography, headerButtonColor } from '../../src/constants/theme';

// The newest homework and attendance shown here; each tab has the rest.
const RECENT_COUNT = 5;

export default function ParentHomeScreen() {
  const { user, checkForNewInvites } = useAuth();
  const [students, setStudents] = useState<Student[]>([]);
  const [recentHomework, setRecentHomework] = useState<Homework[]>([]);
  const [recentAttendance, setRecentAttendance] = useState<Attendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [systemNotificationsDisabled, setSystemNotificationsDisabled] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [bannerReady, setBannerReady] = useState(false);

  // App-level notification preference
  const appNotificationsDisabled = user?.notificationsEnabled !== true;

  // Check system notification permission status
  const checkNotificationPermission = useCallback(async () => {
    const { status } = await Notifications.getPermissionsAsync();
    setSystemNotificationsDisabled(status !== 'granted');
  }, []);

  // Delay banner display by 15 seconds so first-time users can grant permission
  useEffect(() => {
    checkNotificationPermission();
    const timer = setTimeout(() => setBannerReady(true), 15000);
    return () => clearTimeout(timer);
  }, []);

  // Re-check permission when app returns to foreground (after user grants in system settings)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkNotificationPermission();
      }
    });
    return () => subscription.remove();
  }, [checkNotificationPermission]);

  const openSystemSettings = () => {
    if (Platform.OS === 'ios') {
      Linking.openURL('app-settings:');
    } else {
      Linking.openSettings();
    }
  };

  const openAppSettings = () => {
    router.push('/(parent)/settings');
  };

  // Determine which banner to show (system takes priority)
  const showSystemBanner = bannerReady && systemNotificationsDisabled && !bannerDismissed;
  const showAppBanner = bannerReady && !systemNotificationsDisabled && appNotificationsDisabled && !bannerDismissed;

  const fetchData = useCallback(async () => {
    if (!user?.studentIds?.length) {
      setLoading(false);
      return;
    }

    try {
      const studentDocs = await Promise.all(
        user.studentIds!.map((id) =>
          getDoc(doc(firestore, 'students', id)).catch(() => null)
        )
      );

      const studentList = studentDocs
        .filter((docSnap) => docSnap?.exists())
        .map((docSnap) => ({ id: docSnap!.id, ...docSnap!.data() })) as Student[];

      setStudents(studentList);

      if (user?.uid) {
        const [homework, attendance] = await Promise.all([
          getHomeworkPaginatedForParent(user.uid, RECENT_COUNT),
          getAttendancePaginatedForParent(user.uid, RECENT_COUNT),
        ]);
        setRecentHomework(homework.data);
        setRecentAttendance(attendance.data);
      }
    } catch (error) {
      console.error('Error fetching student data:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.studentIds, user?.uid]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    // Check for new invites (auto-links new students if found)
    await checkForNewInvites();
    // Then fetch the data (which will include any newly linked students)
    fetchData();
  }, [fetchData, checkForNewInvites]);

  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({
      ...headerButtons({
        right: () => (
          <IconButton
            icon="refresh"
            iconColor={headerButtonColor}
            size={24}
            onPress={onRefresh}
            disabled={refreshing}
          />
        ),
      }),
    });
  }, [navigation, onRefresh, refreshing]);

  const getStudentName = (studentId: string) => {
    const student = students.find((s) => s.id === studentId);
    return student ? `${student.firstName} ${student.lastName}` : 'Unknown';
  };


  if (loading) {
    return <LoadingSpinner message="Loading..." />;
  }

  if (!user?.studentIds?.length) {
    return (
      <ScrollView
        contentContainerStyle={styles.emptyContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        <Text variant={typography.h4} style={styles.emptyTitle}>
          Welcome, {user?.firstName}!
        </Text>
        <Text variant={typography.body} style={styles.emptyMessage}>
          You&apos;re not linked to any students yet. Please wait for a teacher to
          send you an invitation.
        </Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      <View style={styles.header}>
        <Text variant={typography.h2} style={styles.greeting}>
          Welcome, {user?.firstName}!
        </Text>
      </View>

      {/* System notification permission banner */}
      {showSystemBanner && (
        <View style={styles.notificationBanner}>
          <View style={styles.bannerContent}>
            <Text variant={typography.caption} style={styles.bannerText}>
              Notifications are disabled. You won&apos;t receive homework alerts.
            </Text>
            <Text
              variant={typography.labelSmall}
              style={styles.bannerLink}
              onPress={openSystemSettings}
            >
              Enable in Settings
            </Text>
          </View>
          <IconButton
            icon="close"
            size={16}
            onPress={() => setBannerDismissed(true)}
            style={styles.bannerClose}
          />
        </View>
      )}

      {/* App notification preference banner */}
      {showAppBanner && (
        <View style={styles.notificationBanner}>
          <View style={styles.bannerContent}>
            <Text variant={typography.caption} style={styles.bannerText}>
              Notifications are turned off. You won&apos;t receive homework alerts.
            </Text>
            <Text
              variant={typography.labelSmall}
              style={styles.bannerLink}
              onPress={openAppSettings}
            >
              Enable in App Settings
            </Text>
          </View>
          <IconButton
            icon="close"
            size={16}
            onPress={() => setBannerDismissed(true)}
            style={styles.bannerClose}
          />
        </View>
      )}

      <View style={styles.cards}>
        {/* Deduplicated by name: a child in two classes shows once */}
        <SectionCard title="Your Children">
          {uniqueChildrenOf(students).map((student) => (
            <CardRow key={student.id} title={`${student.firstName} ${student.lastName}`} />
          ))}
        </SectionCard>

        <SectionCard title="Recent Homework">
          {recentHomework.length === 0 && <CardNote>No homework assigned yet</CardNote>}
          {recentHomework.map((hw) => (
            <CardRow
              key={hw.id}
              title={hw.title}
              detail={`${getStudentName(hw.studentId)} · ${hw.createdAt ? format(hw.createdAt.toDate(), 'MMM d, yyyy') : 'Just now'}`}
              right={
                <>
                  <QuranLinkButton title={hw.title} />
                  <StatusLabel status={hw.status} />
                </>
              }
            />
          ))}
        </SectionCard>

        <SectionCard title="Recent Attendance">
          {recentAttendance.length === 0 && <CardNote>No attendance records yet</CardNote>}
          {recentAttendance.map((att) => (
            <CardRow
              key={att.id}
              title={att.date ? format(att.date.toDate(), 'EEEE, MMM d') : 'Today'}
              detail={getStudentName(att.studentId)}
              right={<StatusLabel status={att.status} />}
            />
          ))}
        </SectionCard>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: spacing.xl,
  },
  header: {
    padding: spacing.lg,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  greeting: {
    fontWeight: fontWeight.semibold,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  emptyTitle: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.lg,
  },
  emptyMessage: {
    color: colors.textSecondary,
    textAlign: 'center',
  },
  cards: {
    padding: spacing.lg,
    paddingBottom: 0,
    gap: spacing.md,
  },
  notificationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.warningSoft,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    paddingLeft: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.star,
  },
  bannerContent: {
    flex: 1,
  },
  bannerText: {
    color: colors.warning,
  },
  bannerLink: {
    color: colors.primary,
    marginTop: spacing.xs,
    textDecorationLine: 'underline',
  },
  bannerClose: {
    margin: 0,
  },
});
