import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  Alert,
} from 'react-native';
import { Text, IconButton, Chip } from 'react-native-paper';
import { router, useLocalSearchParams, Stack } from 'expo-router';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { emailKey, emailMatches, INVALID_EMAIL } from '../../../../../../src/utils/email';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../../../../src/contexts/AuthContext';
import { getStudent, updateStudent, backfillParentUserIds, getParentUserIds } from '../../../../../../src/services/student.service';
import {
  Button,
  Input,
  LoadingSpinner,
  AppSnackbar,
  SheetFooter,
  headerButtons,
  useFinish,
  useUnsavedChanges,
} from '../../../../../../src/components/common';
import { firestore } from '../../../../../../src/config/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { Student, Parent } from '../../../../../../src/types';
import { unlinkParentsFromStudent } from '../../../../../../src/utils/parentLinkCleanup';
import { colors, fontSize, fontWeight, radius, spacing, typography } from '../../../../../../src/constants/theme';

const parentSchema = yup.object({
  firstName: yup.string().trim().required('First name is required'),
  lastName: yup.string().trim().required('Last name is required'),
  email: yup
    .string()
    .email(INVALID_EMAIL)
    .matches(...emailMatches)
    .required('Email is required'),
  inviteStatus: yup.string().default('pending'),
});

