import React, { useState, useEffect } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Switch, Text } from 'react-native-paper';
import { useAuth } from '../../contexts/AuthContext';
import { createHomework, getHomeworkAssignedToday } from '../../services/homework.service';
import { getStudent, getQuranMode, setQuranMode as saveQuranMode } from '../../services/student.service';
import {
  AppSnackbar,
  Button,
  Input,
  SectionCard,
  SheetFooter,
  Tappable,
  useFinish,
  useUnsavedChanges,
} from '../common';
import { SurahAyahInput, SurahAyahSelection } from './SurahAyahInput';
import { surahAyahRangeProblem } from '../../data/quranSurahs';
import { Student } from '../../types';
import { colors, spacing, typography } from '../../constants/theme';
import { logEvent } from '../../services/event.service';

const schema = yup.object({
  title: yup.string().trim().required('Title is required'),
  description: yup.string(),
  notes: yup.string(),
});

type FormData = yup.InferType<typeof schema>;

interface AddHomeworkFormProps {
  classId: string | undefined;
  studentId: string | undefined;
  /** Called after the homework is saved: close the sheet. */
  onDone: () => void;
}

/**
 * The Add Homework form: title (or Quran Mode surah/ayah), description, notes.
 * Rendered by the classes/add-homework route, which every "add homework"
 * action opens.
 *
 * Quran Mode (pick a surah and ayah range instead of typing a title) is a
 * switch at the top, remembered per student in each class.
 */
export function AddHomeworkForm({ classId, studentId, onDone }: AddHomeworkFormProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [student, setStudent] = useState<Student | null>(null);
  // After a save, close the sheet (see useFinish).
  const { done, finish } = useFinish(onDone);

  // Quran Mode state
  const [quranMode, setQuranMode] = useState(false);
  const [surahAyah, setSurahAyah] = useState<SurahAyahSelection>({
    fromSurah: null,
    fromAyah: null,
    toSurah: null,
    toAyah: null,
  });
  // Quran Mode has no Title field to show "Title is required" under, so the
  // range is checked itself and its error shown under the pickers.
  const [rangeError, setRangeError] = useState<string | null>(null);

  useEffect(() => {
    if (!studentId || !classId) return;
    getStudent(studentId)
      .then(async (s) => {
        setStudent(s);
        if (await getQuranMode(studentId, classId, s)) setQuranMode(true);
      })
      .catch((err) => console.error('Failed to load student:', err));
  }, [studentId, classId]);

  const {
    control,
    handleSubmit,
    setValue,
    formState: { isDirty },
  } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      title: '',
      description: '',
      notes: '',
    },
  });

  const toggleQuranMode = async () => {
    const newMode = !quranMode;
    setQuranMode(newMode);

    // Remembered for this student in this class.
    if (studentId && classId) {
      try {
        await saveQuranMode(studentId, classId, newMode);
      } catch (err) {
        console.error('Failed to update Quran mode:', err);
      }
    }

    // If disabling, the composed title stays in the title field as free text
    // If enabling, reset surah/ayah selection
    setRangeError(null);
    if (newMode) {
      setSurahAyah({
        fromSurah: null,
        fromAyah: null,
        toSurah: null,
        toAyah: null,
      });
    }
  };

  const handleSurahTitleChange = (title: string) => {
    setValue('title', title);
  };

  const save = async (data: FormData) => {
    if (!classId || !studentId || !user) return;

    setLoading(true);
    setError(null);

    try {
      await createHomework(
        studentId,
        classId,
        user.uid,
        {
          title: data.title,
          description: data.description,
          notes: data.notes,
        },
        student?.parentUserIds || []
      );
      logEvent('form_saved', { form: 'add_homework', classId });
      finish();
    } catch (err: any) {
      console.error('Error creating homework:', err);
      setError('Failed to add homework. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // A second assignment on the same day is usually a double tap or a mix-up,
  // so ask first. Carried over from the Classes screen's old inline form.
  const onSubmit = async (data: FormData) => {
    if (!classId || !studentId || !user) return;

    setLoading(true);
    let assignedToday = 0;
    try {
      assignedToday = (await getHomeworkAssignedToday(studentId, classId, user.uid, new Date())).length;
    } catch (err) {
      // Not worth blocking the save over; skip the question.
      console.error("Error checking today's homework:", err);
    } finally {
      setLoading(false);
    }

    if (assignedToday === 0) return save(data);

    Alert.alert(
      'Homework Already Assigned',
      'This student already has homework assigned for today. Do you want to add another?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Add Anyway', onPress: () => save(data) },
      ]
    );
  };

  const submit = () => {
    if (quranMode) {
      // Checked even when a title is set: one typed before switching Quran
      // Mode on would otherwise be saved in place of the range.
      const problem = surahAyahRangeProblem(surahAyah);
      if (problem) {
        setRangeError(problem);
        return;
      }
    }
    handleSubmit(onSubmit)();
  };

  // Closing with something typed (or a surah picked) asks first: the X and a
  // drag down both go through this.
  const changed = isDirty || (quranMode && surahAyah.fromSurah != null);
  // Add stays disabled until what's required is filled in: a title, or in
  // Quran Mode the whole range.
  const titleTyped = !!useWatch({ control, name: 'title' })?.trim();
  const ready = quranMode ? surahAyahRangeProblem(surahAyah) === null : titleTyped;
  useUnsavedChanges(!done && changed, loading ? undefined : submit, { form: 'add_homework', classId });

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
        <SectionCard>
          <Tappable
            style={styles.quranRow}
            onPress={toggleQuranMode}
            accessibilityRole="switch"
            accessibilityState={{ checked: quranMode }}
          >
            <View style={styles.quranText}>
              <Text variant={typography.bodyLarge}>Quran Mode</Text>
              <Text variant={typography.caption} style={styles.quranHint}>
                Pick surahs and ayahs instead of typing a title
              </Text>
            </View>
            <Switch value={quranMode} onValueChange={toggleQuranMode} />
          </Tappable>
        </SectionCard>

        <SectionCard title="Homework">
          {quranMode ? (
            <SurahAyahInput
              value={surahAyah}
              onChange={(range) => {
                setSurahAyah(range);
                setRangeError(null);
              }}
              onTitleChange={handleSurahTitleChange}
              error={rangeError}
            />
          ) : (
            <Input control={control} name="title" label="Title *" placeholder="e.g., Chapter 5 Exercises" />
          )}

          <Input
            control={control}
            name="description"
            label="Description (Optional)"
            multiline
            numberOfLines={4}
          />

          <Input
            control={control}
            name="notes"
            label="Notes (Optional)"
            placeholder="Any additional notes for the student"
            multiline
            numberOfLines={2}
          />
        </SectionCard>
      </KeyboardAwareScrollView>

      <KeyboardStickyView>
        <SheetFooter>
          <Button onPress={submit} loading={loading} disabled={loading || !ready}>
            Add Homework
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
    backgroundColor: colors.surface,
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  quranRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  quranText: {
    flex: 1,
    marginRight: spacing.md,
  },
  quranHint: {
    color: colors.textSecondary,
  },
});
