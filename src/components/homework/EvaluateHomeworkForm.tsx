import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Card, IconButton, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { format } from 'date-fns';
import { useAuth } from '../../contexts/AuthContext';
import { getRecentPendingHomeworkAsTeacher, updateHomework } from '../../services/homework.service';
import { getStudent } from '../../services/student.service';
import { AppSnackbar, Button, Tappable, SheetFooter } from '../common';
import type { Homework, HomeworkEvaluation, HomeworkStatus, Student } from '../../types';
import { colors, fontSize, fontWeight, radius, spacing, typography } from '../../constants/theme';

interface EvaluateHomeworkFormProps {
  studentId: string | undefined;
  /** Called on Close. */
  onDone: () => void;
}

/**
 * Evaluate a student's pending homework: a star rating and optional comment
 * per item, saved together with Complete, Late or Incomplete. Rendered by the
 * classes/evaluate-homework route, opened from the Classes screen's swipe
 * "Evaluate" action.
 */
export function EvaluateHomeworkForm({ studentId, onDone }: EvaluateHomeworkFormProps) {
  const { user } = useAuth();
  const [student, setStudent] = useState<Student | null>(null);
  const [pendingHomework, setPendingHomework] = useState<Homework[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingHomeworkId, setUpdatingHomeworkId] = useState<string | null>(null);
  const [selectedEvaluations, setSelectedEvaluations] = useState<
    Record<string, HomeworkEvaluation | null>
  >({});
  const [homeworkComments, setHomeworkComments] = useState<Record<string, string>>({});
  const [snackbarMessage, setSnackbarMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const uid = user?.uid;

  useEffect(() => {
    if (!studentId || !uid) return;
    getStudent(studentId).then(setStudent).catch(() => setStudent(null));
    getRecentPendingHomeworkAsTeacher(studentId, uid, 3)
      .then(setPendingHomework)
      .catch((error) => {
        console.error('Error fetching pending homework:', error);
        setErrorMessage("Couldn't load homework. Please try again.");
      })
      .finally(() => setLoading(false));
  }, [studentId, uid]);

  const handleQuickStatusUpdate = async (homeworkId: string, status: HomeworkStatus) => {
    const evaluation = selectedEvaluations[homeworkId];
    if (!evaluation) {
      setErrorMessage('Choose a star rating before marking the homework.');
      return;
    }

    setUpdatingHomeworkId(homeworkId);
    try {
      const comment = homeworkComments[homeworkId]?.trim();
      const updateData: { status: HomeworkStatus; evaluation: HomeworkEvaluation; notes?: string } = {
        status,
        evaluation,
      };
      if (comment) {
        updateData.notes = comment;
      }
      await updateHomework(homeworkId, updateData);
      setSnackbarMessage(`Homework marked as ${status}`);
      setPendingHomework((prev) => prev.filter((h) => h.id !== homeworkId));
      setSelectedEvaluations((prev) => {
        const updated = { ...prev };
        delete updated[homeworkId];
        return updated;
      });
      setHomeworkComments((prev) => {
        const updated = { ...prev };
        delete updated[homeworkId];
        return updated;
      });
      if (studentId && uid && pendingHomework.length > 1) {
        const moreHomework = await getRecentPendingHomeworkAsTeacher(studentId, uid, 3);
        setPendingHomework(moreHomework.filter((h) => h.id !== homeworkId));
      }
    } catch (error) {
      console.error('Error updating homework:', error);
      setErrorMessage("Couldn't update the homework. Please try again.");
    } finally {
      setUpdatingHomeworkId(null);
    }
  };

  const handleStarPress = (homeworkId: string, rating: HomeworkEvaluation) => {
    setSelectedEvaluations((prev) => ({
      ...prev,
      [homeworkId]: prev[homeworkId] === rating ? null : rating,
    }));
  };

  const renderStars = (homeworkId: string) => {
    const currentRating = selectedEvaluations[homeworkId] || 0;
    return (
      <View style={styles.starsContainer}>
        {[1, 2, 3, 4, 5].map((star) => (
          <Tappable
            key={star}
            onPress={() => handleStarPress(homeworkId, star as HomeworkEvaluation)}
            style={styles.starButton}
          >
            <IconButton
              icon={star <= currentRating ? 'star' : 'star-outline'}
              iconColor={star <= currentRating ? colors.star : colors.disabled}
              size={28}
              style={styles.noMargin}
            />
          </Tappable>
        ))}
      </View>
    );
  };

  const statusButton = (
    hw: Homework,
    status: HomeworkStatus,
    label: string,
    icon: string,
    colorStyle: object
  ) => (
    <Tappable
      style={[styles.statusButton, colorStyle, updatingHomeworkId === hw.id && styles.statusButtonDisabled]}
      onPress={() => handleQuickStatusUpdate(hw.id, status)}
      disabled={updatingHomeworkId === hw.id}
    >
      <IconButton icon={icon} iconColor={colors.onPrimary} size={24} style={styles.noMargin} />
      <Text style={styles.statusButtonText}>{label}</Text>
    </Tappable>
  );

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <KeyboardAwareScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        bottomOffset={16}
      >
        {student && (
          <Text variant={typography.h4} style={styles.studentName}>
            {student.firstName} {student.lastName}
          </Text>
        )}

        {loading ? (
          <View style={styles.placeholder}>
            <Text variant={typography.body} style={styles.muted}>Loading...</Text>
          </View>
        ) : pendingHomework.length === 0 ? (
          <View style={styles.placeholder}>
            <Text variant={typography.body} style={styles.muted}>
              No pending homework to evaluate
            </Text>
          </View>
        ) : (
          <View style={styles.homeworkList}>
            {pendingHomework.map((hw) => (
              <Card key={hw.id} style={styles.homeworkCard}>
                <Card.Content style={styles.homeworkCardContent}>
                  <View style={styles.homeworkHeader}>
                    <Text variant={typography.h4} style={styles.homeworkTitleText}>
                      {hw.title}
                    </Text>
                    <Text variant={typography.caption} style={styles.homeworkDate}>
                      {hw.createdAt ? format(hw.createdAt.toDate(), 'MMM d') : 'Today'}
                    </Text>
                  </View>

                  {renderStars(hw.id)}

                  <TextInput
                    placeholder="Comment (optional)"
                    value={homeworkComments[hw.id] || ''}
                    onChangeText={(text) =>
                      setHomeworkComments((prev) => ({ ...prev, [hw.id]: text }))
                    }
                    mode="outlined"
                    dense
                    style={styles.commentInput}
                  />

                  <View style={styles.statusButtons}>
                    {statusButton(hw, 'completed', 'Complete', 'check', styles.statusComplete)}
                    {statusButton(hw, 'late', 'Late', 'clock-outline', styles.statusLate)}
                    {statusButton(hw, 'incomplete', 'Incomplete', 'close', styles.statusIncomplete)}
                  </View>
                </Card.Content>
              </Card>
            ))}
          </View>
        )}
      </KeyboardAwareScrollView>

      <SheetFooter>
        <Button mode="outlined" onPress={onDone}>
          Close
        </Button>
      </SheetFooter>

      <AppSnackbar
        type="success"
        message={snackbarMessage}
        onDismiss={() => setSnackbarMessage(null)}
        wrapInPortal={false}
      />
      <AppSnackbar message={errorMessage} onDismiss={() => setErrorMessage(null)} wrapInPortal={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
  },
  studentName: {
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  placeholder: {
    padding: spacing.xl,
    alignItems: 'center',
  },
  muted: {
    color: colors.textSecondary,
    textAlign: 'center',
  },
  homeworkList: {
    gap: spacing.md,
  },
  homeworkCard: {
    backgroundColor: colors.surface,
  },
  homeworkCardContent: {
    flexDirection: 'column',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  homeworkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  homeworkTitleText: {
    fontWeight: fontWeight.semibold,
    flex: 1,
  },
  homeworkDate: {
    color: colors.textSecondary,
    marginLeft: spacing.sm,
  },
  starsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  starButton: {
    padding: 0,
  },
  noMargin: {
    margin: 0,
  },
  commentInput: {
    backgroundColor: colors.card,
    fontSize: fontSize.md,
  },
  statusButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  statusButton: {
    flex: 1,
    height: 56,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  statusComplete: {
    backgroundColor: colors.success,
  },
  statusLate: {
    backgroundColor: colors.warning,
  },
  statusIncomplete: {
    backgroundColor: colors.danger,
  },
  statusButtonDisabled: {
    opacity: 0.5,
  },
  statusButtonText: {
    color: colors.onPrimary,
    fontWeight: fontWeight.semibold,
    fontSize: fontSize.sm,
    marginTop: -4,
  },
});