const schema = yup.object({
  parents: yup
    .array()
    .of(parentSchema)
    .min(1, 'At least one parent is required')
    .max(2, 'Maximum 2 parents allowed')
    // Two parents can't share an email: the second one says so.
    .test('different-emails', function (parents) {
      const [first, second] = parents ?? [];
      if (!first || !second || !emailKey(second.email) || emailKey(first.email) !== emailKey(second.email)) return true;
      return this.createError({ path: `${this.path}[1].email`, message: 'The two parents need different emails' });
    }),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Edit Parents, an edit screen (see "Edit screens" in app/(teacher)/CLAUDE.md):
 * no tab bar, Save pinned to the bottom and enabled once something changed, no
 * Cancel (back asks first), and back after a save. When the save sent an
 * invitation, an alert says so first, and OK goes back.
 */
export default function EditParentsScreen() {
  const { studentId } = useLocalSearchParams<{
    studentId: string;
  }>();
  const { user } = useAuth();
  const [student, setStudent] = useState<Student | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // After a save, go back (see useFinish).
  // Saved, with the "Invitation sent" alert up.
  const [saved, setSaved] = useState(false);
  const { done, finish } = useFinish(() => router.back());

  const {
    control,
    handleSubmit,
    reset,
    formState: { isDirty },
  } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      parents: [],
    },
  });

  // Save stays disabled until every parent has a name and an email.
  const watchedParents = useWatch({ control, name: 'parents' });
  const parentsNow = watchedParents ?? [];
  const ready =
    parentsNow.length > 0 &&
    parentsNow.every((p) => !!p?.firstName?.trim() && !!p?.lastName?.trim() && !!p?.email?.trim());

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'parents',
  });

  useEffect(() => {
    if (!studentId) return;

    const fetchStudent = async () => {
      try {
        const data = await getStudent(studentId);
        setStudent(data);
        if (data) {
          reset({
            parents: data.parents.map((p) => ({
              firstName: p.firstName,
              lastName: p.lastName,
              email: p.email,
              inviteStatus: p.inviteStatus,
            })),
          });
        }
      } catch (err) {
        console.error('Error fetching student:', err);
        setError('Failed to load student data');
      } finally {
        setLoading(false);
      }
    };

    fetchStudent();
  }, [studentId, reset]);

  const onSubmit = async (data: FormData) => {
    if (!studentId || !user || !student) return;

    setSaving(true);
    setError(null);

    try {
      // Find new parents (emails not in original list)
      const originalEmails = student.parents.map((p) => p.email.toLowerCase());
      const updatedEmails = (data.parents || []).map((p) => p.email.toLowerCase());
      const newParents = data.parents?.filter(
        (p) => !originalEmails.includes(p.email.toLowerCase())
      ) || [];

      // Find removed parents (in original but not in updated)
      const removedParents = student.parents.filter(
        (p) => !updatedEmails.includes(p.email.toLowerCase())
      );

      // Unlink removed parents from this student
      if (removedParents.length > 0) {
        await unlinkParentsFromStudent(studentId, removedParents);
      }

      // Prepare updated parents array
      const updatedParents: Parent[] = (data.parents || []).map((p) => {
        const existingParent = student.parents.find(
          (orig) => orig.email.toLowerCase() === p.email.toLowerCase()
        );
        return {
          firstName: p.firstName,
          lastName: p.lastName,
          email: p.email.toLowerCase(),
          inviteStatus: existingParent?.inviteStatus || 'pending',
          // Keep the link to a parent's account: without it parentUserIds is
          // rebuilt without them and they lose access to their child's records.
          ...(existingParent?.userId ? { userId: existingParent.userId } : {}),
          ...(existingParent?.inviteSentAt ? { inviteSentAt: existingParent.inviteSentAt } : {}),
        };
      });

      // Update the student document
      await updateStudent(studentId, { parents: updatedParents });

      // Backfill parentUserIds on all existing homework/attendance docs so
      // removed parents lose access and newly-accepted parents gain access.
      const oldParentUserIds = getParentUserIds(student.parents);
      const newParentUserIds = getParentUserIds(updatedParents);
      const addedParentUserIds = newParentUserIds.filter((id) => !oldParentUserIds.includes(id));
      const removedParentUserIds = oldParentUserIds.filter((id) => !newParentUserIds.includes(id));
      await backfillParentUserIds(studentId, addedParentUserIds, removedParentUserIds);

      // Create invites for new parents (triggers sendParentInviteEmail Cloud Function)
      const invitesRef = collection(firestore, 'invites');
      for (const parent of newParents) {
        await addDoc(invitesRef, {
          email: parent.email.toLowerCase(),
          studentId,
          teacherId: user.uid,
          status: 'pending',
          createdAt: serverTimestamp(),
        });
      }

      if (newParents.length === 0) {
        finish();
        return;
      }
      // Saved: nothing left to ask about while the alert is up.
      setSaved(true);
      const names = newParents.map((p) => `${p.firstName} ${p.lastName}`.trim()).join(' and ');
      const emails = newParents.map((p) => p.email.toLowerCase()).join(' and ');
      Alert.alert(
        newParents.length > 1 ? 'Invitations sent' : 'Invitation sent',
        `We've emailed ${names} at ${emails}. Once they sign up with that email, they'll see ${student.firstName}'s homework and attendance.`,
        [{ text: 'OK', onPress: finish }],
        { cancelable: false }
      );
    } catch (err: any) {
      console.error('Error updating parents:', err);
      setError('Failed to update parents. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const addParent = () => {
    if (fields.length < 2) {
      append({ firstName: '', lastName: '', email: '', inviteStatus: 'pending' });
    }
  };

  const handleRemoveParent = (index: number) => {
    if (fields.length <= 1) {
      setError('A student needs at least one parent.');
      return;
    }
    Alert.alert(
      'Remove Parent',
      'Are you sure you want to remove this parent?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => remove(index),
        },
      ]
    );
  };

  // The loaded parents are the form's starting point (reset), so isDirty means
  // edited: a parent added, removed or changed.
  const changed = !done && !saved && isDirty;
  const unsaved = useUnsavedChanges(changed, saving || !ready ? undefined : handleSubmit(onSubmit));

  if (loading) {
    return <LoadingSpinner message="Loading..." />;
  }

  if (!student) {
    return (
      <View style={styles.errorContainer}>
        <Text>Student not found</Text>
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Edit Parents',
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
            <Text variant={typography.body} style={styles.studentName}>
              Student: {student.firstName} {student.lastName}
            </Text>

            <View style={styles.parentHeader}>
              <Text variant={typography.h4} style={styles.sectionTitle}>
                Parents/Guardians
              </Text>
              {fields.length < 2 && (
                <IconButton
                  icon="plus"
                  mode="contained"
                  size={20}
                  onPress={addParent}
                />
              )}
            </View>

            {fields.map((field, index) => {
              // When there's only one parent, always track by index so the status chip
              // continues to reflect the original parent even as the email is being edited
              const isSoleParentField =
                student.parents.length === 1 && fields.length === 1 && index === 0;
              const originalParent = isSoleParentField
                ? student.parents[0]
                : student.parents.find(
                    (p) => p.email.toLowerCase() === field.email?.toLowerCase()
                  );
              const isExisting = !!originalParent;

              return (
                <View key={field.id} style={styles.parentSection}>
                  <View style={styles.parentTitleRow}>
                    <View style={styles.parentTitleLeft}>
                      <Text variant={typography.h5} style={styles.parentTitle}>
                        Parent {index + 1}
                      </Text>
                      {isExisting && (
                        <Chip
                          compact
                          mode="outlined"
                          textStyle={styles.statusText}
                          style={[
                            styles.statusChip,
                            originalParent?.inviteStatus === 'accepted' && styles.acceptedChip,
                          ]}
                        >
                          {originalParent?.inviteStatus}
                        </Chip>
                      )}
                    </View>
                    {fields.length > 1 && (
                      <IconButton
                        icon="close"
                        size={16}
                        onPress={() => handleRemoveParent(index)}
                      />
                    )}
                  </View>

                  <View style={styles.nameRow}>
                    <View style={styles.nameField}>
                      <Input
                        control={control}
                        name={`parents.${index}.firstName`}
                        label="First Name *"
                        autoCapitalize="words"
                        disabled={isExisting && originalParent?.inviteStatus === 'accepted'}
                      />
                    </View>
                    <View style={styles.nameField}>
                      <Input
                        control={control}
                        name={`parents.${index}.lastName`}
                        label="Last Name *"
                        autoCapitalize="words"
                        disabled={isExisting && originalParent?.inviteStatus === 'accepted'}
                      />
                    </View>
                  </View>

                  <Input
                    control={control}
                    name={`parents.${index}.email`}
                    label="Email *"
                    placeholder="parent@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    disabled={isExisting && !isSoleParentField}
                  />

                  {isSoleParentField && (
                    <Text variant={typography.caption} style={styles.editEmailNote}>
                      Changing the email will unlink the current parent and send a new invite
                    </Text>
                  )}
                  {!isExisting && (
                    <Text variant={typography.caption} style={styles.newParentNote}>
                      An invitation will be sent to this email
                    </Text>
                  )}
                </View>
              );
            })}
          </ScrollView>

          {!done && !saved && (
            <SheetFooter>
              <Button onPress={handleSubmit(onSubmit)} loading={saving} disabled={!changed || saving || !ready}>
                Save
              </Button>
            </SheetFooter>
          )}
        </KeyboardAvoidingView>

        <AppSnackbar message={error} onDismiss={() => setError(null)} />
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
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  studentName: {
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    fontWeight: fontWeight.semibold,
  },
  parentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  parentSection: {
    marginBottom: spacing.lg,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
  parentTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  parentTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  parentTitle: {
    color: colors.textSecondary,
  },
  statusChip: {
    marginLeft: spacing.xs,
  },
  acceptedChip: {
    backgroundColor: colors.successSoft,
  },
  statusText: {
    fontSize: fontSize.xs,
    textTransform: 'capitalize',
  },
  nameRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  nameField: {
    flex: 1,
  },
  newParentNote: {
    color: colors.primary,
    fontStyle: 'italic',
    marginTop: -4,
  },
  editEmailNote: {
    color: colors.warning,
    fontStyle: 'italic',
    marginTop: -4,
  },
});
