import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  Text,
  FAB,
  IconButton,
  Menu,
} from 'react-native-paper';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { router, Stack } from 'expo-router';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useClasses } from '../../../src/hooks/useClasses';
import { useSelectedClass } from '../../../src/hooks/useSelectedClass';
import { ClassDropdown, StudentRow } from '../../../src/components/teacher';
import { TimeClockBar } from '../../../src/components/timeclock/TimeClockBar';
import { useTimeClock } from '../../../src/contexts/TimeClockContext';
import { AddButton, AppSnackbar, LoadingSpinner, SearchField, headerButtons } from '../../../src/components/common';
import { Student, AttendanceStatus } from '../../../src/types';
import { firestore } from '../../../src/config/firebase';
import { collection, query, where, onSnapshot, Timestamp } from 'firebase/firestore';
import {
  clearAttendanceForDate,
  setAttendanceForDate,
} from '../../../src/services/attendance.service';
import { subscribeToPendingHomeworkCounts } from '../../../src/services/homework.service';
import { getInvitedTeacherIds } from '../../../src/services/student.service';
import { colors, fontWeight, spacing, typography, headerButtonColor } from '../../../src/constants/theme';

interface TodayAttendance {
  [studentId: string]: AttendanceStatus | null;
}

export default function ClassesScreen() {
  const { user, checkForNewAdminInvites } = useAuth();
  const { classes, loading: classesLoading } = useClasses();
  const [refreshing, setRefreshing] = useState(false);
  const { selectedClassId, clearSelection } = useSelectedClass();
  const [students, setStudents] = useState<Student[]>([]);
  const [filteredStudents, setFilteredStudents] = useState<Student[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuKey, setMenuKey] = useState(0);
  const lastMenuActionRef = useRef(0);

  // Attendance state
  const [todayAttendance, setTodayAttendance] = useState<TodayAttendance>({});

  // Homework waiting to be evaluated, per student, for the Evaluate button.
  // Tagged with its class, so another class's counts never show while the
  // new class's listener is still loading.
  const [pending, setPending] = useState<{ classId: string; counts: Record<string, number> } | null>(null);
  const pendingCounts = pending && pending.classId === selectedClassId ? pending.counts : {};

  // The one row whose attendance panel is open, if any.
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  // Students with an attendance save still running (see StudentRow's busy).
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(new Set());

  const { refresh: refreshTimeClock } = useTimeClock();
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // The time clock too: a class just added to an organization, or
      // timekeeping just turned on, shows up without reopening the app.
      await Promise.all([checkForNewAdminInvites(), refreshTimeClock()]);
    } finally {
      setRefreshing(false);
    }
  }, [checkForNewAdminInvites, refreshTimeClock]);


  // Snackbar state
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Menu handlers
  const MENU_DEBOUNCE_MS = 300;

  const openMenu = useCallback(() => {
    const now = Date.now();
    if (now - lastMenuActionRef.current < MENU_DEBOUNCE_MS) return;
    lastMenuActionRef.current = now;
    setMenuKey((k) => k + 1);
    setMenuVisible(true);
  }, []);

  const closeMenu = useCallback(() => {
    lastMenuActionRef.current = Date.now();
    setMenuVisible(false);
  }, []);

  // Clear selected class if it was deleted
  useEffect(() => {
    if (!classesLoading && selectedClassId && !classes.find((c) => c.id === selectedClassId)) {
      clearSelection();
    }
  }, [classes, classesLoading, selectedClassId, clearSelection]);

  // Fetch students when class changes
  useEffect(() => {
    if (!selectedClassId || !user?.uid) {
      setStudents([]);
      setFilteredStudents([]);
      setTodayAttendance({});
      return;
    }

    setLoading(true);
    // Drop the last class's students, so nothing (the search's count) shows
    // them while this class loads.
    setStudents([]);
    setFilteredStudents([]);
    const studentsRef = collection(firestore, 'students');
    const selectedClass = classes.find((c) => c.id === selectedClassId);
    const isOwner = selectedClass?.teacherId === user?.uid;
    const q = isOwner
      ? query(
          studentsRef,
          where('classId', '==', selectedClassId),
          where('teacherId', '==', user?.uid)
        )
      : query(
          studentsRef,
          where('classId', '==', selectedClassId),
          where('invitedTeacherIds', 'array-contains', user?.uid)
        );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const studentList = snapshot.docs
          .map((doc) => ({ id: doc.id, ...doc.data() } as Student))
          .sort((a, b) => a.lastName.localeCompare(b.lastName));
        setStudents(studentList);
        setFilteredStudents(studentList);
        setLoading(false);
      },
      (error) => {
        console.error('Error fetching students:', error);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [selectedClassId, user?.uid, classes]);

  // Real-time listener for today's attendance
  useEffect(() => {
    if (!selectedClassId || !user?.uid) {
      setTodayAttendance({});
      return;
    }

    const today = new Date();
    const startOfDay = new Date(today);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(today);
    endOfDay.setHours(23, 59, 59, 999);

    const attendanceRef = collection(firestore, 'attendance');

    const q = query(
      attendanceRef,
      where('classId', '==', selectedClassId),
      where('invitedTeacherIds', 'array-contains', user?.uid),
      where('date', '>=', Timestamp.fromDate(startOfDay)),
      where('date', '<=', Timestamp.fromDate(endOfDay))
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const attendanceMap: TodayAttendance = {};
        snapshot.docs.forEach((doc) => {
          const data = doc.data();
          attendanceMap[data.studentId] = data.status || null;
        });
        setTodayAttendance(attendanceMap);
      },
      (error) => {
        console.error('Error listening to attendance:', error);
      }
    );

    return unsubscribe;
  }, [selectedClassId, user?.uid, classes]);

  // Real-time count of homework waiting to be evaluated
  useEffect(() => {
    if (!selectedClassId || !user?.uid) return;

    return subscribeToPendingHomeworkCounts(
      selectedClassId,
      user.uid,
      (counts) => setPending({ classId: selectedClassId, counts }),
      (error) => {
        // The count is a hint: without it the Evaluate button stays hidden,
        // and the student's page still lists the homework.
        console.error('Error listening to pending homework:', error);
        setPending(null);
      }
    );
  }, [selectedClassId, user?.uid]);

  // Filter students based on search query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredStudents(students);
      return;
    }

    const q = searchQuery.toLowerCase();
    const filtered = students.filter(
      (student) =>
        student.firstName.toLowerCase().includes(q) ||
        student.lastName.toLowerCase().includes(q)
    );
    setFilteredStudents(filtered);
  }, [searchQuery, students]);

  const handleStudentPress = (student: Student) => {
    router.navigate(`/(teacher)/classes/${selectedClassId}/students/${student.id}`);
  };

  // Attendance panel: Present, Absent, or Clear (null) for today
  const handleSetAttendance = async (student: Student, status: 'present' | 'absent' | null) => {
    if (!user?.uid || !selectedClassId || savingIds.has(student.id)) return;
    setOpenRowId(null);
    setSavingIds((prev) => new Set(prev).add(student.id));

    try {
      if (status === null) {
        await clearAttendanceForDate(student.id, selectedClassId, user.uid, new Date());
        setSnackbarMessage(`${student.firstName}'s attendance cleared`);
      } else {
        const freshTeacherIds = await getInvitedTeacherIds(selectedClassId);
        await setAttendanceForDate(
          student.id,
          selectedClassId,
          user.uid,
          new Date(),
          status,
          student.parentUserIds || [],
          freshTeacherIds
        );
        setSnackbarMessage(`${student.firstName} marked as ${status}`);
      }
      // The attendance listener updates the chip.
    } catch (error) {
      console.error('Error updating attendance:', error);
      setErrorMessage("Couldn't update attendance. Please try again.");
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(student.id);
        return next;
      });
    }
  };

  const handleNewHomework = (student: Student) => {
    setOpenRowId(null);
    if (!selectedClassId) return;
    router.push({
      pathname: '/(teacher)/classes/add-homework',
      params: { classId: selectedClassId, studentId: student.id },
    });
  };

  const handleEvaluate = (student: Student) => {
    setOpenRowId(null);
    if (!selectedClassId) return;
    router.push({
      pathname: '/(teacher)/classes/evaluate-homework',
      params: { classId: selectedClassId, studentId: student.id },
    });
  };

  const renderStudent = ({ item }: { item: Student }) => (
    <StudentRow
      student={item}
      status={todayAttendance[item.id] ?? null}
      pendingCount={pendingCounts[item.id] ?? 0}
      open={openRowId === item.id}
      busy={savingIds.has(item.id)}
      onOpenChange={(open) => setOpenRowId(open ? item.id : null)}
      onPress={() => handleStudentPress(item)}
      onEvaluate={() => handleEvaluate(item)}
      onNewHomework={() => handleNewHomework(item)}
      onSetAttendance={(status) => handleSetAttendance(item, status)}
    />
  );

  if (classesLoading) {
    return <LoadingSpinner message="Loading classes..." />;
  }

  return (
    <GestureHandlerRootView style={styles.container}>
      <Stack.Screen
        options={{
          ...headerButtons({
            right: () => (
              <IconButton
                icon="refresh"
                iconColor={headerButtonColor}
                size={24}
                onPress={handleRefresh}
                disabled={refreshing}
                style={{ margin: 0 }}
              />
            ),
          }),
        }}
      />
      {/* Class dropdown with menu */}
      <View style={styles.headerRow}>
        <View style={styles.dropdownContainer}>
          <ClassDropdown />
        </View>
        {selectedClassId && (
          <Menu
            key={menuKey}
            visible={menuVisible}
            onDismiss={closeMenu}
            anchor={
              <IconButton
                icon="dots-vertical"
                size={24}
                onPress={openMenu}
                style={styles.menuButton}
              />
            }
          >
            <Menu.Item
              onPress={() => {
                closeMenu();
                router.push(`/(teacher)/classes/${selectedClassId}/edit`);
              }}
              title="Edit Class"
              leadingIcon="pencil"
            />
            <Menu.Item
              onPress={() => {
                closeMenu();
                router.push(`/(teacher)/classes/${selectedClassId}/reports`);
              }}
              title="Reports"
              leadingIcon="file-document"
            />
          </Menu>
        )}
      </View>

      {/* Shown for the selected class's organization when it has timekeeping
          on, or while a shift is open (see timeClockScope). On white, in the
          same top section as the class picker and search; on the grey page
          when there's no class (an org admin with none). */}
      <View style={selectedClassId ? styles.timeBarArea : undefined}>
        <TimeClockBar />
      </View>

      {selectedClassId ? (
        <>
          <View style={styles.searchContainer}>
            <SearchField
              // The class size, now that there's no Students (n) heading.
              // Plain while loading or empty, so it never says "0 students".
              placeholder={
                students.length === 0
                  ? 'Search students...'
                  : `Search ${students.length} ${students.length === 1 ? 'student' : 'students'}...`
              }
              onChangeText={(text) => {
                setSearchQuery(text);
                // A panel left open would reopen when its row came back.
                setOpenRowId(null);
              }}
              value={searchQuery}
            />
          </View>

          {loading ? (
            <LoadingSpinner message="Loading students..." />
          ) : filteredStudents.length > 0 ? (
            <FlatList
              data={filteredStudents}
              renderItem={renderStudent}
              keyExtractor={(item) => item.id}
              extraData={[todayAttendance, pendingCounts, openRowId, savingIds]}
              contentContainerStyle={styles.listContent}
              // Scrolling away closes an open attendance panel.
              onScrollBeginDrag={() => setOpenRowId(null)}
            />
          ) : students.length === 0 ? (
            <View style={styles.emptyState}>
              <Text variant={typography.h4} style={styles.emptyTitle}>
                No students yet
              </Text>
              <Text variant={typography.body} style={styles.emptyMessage}>
                Add students to this class to get started
              </Text>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Text variant={typography.body} style={styles.emptyMessage}>
                No students match your search
              </Text>
            </View>
          )}

          <AddButton
            accessibilityLabel="Add student"
            label="Student"
            onPress={() =>
              router.push(`/(teacher)/classes/${selectedClassId}/students/add`)
            }
          />
        </>
      ) : classes.length === 0 ? (
        <View style={styles.emptyState}>
          <Text variant={typography.h4} style={styles.emptyTitle}>
            Welcome, {user?.firstName}!
          </Text>
          <Text variant={typography.body} style={styles.emptyMessage}>
            Create your first class to get started, or if you are waiting to be invited to a class, please reach out to the other teacher.
          </Text>
          <FAB
            icon="plus"
            label="Create Class"
            // Paper's FAB draws its label and icon in the dark onPrimaryContainer.
            color={colors.onPrimary}
            style={styles.createClassFab}
            onPress={() => router.push('/(teacher)/classes/create')}
          />
        </View>
      ) : (
        <View style={styles.emptyState}>
          <Text variant={typography.h4} style={styles.emptyTitle}>
            Select a class
          </Text>
          <Text variant={typography.body} style={styles.emptyMessage}>
            Use the dropdown above to select a class
          </Text>
        </View>
      )}

      <AppSnackbar
        type="success"
        message={snackbarMessage}
        onDismiss={() => setSnackbarMessage(null)}
      />
      <AppSnackbar message={errorMessage} onDismiss={() => setErrorMessage(null)} />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    zIndex: 1000,
  },
  dropdownContainer: {
    flex: 1,
  },
  // Clear of the dropdown, so its press ripple shows as a full circle.
  menuButton: {
    marginHorizontal: spacing.xs,
  },
  timeBarArea: {
    backgroundColor: colors.background,
  },
  // Kept tight below, so more student rows show. Its line closes the white
  // top section (class picker, Time bar, search), full width.
  searchContainer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: 80,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  emptyTitle: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.sm,
  },
  emptyMessage: {
    color: colors.textSecondary,
    textAlign: 'center',
  },
  createClassFab: {
    marginTop: spacing.xl,
    backgroundColor: colors.primary,
  },
});
