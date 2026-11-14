import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Alert, StyleSheet, View, KeyboardAvoidingView, Platform, ScrollView, Modal as RNModal, TouchableWithoutFeedback, Dimensions, type ViewInstance } from 'react-native';
import { Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton, Text } from 'react-native-paper';
import { useAuth } from '../../contexts/AuthContext';
import { createHomework, getHomeworkAssignedToday } from '../../services/homework.service';
import { getStudent, getInvitedTeacherIds, updateStudentSurahAyahMode } from '../../services/student.service';
import { AppSnackbar, Button, Input, Tappable } from '../common';
import { SurahAyahInput, SurahAyahSelection } from './SurahAyahInput';
import { surahAyahRangeProblem } from '../../data/quranSurahs';
import { Student } from '../../types';
import { colors, fontSize, radius, spacing, typography, headerButtonColor } from '../../constants/theme';

const schema = yup.object({
  title: yup.string().required('Title is required'),
  description: yup.string(),
  notes: yup.string(),
});

type FormData = yup.InferType<typeof schema>;

const MENU_DEBOUNCE_MS = 300;

interface AddHomeworkFormProps {
  classId: string | undefined;
  studentId: string | undefined;
  /** Called after the homework is saved, and on Cancel. */
  onDone: () => void;
}

/**
 * The Add Homework form: title (or Quran Mode surah/ayah), description, notes.
 * Rendered by the classes/add-homework route, which every "add homework"
 * action opens.
 *
 * Must be rendered inside a Stack screen: it puts the Quran Mode menu in the
 * header.
 */
export function AddHomeworkForm({ classId, studentId, onDone }: AddHomeworkFormProps) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [student, setStudent] = useState<Student | null>(null);

  // Menu state
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, right: 0 });
  const menuAnchorRef = useRef<ViewInstance>(null);
  const lastMenuActionRef = useRef(0);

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
    if (studentId) {
      getStudent(studentId).then((s) => {
        setStudent(s);
        if (s?.surahAyahMode) {
          setQuranMode(true);
        }
      });
    }
  }, [studentId]);

  const { control, handleSubmit, setValue } = useForm<FormData>({
    resolver: yupResolver(schema),
    defaultValues: {
      title: '',
      description: '',
      notes: '',
    },
  });

  const openMenu = useCallback(() => {
    const now = Date.now();
    if (now - lastMenuActionRef.current < MENU_DEBOUNCE_MS) return;
    lastMenuActionRef.current = now;
    menuAnchorRef.current?.measureInWindow((x, y, width, height) => {
      setMenuPosition({ top: y + height, right: Dimensions.get('window').width - x - width });
      setMenuVisible(true);
    });
  }, []);

  const closeMenu = useCallback(() => {
    lastMenuActionRef.current = Date.now();
    setMenuVisible(false);
  }, []);

  const toggleQuranMode = async () => {
    closeMenu();
    const newMode = !quranMode;
    setQuranMode(newMode);

    // Persist setting to student doc
    if (studentId) {
      try {
        await updateStudentSurahAyahMode(studentId, newMode);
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
      const freshTeacherIds = await getInvitedTeacherIds(classId);
      await createHomework(studentId, classId, user.uid, {
        title: data.title,
        description: data.description,
        notes: data.notes,
      }, student?.parentUserIds || [], freshTeacherIds);
      onDone();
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
    if (!studentId || !user) return;

    setLoading(true);
    let assignedToday = 0;
    try {
      assignedToday = (await getHomeworkAssignedToday(studentId, user.uid, new Date())).length;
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

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View ref={menuAnchorRef}>
              <IconButton
                icon="dots-vertical"
                iconColor={headerButtonColor}
                size={24}
                onPress={openMenu}
                style={styles.headerButton}
              />
            </View>
          ),
        }}
      />

      <RNModal
        visible={menuVisible}
        transparent
        animationType="fade"
        onRequestClose={closeMenu}
      >
        <TouchableWithoutFeedback onPress={closeMenu}>
          <View style={styles.menuBackdrop}>
            <TouchableWithoutFeedback>
              <View style={[styles.menuContent, { position: 'absolute', top: menuPosition.top, right: menuPosition.right }]}>
                <Tappable style={styles.menuItem} onPress={toggleQuranMode}>
                  {quranMode && (
                    <IconButton icon="check" size={20} style={styles.menuIcon} />
                  )}
                  <Text variant={typography.bodyLarge} style={[styles.menuText, !quranMode && styles.menuTextNoIcon]}>
                    Quran Mode
                  </Text>
                </Tappable>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </RNModal>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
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
            <Input
              control={control}
              name="title"
              label="Title"
              placeholder="e.g., Chapter 5 Exercises"
            />
          )}

          <Input
            control={control}
            name="description"
            label="Description (Optional)"
            placeholder="Detailed description of the homework"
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

          <View style={styles.actions}>
            <Button onPress={submit} loading={loading}>
              Add Homework
            </Button>

            <Button mode="outlined" onPress={onDone}>
              Cancel
            </Button>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.lg,
  },
  actions: {
    marginTop: spacing.lg,
  },
  headerButton: {
    margin: 0,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: colors.scrim,
  },
  menuContent: {
    backgroundColor: colors.card,
    borderRadius: radius.md,
    paddingVertical: spacing.xs,
    minWidth: 180,
    elevation: 8,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  menuItem: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  menuIcon: {
    margin: 0,
    marginRight: spacing.xs,
  },
  menuText: {
    fontSize: fontSize.lg,
  },
  menuTextNoIcon: {
    paddingLeft: spacing.sm,
  },
});
