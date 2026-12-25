import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Alert } from 'react-native';
import { Text } from 'react-native-paper';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../contexts/AuthContext';
import {
  createAttendance,
  getStudentAttendanceForDate,
  updateAttendance,
} from '../../services/attendance.service';
import { getStudent, getInvitedTeacherIds } from '../../services/student.service';
import { Button, Input, AppSnackbar, SegmentedToggle, SheetFooter, useFinish, useUnsavedChanges } from '../common';
import { useDatePicker } from '../timekeeping/DateField';
import { AttendanceStatus, Student } from '../../types';
import { format, addDays, isSameDay, parseISO } from 'date-fns';
import { colors, spacing, typography } from '../../constants/theme';
import { statusText } from '../../utils/statusText';
import { logEvent } from '../../services/event.service';

const schema = yup.object({
  notes: yup.string(),
});

type FormData = yup.InferType<typeof schema>;

interface AddAttendanceFormProps {
  classId: string | undefined;
  studentId: string | undefined;
  /** Called after attendance is saved: close the sheet. */
  onDone: () => void;
}

/**
 * The Add Attendance form: date, status, notes. Rendered by the
 * classes/add-attendance route, which every "add attendance" action opens.
 */
export function AddAttendanceForm({ classId, studentId, onDone }: AddAttendanceFormProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<AttendanceStatus>('present');
  const [date, setDate] = useState(new Date());
  const [student, setStudent] = useState<Student | null>(null);
  // After a save, close the sheet (see useFinish).
  const { done, finish } = useFinish(onDone);

  useEffect(() => {
    if (studentId) {
      getStudent(studentId).then(setStudent);
    }
  }, [studentId]);

  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<FormData>({
    resolver: yupResolver(schema),
    defaultValues: {
      notes: '',
    },
  });

  const onSubmit = async (data: FormData) => {
    if (!classId || !studentId || !user) return;

    setLoading(true);
    setError(null);

    try {
      // Check if attendance already exists for this date
      const existing = await getStudentAttendanceForDate(studentId, classId, user.uid, date);

      if (existing) {
        // Update existing attendance
        Alert.alert(
          'Attendance Already Exists',
          `Attendance for ${format(date, 'MMMM d, yyyy')} already exists as "${statusText(existing.status)}". Do you want to update it?`,
          [
            {
              text: 'Cancel',
              style: 'cancel',
              onPress: () => setLoading(false),
            },
            {
              text: 'Update',
              onPress: async () => {
                try {
                  await updateAttendance(existing.id, {
                    status,
                    notes: data.notes || undefined,
                  });
                  logEvent('form_saved', { form: 'add_attendance', classId });
                  finish();
                } catch (err) {
                  console.error('Error updating attendance:', err);
                  setError('Failed to update attendance. Please try again.');
                  setLoading(false);
                }
              },
            },
          ]
        );
        return;
      }

      const freshTeacherIds = await getInvitedTeacherIds(classId);
      await createAttendance(studentId, classId, user.uid, {
        date,
        status,
        notes: data.notes,
      }, student?.parentUserIds || [], freshTeacherIds);
      logEvent('form_saved', { form: 'add_attendance', classId });
      finish();
    } catch (err) {
      console.error('Error creating attendance:', err);
      setError('Failed to add attendance. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Closing with notes typed asks first (the X and a drag down both).
  useUnsavedChanges(!done && isDirty, loading ? undefined : handleSubmit(onSubmit), {
    form: 'add_attendance',
    classId,
    opensComplete: true,
  });

  // Today, Yesterday, or another date picked from the calendar (never a
  // future one), shown in that segment once picked.
  const today = new Date();
  const dateChoice = isSameDay(date, today)
    ? 'today'
    : isSameDay(date, addDays(today, -1))
      ? 'yesterday'
      : 'other';
  const otherDate = useDatePicker({
    value: format(date, 'yyyy-MM-dd'),
    onChange: (value) => setDate(parseISO(value)),
    maximumDate: format(today, 'yyyy-MM-dd'),
  });

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <KeyboardAwareScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        // Keeps the field being typed in above the button, which rides on the keyboard.
        bottomOffset={96}
      >
        <View style={styles.section}>
          <Text variant={typography.h4} style={styles.label}>
            Date
          </Text>
          <SegmentedToggle
            value={dateChoice}
            onValueChange={(value) => {
              if (value === 'today') setDate(new Date());
              if (value === 'yesterday') setDate(addDays(new Date(), -1));
            }}
            buttons={[
              { value: 'today', label: 'Today' },
              { value: 'yesterday', label: 'Yesterday' },
              {
                value: 'other',
                label: dateChoice === 'other' ? format(date, 'EEE, MMM d') : 'Other date',
                // Every tap opens the calendar, even when a date is already picked.
                onPress: otherDate.show,
                accessibilityLabel:
                  dateChoice === 'other' ? `${format(date, 'EEEE, MMMM d')}. Change date` : 'Other date',
              },
            ]}
          />
          {otherDate.picker}
        </View>

        <View style={styles.section}>
          <Text variant={typography.h4} style={styles.label}>
            Attendance Status
          </Text>
          <SegmentedToggle
            value={status}
            onValueChange={(value) => setStatus(value as AttendanceStatus)}
            buttons={[
              { value: 'present', label: 'Present' },
              { value: 'absent', label: 'Absent' },
              { value: 'late', label: 'Late' },
              { value: 'excused', label: 'Excused' },
            ]}
            style={styles.segmentedButtons}
          />
        </View>

        <Input
          control={control}
          name="notes"
          label="Notes (Optional)"
          multiline
          numberOfLines={3}
        />
      </KeyboardAwareScrollView>

      <KeyboardStickyView>
        <SheetFooter>
          <Button onPress={handleSubmit(onSubmit)} loading={loading}>
            Add Attendance
          </Button>
        </SheetFooter>
      </KeyboardStickyView>

      <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    padding: spacing.lg,
  },
  section: {
    marginBottom: spacing.lg,
  },
  label: {
    marginBottom: spacing.sm,
  },
  segmentedButtons: {
    marginBottom: spacing.sm,
  },
});
