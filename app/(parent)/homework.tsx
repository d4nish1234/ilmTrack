import React, { useEffect, useCallback } from 'react';
import { StyleSheet, View, FlatList, RefreshControl, ScrollView } from 'react-native';
import { Text, Chip, IconButton } from 'react-native-paper';
import { useFocusEffect, useNavigation } from 'expo-router';
import { useParentRecords } from '../../src/hooks/useParentRecords';
import { Button, LoadingSpinner, headerButtons } from '../../src/components/common';
import { HomeworkCard } from '../../src/components/homework/HomeworkCard';
import { Homework } from '../../src/types';
import { getHomeworkPaginatedForParent } from '../../src/services/homework.service';
import { logEvent } from '../../src/services/event.service';
import { colors, spacing, typography, headerButtonColor } from '../../src/constants/theme';

export default function ParentHomeworkScreen() {
  const {
    children, selectedChildId, setSelectedChildId, hasStudents, records, loading, switching, failed,
    hasMore, loadMore, loadingMore, refresh, refreshing, studentName,
  } = useParentRecords(getHomeworkPaginatedForParent);
  // Counted each time the tab comes into view (utils/events.ts).
  useFocusEffect(useCallback(() => logEvent('homework_viewed'), []));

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

  const renderHomework = ({ item }: { item: Homework }) => (
    <HomeworkCard homework={item} studentName={studentName(item.studentId)} style={styles.card} />
  );

  if (loading) {
    return <LoadingSpinner message="Loading homework..." />;
  }

  const failedMessage = `Couldn't load homework. Pull down to try again.`;
  const emptyMessage = failed
    ? failedMessage
    : !hasStudents
    ? 'No students linked to your account yet.'
    : selectedChildId
      ? 'No homework for this child yet.'
      : 'No homework assigned yet.';

  return (
    <View style={styles.container}>
      {children.length > 1 && (
        <View style={styles.filterContainer}>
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
        renderItem={renderHomework}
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
    backgroundColor: colors.surface,
  },
  filterContainer: {
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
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
    padding: spacing.lg,
  },
  emptyListContent: {
    flexGrow: 1,
    padding: spacing.lg,
  },
  card: {
    marginBottom: spacing.md,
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
