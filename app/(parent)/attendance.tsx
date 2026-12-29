import React, { useEffect } from 'react';
import { StyleSheet, View, FlatList, RefreshControl, ScrollView } from 'react-native';
import { Text, Chip, Divider, IconButton } from 'react-native-paper';
import { useNavigation } from 'expo-router';
import { useParentRecords } from '../../src/hooks/useParentRecords';
import { Button, LoadingSpinner, Row, StatusLabel, headerButtons } from '../../src/components/common';
import { Attendance } from '../../src/types';
import { getAttendancePaginatedForParent } from '../../src/services/attendance.service';
import { format } from 'date-fns';
import { colors, spacing, typography, headerButtonColor } from '../../src/constants/theme';

export default function ParentAttendanceScreen() {
  const {
    children, selectedChildId, setSelectedChildId, hasStudents, records, loading, switching, failed,
    hasMore, loadMore, loadingMore, refresh, refreshing, studentName,
  } = useParentRecords(getAttendancePaginatedForParent);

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
    <Row
      title={item.date ? format(item.date.toDate(), 'EEEE, MMM d, yyyy') : 'Today'}
      detail={studentName(item.studentId)}
      note={item.notes}
      right={<StatusLabel status={item.status} />}
    />
  );

  if (loading) {
    return <LoadingSpinner message="Loading attendance..." />;
  }

  const failedMessage = `Couldn't load attendance. Pull down to try again.`;
  const emptyMessage = failed
    ? failedMessage
    : !hasStudents
    ? 'No students linked to your account yet.'
    : selectedChildId
      ? 'No attendance records for this child yet.'
      : 'No attendance records yet.';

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
          <>
            {failed && records.length > 0 && (
              <Text variant={typography.caption} style={styles.failedText}>{failedMessage}</Text>
            )}
            {hasMore && (
              <Button
                mode="outlined"
                onPress={loadMore}
                loading={loadingMore}
                disabled={loadingMore}
                style={styles.loadMoreButton}
              >
                Load More
              </Button>
            )}
          </>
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
  loadMoreButton: {
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
  },
});
