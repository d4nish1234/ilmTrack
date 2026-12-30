import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View, FlatList, RefreshControl, ScrollView } from 'react-native';
import { Text, Chip, Divider, IconButton } from 'react-native-paper';
import { useNavigation } from 'expo-router';
import { useParentRecords } from '../../src/hooks/useParentRecords';
import { LoadingSpinner, headerButtons } from '../../src/components/common';
import { Attendance } from '../../src/types';
import { getAttendanceBetweenForParent } from '../../src/services/attendance.service';
import { AttendanceRow } from '../../src/components/attendance/AttendanceRow';
import { MonthPager } from '../../src/components/attendance/MonthPager';
import { monthLabel, monthOf, monthRange } from '../../src/utils/months';
import { colors, spacing, typography, headerButtonColor } from '../../src/constants/theme';

export default function ParentAttendanceScreen() {
  const [month, setMonth] = useState(() => monthOf(new Date()));
  // The whole month at once: a few records per child.
  const getMonth = useCallback(
    async (uid: string, _size: number, _last: unknown, studentIds: string[] | null) => {
      const { start, end } = monthRange(month);
      return { data: await getAttendanceBetweenForParent(uid, start, end, studentIds), lastDoc: null, hasMore: false };
    },
    [month]
  );
  const {
    children, selectedChildId, setSelectedChildId, hasStudents, records, loading, switching, failed,
    refresh, refreshing, studentName,
  } = useParentRecords(getMonth, month);

  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({
      ...headerButtons({
        right: () => (
          <IconButton
            icon="refresh"
            accessibilityLabel="Refresh"
            iconColor={headerButtonColor}
            size={24}
            onPress={refresh}
            disabled={refreshing}
          />
        ),
      }),
    });
  }, [navigation, refresh, refreshing]);

  const renderAttendance = ({ item }: { item: Attendance }) => (
    <AttendanceRow record={item} name={studentName(item.studentId)} />
  );

  if (loading) {
    return <LoadingSpinner message="Loading attendance..." />;
  }

  const failedMessage = `Couldn't load attendance. Pull down to try again.`;
  const emptyMessage = failed
    ? failedMessage
    : !hasStudents
    ? 'No students linked to your account yet.'
    : `No attendance in ${monthLabel(month)}.`;

  return (
    <View style={styles.container}>
      {children.length > 1 && (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
            <Chip
              selected={selectedChildId === null}
              onPress={() => setSelectedChildId(null)}
              style={styles.filterChip}
              mode="outlined"
            >
              All Children
            </Chip>
            {children.map((child) => (
              <Chip
                key={child.id}
                selected={selectedChildId === child.id}
                onPress={() => setSelectedChildId(child.id)}
                style={styles.filterChip}
                mode="outlined"
              >
                {child.firstName}
              </Chip>
            ))}
          </ScrollView>
        </View>
      )}
      {hasStudents && <MonthPager month={month} onChange={setMonth} />}
      <FlatList
        data={records}
        renderItem={renderAttendance}
        ItemSeparatorComponent={Divider}
        keyExtractor={(item) => item.id}
        contentContainerStyle={records.length > 0 ? styles.listContent : styles.emptyListContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={refresh} />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            {switching ? (
              <LoadingSpinner />
            ) : (
              <Text variant={typography.body} style={styles.emptyText}>
                {emptyMessage}
              </Text>
            )}
          </View>
        }
        ListFooterComponent={
          failed && records.length > 0 ? (
            <Text variant={typography.caption} style={styles.failedText}>{failedMessage}</Text>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  filterScroll: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  filterChip: {
    marginRight: spacing.xs,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  emptyListContent: {
    flexGrow: 1,
    padding: spacing.lg,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: colors.textSecondary,
  },
  failedText: {
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
});
