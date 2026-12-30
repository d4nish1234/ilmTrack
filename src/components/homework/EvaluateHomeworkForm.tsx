import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { IconButton, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useAuth } from '../../contexts/AuthContext';
import { getRecentPendingHomeworkAsTeacher, updateHomework } from '../../services/homework.service';
import { getStudent } from '../../services/student.service';
import { logEvent } from '../../services/event.service';
import { AppSnackbar, Tappable, useFinish } from '../common';
import { HomeworkCard, starLabel } from './HomeworkCard';
import type { Homework, HomeworkEvaluation, HomeworkStatus, Student } from '../../types';
import { colors, fontSize, fontWeight, radius, spacing, typography } from '../../constants/theme';

interface EvaluateHomeworkFormProps {
  classId: string | undefined;
  studentId: string | undefined;
}

/**
 * Evaluate a student's pending homework: a star rating and optional comment
 * per item, saved together with Complete, Late or Incomplete. Nothing else to
 * save, so no footer: the header's X closes it, and it closes by itself once
 * no homework is left to evaluate. Rendered by the
 * classes/evaluate-homework route, opened from the Evaluate button on a
 * Classes screen row.
 */
export function EvaluateHomeworkForm({ classId, studentId }: EvaluateHomeworkFormProps) {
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
  const started = useRef(false);
  // Long enough to read "Homework marked as completed".
  const { finish } = useFinish(() => router.back(), 1200);

  useEffect(() => {
    if (!classId || !studentId || !uid) return;
    getStudent(studentId).then(setStudent).catch(() => setStudent(null));
    getRecentPendingHomeworkAsTeacher(studentId, classId, 3)
      .then(setPendingHomework)
      .catch((error) => {
        console.error('Error fetching pending homework:', error);
        setErrorMessage("Couldn't load homework. Please try again.");
      })
      .finally(() => setLoading(false));
  }, [classId, studentId, uid]);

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
      logEvent('form_saved', { form: 'evaluate', classId });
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
    } catch (error) {
      console.error('Error updating homework:', error);
      setErrorMessage("Couldn't update the homework. Please try again.");
      return;
    } finally {
      setUpdatingHomeworkId(null);
    }

    // It is saved. Only three load at a time, so see if more are waiting, and
    // close once there are none.
    if (!classId || !studentId) return;
    try {
      const more = (await getRecentPendingHomeworkAsTeacher(studentId, classId, 3)).filter((h) => h.id !== homeworkId);
      setPendingHomework(more);
      if (more.length === 0) finish();
    } catch (error) {
      // What was already on screen stays; the X still closes it.
      console.error('Error loading more homework:', error);
    }
  };

  const handleStarPress = (homeworkId: string, rating: HomeworkEvaluation) => {
    // Started at the first star; saved at each homework marked (utils/events.ts).
    if (!started.current) {
      started.current = true;
      logEvent('form_started', { form: 'evaluate', classId });
    }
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
            {...starLabel(star as HomeworkEvaluation, currentRating)}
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
              <HomeworkCard
                key={hw.id}
                homework={hw}
                showStatus={false}
                showDetails={false}
              >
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
              </HomeworkCard>
            ))}
          </View>
        )}
      </KeyboardAwareScrollView>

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
    // A list of homework, so cards on grey.
    backgroundColor: colors.surface,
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
