import React, { useCallback, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
} from 'react-native';
import { Text } from 'react-native-paper';
import { router, useFocusEffect, useLocalSearchParams, useSegments, Stack, type Href } from 'expo-router';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { useOrganizations } from '../../../../src/contexts/OrganizationContext';
import { DeleteClassSection } from '../../../../src/components/classes/DeleteClassSection';
import {
  getClass,
  getClassTeachers,
  updateClass,
  type ClassTeacher,
} from '../../../../src/services/class.service';
import {
  Button,
  CardAddRow,
  CardNote,
  CardRow,
  Input,
  LoadingSpinner,
  AppSnackbar,
  FormSection,
  SheetFooter,
  StatusLabel,
  headerButtons,
  useFinish,
  useUnsavedChanges,
} from '../../../../src/components/common';
import { Class } from '../../../../src/types';
import { colors, spacing } from '../../../../src/constants/theme';

const schema = yup.object({
  name: yup.string().trim().required('Class name is required'),
  description: yup.string(),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Edit Class, an edit screen (see "Edit screens" in app/(teacher)/CLAUDE.md):
 * the class's name and description save with the pinned Save, enabled once
 * they've changed, and then it goes back. Teachers are added and removed in a
 * sheet (teacher.tsx), which saves by itself. Delete is at the end.
 */
export default function EditClassScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const { user } = useAuth();
  const { organizations } = useOrganizations();
  const [classData, setClassData] = useState<Class | null>(null);
  // Names of the owner and co-teachers who have signed up.
  const [teachers, setTeachers] = useState<ClassTeacher[]>([]);
  const [names, setNames] = useState<'loading' | 'loaded' | 'failed'>('loading');
  // Also opened from the Organization tab (organization/class/[classId]/edit).
  const inOrganization = (useSegments() as string[]).includes('organization');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After a save, go back (see useFinish).
  const { done, finish } = useFinish(() => router.back());

  const { control, handleSubmit, reset, watch } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      name: '',
      description: '',
    },
  });

  const watchedName = watch('name');
  const watchedDescription = watch('description');

  const hasClassChanges =
    classData != null &&
    (watchedName !== classData.name ||
      (watchedDescription || '') !== (classData.description || ''));
  // Save stays disabled while the name is empty.
  const ready = !!watchedName?.trim();

  // On return from Class Owner and the teacher sheet too: its teachers have
  // changed. What was being typed stays; only the first load fills the form.
  const filled = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!classId) return;
      const fetchClass = async () => {
        try {
          const data = await getClass(classId);
          setClassData(data);
          if (!data) return;
          // Without names the rows show emails, so this isn't worth an error.
          setNames('loading');
          getClassTeachers(classId)
            .then((found) => {
              setTeachers(found);
              setNames('loaded');
            })
            .catch((err) => {
              console.error("Error loading the teachers' names:", err);
              setNames('failed');
            });
          if (filled.current) return;
          filled.current = true;
          reset({
            name: data.name,
            description: data.description || '',
          });
        } catch (err) {
          console.error('Error fetching class:', err);
          setError('Failed to load class data');
        } finally {
          setLoading(false);
        }
      };
      fetchClass();
    }, [classId, reset])
  );

  // A school's class is the school's: only its admins choose its owner or
  // delete it, and they manage its teachers as its owner does.
  const isOwner = classData?.teacherId === user?.uid;
  const isSchoolAdmin = !!classData?.orgId && organizations.some((o) => o.id === classData.orgId);
  const canManageTeachers = isOwner || isSchoolAdmin;
  const canDelete = classData?.orgId ? isSchoolAdmin : isOwner;

  const nameOf = (person?: ClassTeacher) => (person ? `${person.firstName} ${person.lastName}`.trim() : '');
  const owner = teachers.find((t) => t.uid === classData?.teacherId);
  // Only for someone new to the list: the rest keep their names on a reload.
  const ownerLoading = !owner && names === 'loading';
  const classPath = `/(teacher)/${inOrganization ? 'organization/class' : 'classes'}/${classId}`;

  const onSubmit = async (data: FormData) => {
    if (!classId || !user || !classData) return;

    setSaving(true);
    setError(null);

    try {
      await updateClass(classId, {
        name: data.name,
        description: data.description,
      });
      finish();
    } catch (err: any) {
      console.error('Error updating class:', err);
      setError('Failed to update class. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  // Leaving with unsaved class details asks first: Keep editing, Discard, or Save.
  const unsaved = useUnsavedChanges(
    !done && !deleted && hasClassChanges,
    saving || !ready ? undefined : handleSubmit(onSubmit)
  );

  if (loading) {
    return <LoadingSpinner message="Loading..." />;
  }

  if (!classData) {
    return (
      <View style={styles.errorContainer}>
        <Text>Class not found</Text>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Edit Class',
          ...headerButtons({ left: unsaved.headerLeft }),
        }}
      />
      <SafeAreaView style={styles.container} edges={[]}>
        <KeyboardAvoidingView
          style={styles.keyboardView}
          behavior="padding"
          // Counts the header above it; without this the keyboard covers the button.
          automaticOffset
        >
          <ScrollView
            contentInsetAdjustmentBehavior="automatic"
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <FormSection title="Class Details">
              <Input
                control={control}
                name="name"
                label="Class Name *"
                placeholder="e.g., Math 101, Grade 5"
                autoCapitalize="words"
              />
              <Input control={control} name="description" label="Description (Optional)" multiline numberOfLines={3} />
            </FormSection>

            {isSchoolAdmin && (
              <FormSection title="Class Owner">
                <CardRow
                  title={
                    ownerLoading
                      ? null
                      : nameOf(owner) || owner?.email || (names === 'failed' ? "Couldn't load the owner" : 'No one')
                  }
                  detail={ownerLoading ? null : nameOf(owner) ? owner?.email : undefined}
                  onPress={() => router.push(`${classPath}/choose-owner` as Href)}
                />
              </FormSection>
            )}

            <FormSection title="Teacher Access">
              <CardNote>These teachers can manage students, homework and attendance in this class.</CardNote>
              {(classData.admins ?? []).map((admin) => {
                const person = teachers.find((t) => t.uid === admin.userId);
                const name = nameOf(person);
                // Someone invited has no name to wait for.
                const nameLoading = !person && names === 'loading' && admin.inviteStatus === 'accepted';
                return (
                  <CardRow
                    key={admin.email}
                    title={nameLoading ? null : name || admin.email}
                    detail={name || nameLoading ? admin.email : undefined}
                    right={<StatusLabel status={admin.inviteStatus} />}
                    onPress={
                      canManageTeachers
                        ? () =>
                            router.push({
                              pathname: `${classPath}/teacher`,
                              params: { email: admin.email, name, status: admin.inviteStatus },
                            } as Href)
                        : undefined
                    }
                  />
                );
              })}
              {canManageTeachers ? (
                <CardAddRow label="Add Teacher" onPress={() => router.push(`${classPath}/teacher` as Href)} />
              ) : (
                !classData.admins?.length && <CardNote>No other teachers added yet</CardNote>
              )}
            </FormSection>

            {canDelete && classId && (
              <DeleteClassSection
                classId={classId}
                className={classData?.name ?? 'this class'}
                onDeleted={() => setDeleted(true)}
                onClose={() =>
                  inOrganization ? router.dismissTo('/(teacher)/organization/classes') : router.replace('/(teacher)/classes')
                }
                onError={setError}
              />
            )}
            {isOwner && !canDelete && (
              <CardNote>This class belongs to your school. Only your school&apos;s admin can delete it.</CardNote>
            )}
          </ScrollView>

          {!done && (
            <SheetFooter>
              <Button onPress={handleSubmit(onSubmit)} loading={saving} disabled={!hasClassChanges || saving || !ready}>
                Save
              </Button>
            </SheetFooter>
          )}
        </KeyboardAvoidingView>

        <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
      </SafeAreaView>
    </>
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
    gap: spacing.lg,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
