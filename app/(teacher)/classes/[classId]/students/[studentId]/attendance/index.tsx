import React, { useState, useRef, useCallback } from 'react';
import { StyleSheet, View, FlatList } from 'react-native';
import { Text, Menu, IconButton, Divider } from 'react-native-paper';
import { router, useFocusEffect } from 'expo-router';
import { useStudentRoute } from '../../../../../../../src/hooks/useStudentRoute';
import { getAttendanceBetweenAsTeacher, updateAttendance, deleteAttendance } from '../../../../../../../src/services/attendance.service';
import { AddButton, AppSnackbar, Button, LoadingSpinner } from '../../../../../../../src/components/common';
import { Attendance, AttendanceStatus } from '../../../../../../../src/types';
import { AttendanceRow } from '../../../../../../../src/components/attendance/AttendanceRow';
import { MonthPager } from '../../../../../../../src/components/attendance/MonthPager';
import { monthLabel, monthOf, monthRange } from '../../../../../../../src/utils/months';
import { colors, spacing, typography } from '../../../../../../../src/constants/theme';

export default function AttendanceListScreen() {
  // The school's admins look, and change nothing.
  const { classId, studentId, asOrgAdmin: readOnly } = useStudentRoute();
  const [month, setMonth] = useState(() => monthOf(new Date()));
  // The month's records, and which month they are; null while it loads.
  const [loaded, setLoaded] = useState<{ month: string; records: Attendance[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [menuKey, setMenuKey] = useState(0);
  const lastMenuActionRef = useRef(0);

  // Menu handlers - increment key on open to force fresh Menu state
  const MENU_DEBOUNCE_MS = 300;

  const openMenu = useCallback((id: string) => {
    const now = Date.now();
    if (now - lastMenuActionRef.current < MENU_DEBOUNCE_MS) {
      return;
    }
    lastMenuActionRef.current = now;
    setMenuKey((k) => k + 1);
    setMenuId(id);
  }, []);

  const closeMenu = useCallback(() => {
    lastMenuActionRef.current = Date.now();
    setMenuId(null);
  }, []);

  // On opening, for another month, and on coming back from Add Attendance.
  useFocusEffect(
    useCallback(() => {
      if (!studentId || !classId) return;
      let current = true;
      setFailed(false);
      const { start, end } = monthRange(month);
      getAttendanceBetweenAsTeacher(studentId, classId, start, end)
        .then((records) => {
          if (current) setLoaded({ month, records });
        })
        .catch((error) => {
          console.error('Error fetching attendance:', error);
          if (current) setFailed(true);
        });
      return () => {
        current = false;
      };
      // `attempt` is Try Again.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [studentId, classId, month, attempt])
  );

  const attendance = loaded?.month === month ? loaded.records : null;
  const setRecords = (change: (records: Attendance[]) => Attendance[]) =>
    setLoaded((l) => (l ? { ...l, records: change(l.records) } : l));

  const handleStatusChange = async (id: string, status: AttendanceStatus) => {
    closeMenu();
    try {
      await updateAttendance(id, { status });
      // Update local state
      setRecords((prev) =>
        prev.map((a) => (a.id === id ? { ...a, status } : a))
      );
    } catch (error) {
      console.error('Error updating attendance:', error);
      setMessage("Couldn't update the attendance. Please try again.");
    }
  };

  const handleDelete = async (id: string) => {
    closeMenu();
    try {
      await deleteAttendance(id);
      // Update local state
      setRecords((prev) => prev.filter((a) => a.id !== id));
    } catch (error) {
      console.error('Error deleting attendance:', error);
      setMessage("Couldn't delete the attendance. Please try again.");
    }
  };

  const renderAttendance = ({ item }: { item: Attendance }) => (
    <AttendanceRow
      record={item}
      menu={
        readOnly ? undefined : (
          <Menu
            key={menuId === item.id ? menuKey : undefined}
            visible={menuId === item.id}
            onDismiss={closeMenu}
            anchor={
              <IconButton
                icon="dots-vertical"
                accessibilityLabel="More actions"
                size={20}
                onPress={() => openMenu(item.id)}
              />
            }
          >
            <Menu.Item
              title="Present"
              onPress={() => handleStatusChange(item.id, 'present')}
              leadingIcon="check"
            />
            <Menu.Item
              title="Absent"
              onPress={() => handleStatusChange(item.id, 'absent')}
              leadingIcon="close"
            />
            <Menu.Item
              title="Late"
              onPress={() => handleStatusChange(item.id, 'late')}
              leadingIcon="clock-alert"
            />
            <Menu.Item
              title="Excused"
              onPress={() => handleStatusChange(item.id, 'excused')}
              leadingIcon="account-check"
            />
            <Divider />
            <Menu.Item
              title="Delete"
              onPress={() => handleDelete(item.id)}
              leadingIcon="delete"
              titleStyle={{ color: colors.danger }}
            />
          </Menu>
        )
      }
    />
  );

  return (
    <View style={styles.container}>
      <MonthPager month={month} onChange={setMonth} />

      {attendance?.length ? (
        <FlatList
          data={attendance}
          renderItem={renderAttendance}
          ItemSeparatorComponent={Divider}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
        />
      ) : (
        <View style={styles.emptyState}>
          {attendance ? (
            <Text variant={typography.body} style={styles.emptyText}>
              No attendance in {monthLabel(month)}.
            </Text>
          ) : failed ? (
            <>
              <Text variant={typography.body} style={styles.emptyText}>
                Couldn&apos;t load this month.
              </Text>
              <Button mode="text" onPress={() => setAttempt((n) => n + 1)}>
                Try Again
              </Button>
            </>
          ) : (
            <LoadingSpinner />
          )}
        </View>
      )}

      {!readOnly && (
        <AddButton
          accessibilityLabel="Add attendance"
          onPress={() =>
            router.push({
              pathname: '/(teacher)/classes/add-attendance',
              params: { classId, studentId },
            })
          }
        />
      )}

      <AppSnackbar message={message} onDismiss={() => setMessage(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    // Clear of the round + button.
    paddingBottom: 80,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: colors.textSecondary,
  },
});
