import React, { useState, useEffect, useRef, useCallback } from 'react';
import { StyleSheet, View, ScrollView } from 'react-native';
import { Text, Card, Chip, IconButton, Menu } from 'react-native-paper';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import { subscribeToStudent, getUserById } from '../../../../../../src/services/student.service';
import { subscribeToHomeworkAsTeacher } from '../../../../../../src/services/homework.service';
import { subscribeToAttendanceAsTeacher } from '../../../../../../src/services/attendance.service';
import { useAuth } from '../../../../../../src/contexts/AuthContext';
import { LoadingSpinner, Button } from '../../../../../../src/components/common';
import { Student, Homework, Attendance, Parent } from '../../../../../../src/types';
import { format } from 'date-fns';
import { colors, fontSize, spacing, statusColor, typography, headerButtonColor } from '../../../../../../src/constants/theme';

interface ParentDisplayInfo {
  firstName: string;
  lastName: string;
  email: string;
  inviteStatus: string;
}

export default function StudentDetailScreen() {
  const { classId, studentId } = useLocalSearchParams<{
    classId: string;
    studentId: string;
  }>();
  const { user } = useAuth();
  const [student, setStudent] = useState<Student | null>(null);
  const [parentDisplayInfo, setParentDisplayInfo] = useState<ParentDisplayInfo[]>([]);
  const [recentHomework, setRecentHomework] = useState<Homework[]>([]);
  const [recentAttendance, setRecentAttendance] = useState<Attendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuKey, setMenuKey] = useState(0);
  const lastMenuActionRef = useRef(0);

  // Fetch parent names from user profiles when they've signed up
  const fetchParentDisplayInfo = async (parents: Parent[]) => {
    const displayInfo: ParentDisplayInfo[] = await Promise.all(
      parents.map(async (parent) => {
        // If parent has signed up, get their name from user profile
        if (parent.userId) {
          const user = await getUserById(parent.userId);
          if (user) {
            return {
              firstName: user.firstName,
              lastName: user.lastName,
              email: parent.email,
              inviteStatus: parent.inviteStatus,
            };
          }
        }
        // Fall back to the name teacher entered
        return {
          firstName: parent.firstName,
          lastName: parent.lastName,
          email: parent.email,
          inviteStatus: parent.inviteStatus,
        };
      })
    );
    setParentDisplayInfo(displayInfo);
  };

  useEffect(() => {
    if (!studentId) return;

    const unsubStudent = subscribeToStudent(
      studentId,
      (data) => {
        setStudent(data);
        if (data?.parents) {
          fetchParentDisplayInfo(data.parents);
        }
        setLoading(false);
      },
      (error) => {
        // Permission error after student deletion — the doc no longer exists
        // so security rules fail. Treat as "student not found".
        if (error.message?.includes('permissions')) {
          setStudent(null);
        } else {
          console.error('Error fetching student:', error);
        }
        setLoading(false);
      }
    );

    // Always use AsTeacher variants — invitedTeacherIds includes the class owner,
    // so these work for both owners and co-teachers and show ALL records.
    const unsubHomework = subscribeToHomeworkAsTeacher(
      studentId,
      user!.uid,
      (data: Homework[]) => setRecentHomework(data.slice(0, 3)),
      (err: Error) => { if (!err.message?.includes('permissions')) console.error(err); }
    );

    const unsubAttendance = subscribeToAttendanceAsTeacher(
      studentId,
      user!.uid,
      (data: Attendance[]) => setRecentAttendance(data.slice(0, 5)),
      (err: Error) => { if (!err.message?.includes('permissions')) console.error(err); }
    );

    return () => {
      unsubStudent();
      unsubHomework();
      unsubAttendance();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId]);

  // Menu handlers - increment key on open to force fresh Menu state
  const MENU_DEBOUNCE_MS = 300;

  const openMenu = useCallback(() => {
    const now = Date.now();
    if (now - lastMenuActionRef.current < MENU_DEBOUNCE_MS) {
      return; // Ignore rapid open attempts
    }
    lastMenuActionRef.current = now;
    setMenuKey((k) => k + 1); // Force Menu remount for fresh state
    setMenuVisible(true);
  }, []);

  const closeMenu = useCallback(() => {
    // Always allow close, but record the time to prevent immediate reopen
    lastMenuActionRef.current = Date.now();
    setMenuVisible(false);
  }, []);


  if (loading) {
    return <LoadingSpinner message="Loading student..." />;
  }

  if (!student) {
    return (
      <View style={styles.errorContainer}>
        <Text>Student not found</Text>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: `${student.firstName} ${student.lastName}`,
          headerLeft: () => (
            <IconButton
              icon="arrow-left"
              iconColor={headerButtonColor}
              size={24}
              onPress={() => router.back()}
              style={styles.headerButton}
            />
          ),
          headerRight: () => (
            <Menu
              key={menuKey}
              visible={menuVisible}
              onDismiss={closeMenu}
              anchor={
                <IconButton
                  icon="dots-vertical"
                  iconColor={headerButtonColor}
                  size={24}
                  onPress={openMenu}
                  style={styles.headerButton}
                />
              }
              contentStyle={styles.menuContent}
            >
              <Menu.Item
                onPress={() => {
                  closeMenu();
                  router.push(`/(teacher)/classes/${classId}/students/${studentId}/edit`);
                }}
                title="Edit Student"
                leadingIcon="pencil"
              />
            </Menu>
          ),
        }}
      />

      <ScrollView style={styles.container}>
        {/* Quick Actions */}
        <View style={styles.quickActions}>
          <Button
            mode="contained"
            icon="clipboard-check"
            onPress={() =>
              router.push({
                pathname: '/(teacher)/classes/add-attendance',
                params: { classId, studentId },
              })
            }
            style={styles.actionButton}
          >
            Add Attendance
          </Button>
          <Button
            mode="contained"
            icon="book"
            onPress={() =>
              router.push({
                pathname: '/(teacher)/classes/add-homework',
                params: { classId, studentId },
              })
            }
            style={styles.actionButton}
          >
            Add Homework
          </Button>
        </View>

        {/* Parents Section */}
        <Card style={styles.card}>
          <Card.Title
            title="Parents/Guardians"
            right={() => (
              <Button
                mode="text"
                onPress={() =>
                  router.push(
                    `/(teacher)/classes/${classId}/students/${studentId}/parents`
                  )
                }
              >
                Edit
              </Button>
            )}
          />
          <Card.Content>
            {parentDisplayInfo.map((parent, index) => (
              <View key={index} style={styles.parentItem}>
                <View style={styles.parentInfo}>
                  <Text variant={typography.h5}>
                    {parent.firstName} {parent.lastName}
                  </Text>
                  <Text variant={typography.caption} style={styles.email}>
                    {parent.email}
                  </Text>
                </View>
                <Chip
                  compact
                  mode="outlined"
                  textStyle={styles.inviteStatus}
                  style={[
                    styles.statusChip,
                    parent.inviteStatus === 'accepted' && styles.acceptedChip,
                  ]}
                >
                  {parent.inviteStatus}
                </Chip>
              </View>
            ))}
          </Card.Content>
        </Card>

        {/* Recent Attendance */}
        <Card style={styles.card}>
          <Card.Title
            title="Recent Attendance"
            right={() => (
              <Button
                mode="text"
                onPress={() =>
                  router.push(
                    `/(teacher)/classes/${classId}/students/${studentId}/attendance`
                  )
                }
              >
                View All
              </Button>
            )}
          />
          <Card.Content>
            {recentAttendance.length > 0 ? (
              recentAttendance.map((record) => (
                <View key={record.id} style={styles.recordItem}>
                  <Text variant={typography.body}>
                    {record.date ? format(record.date.toDate(), 'MMM d, yyyy') : 'Today'}
                  </Text>
                  <Chip
                    compact
                    style={{ backgroundColor: statusColor(record.status) }}
                    textStyle={{ color: colors.onPrimary }}
                  >
                    {record.status}
                  </Chip>
                </View>
              ))
            ) : (
              <Text style={styles.emptyText}>No attendance records yet</Text>
            )}
          </Card.Content>
        </Card>

        {/* Recent Homework */}
        <Card style={styles.card}>
          <Card.Title
            title="Recent Homework"
            right={() => (
              <Button
                mode="text"
                onPress={() =>
                  router.push(
                    `/(teacher)/classes/${classId}/students/${studentId}/homework`
                  )
                }
              >
                View All
              </Button>
            )}
          />
          <Card.Content>
            {recentHomework.length > 0 ? (
              recentHomework.map((hw) => (
                <View key={hw.id} style={styles.homeworkItem}>
                  <View style={styles.homeworkInfo}>
                    <Text variant={typography.h5}>{hw.title}</Text>
                    <Text variant={typography.caption} style={styles.date}>
                      {hw.createdAt ? format(hw.createdAt.toDate(), 'MMM d, yyyy') : 'Just now'}
                    </Text>
                  </View>
                  <Chip compact mode="outlined">
                    {hw.status}
                  </Chip>
                </View>
              ))
            ) : (
              <Text style={styles.emptyText}>No homework assigned yet</Text>
            )}
          </Card.Content>
        </Card>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickActions: {
    flexDirection: 'row',
    padding: spacing.lg,
    gap: spacing.md,
  },
  actionButton: {
    flex: 1,
  },
  card: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    backgroundColor: colors.card,
  },
  parentItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  parentInfo: {
    flex: 1,
  },
  email: {
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusChip: {
    marginLeft: spacing.sm,
  },
  acceptedChip: {
    backgroundColor: colors.successSoft,
  },
  inviteStatus: {
    fontSize: fontSize.xs,
    textTransform: 'capitalize',
  },
  recordItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  homeworkItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  homeworkInfo: {
    flex: 1,
  },
  date: {
    color: colors.textSecondary,
    marginTop: 2,
  },
  emptyText: {
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  menuContent: {
    backgroundColor: colors.card,
  },
  headerButton: {
    margin: 0,
  },
});
