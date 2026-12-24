import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  ScrollView,
  Alert,
} from 'react-native';
import { Text, IconButton, Chip, Divider, List } from 'react-native-paper';
import { router, useFocusEffect, useLocalSearchParams, useSegments, Stack } from 'expo-router';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { serverMessage } from '../../../../src/utils/serverError';
import { emailMatches, INVALID_EMAIL } from '../../../../src/utils/email';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../../src/contexts/AuthContext';
import { getPeople } from '../../../../src/services/organization.service';
import { useOrganizations } from '../../../../src/contexts/OrganizationContext';
import { DeleteClassSection } from '../../../../src/components/classes/DeleteClassSection';
import {
  getClass,
  updateClass,
  addAdmin,
  removeAdmin,
} from '../../../../src/services/class.service';
import {
  Button,
  Input,
  LoadingSpinner,
  AppSnackbar,
  SheetFooter,
  headerButtons,
  useFinish,
  useUnsavedChanges,
} from '../../../../src/components/common';
import { Class, Admin } from '../../../../src/types';
import { colors, fontSize, fontWeight, radius, spacing, typography } from '../../../../src/constants/theme';

const adminSchema = yup.object({
  email: yup
    .string()
    .email(INVALID_EMAIL)
    .matches(...emailMatches)
    .required('Email is required'),
});

const schema = yup.object({
  name: yup.string().trim().required('Class name is required'),
  description: yup.string(),
  newAdminEmail: yup.string().email(INVALID_EMAIL)
    .matches(...emailMatches),
});

type FormData = yup.InferType<typeof schema>;

/**
 * Edit Class, an edit screen (see "Edit screens" in app/(teacher)/CLAUDE.md):
 * the class's name and description save with the pinned Save, enabled once
 * they've changed, and then it goes back. Teacher access changes as soon as
 * a teacher is added or removed. Delete is at the end.
 */
export default function EditClassScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const { user } = useAuth();
  const { organizations } = useOrganizations();
  const [classData, setClassData] = useState<Class | null>(null);
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [ownerName, setOwnerName] = useState<string | null>(null);
  // Also opened from the Organization tab (organization/class/[classId]/edit).
  const inOrganization = (useSegments() as string[]).includes('organization');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showAddAdmin, setShowAddAdmin] = useState(false);
  // After a save, go back (see useFinish).
  const { done, finish } = useFinish(() => router.back());

  const { control, handleSubmit, reset, watch, setValue } = useForm<FormData>({
    resolver: yupResolver(schema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      name: '',
      description: '',
      newAdminEmail: '',
    },
  });

  const watchedName = watch('name');
  const watchedDescription = watch('description');
  const newAdminEmail = watch('newAdminEmail');

  const hasClassChanges =
    classData != null &&
    (watchedName !== classData.name ||
      (watchedDescription || '') !== (classData.description || ''));
  // Save stays disabled while the name is empty.
  const ready = !!watchedName?.trim();

  // On return from Class Owner too: its teachers have changed. What was being
  // typed stays; only the first load fills the form.
  const filled = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!classId) return;
      const fetchClass = async () => {
        try {
          const data = await getClass(classId);
          setClassData(data);
          if (!data) return;
          setAdmins(data.admins || []);
          if (filled.current) return;
          filled.current = true;
          reset({
            name: data.name,
            description: data.description || '',
            newAdminEmail: '',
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

  const ownerId = classData?.teacherId;
  const orgId = classData?.orgId;
  useEffect(() => {
    if (!isSchoolAdmin || !orgId || !ownerId) return;
    let current = true;
    getPeople(orgId, [ownerId])
      .then(([owner]) => {
        if (current) setOwnerName(owner ? `${owner.firstName} ${owner.lastName}`.trim() || owner.email : 'No one');
      })
      .catch((err) => {
        console.error("Error loading the owner's name:", err);
        if (current) setOwnerName("Couldn't load the name");
      });
    return () => {
      current = false;
    };
  }, [isSchoolAdmin, orgId, ownerId]);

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

  const handleAddAdmin = async () => {
    if (!newAdminEmail || !classId) return;

    // Validate email
    try {
      await adminSchema.validate({ email: newAdminEmail });
    } catch (err: any) {
      setError(err.message);
      return;
    }

    // Check if it's the owner's email
    if (isOwner && newAdminEmail.toLowerCase() === user?.email?.toLowerCase()) {
      setError('You cannot add yourself as a teacher');
      return;
    }

    // Check if admin already exists
    if (admins.some((a) => a.email.toLowerCase() === newAdminEmail.toLowerCase())) {
      setError('This teacher already has access');
      return;
    }

    setAddingAdmin(true);
    setError(null);

    try {
      const status = await addAdmin(classId, newAdminEmail);
      // Refresh class data
      const updatedClass = await getClass(classId);
      if (updatedClass) {
        setAdmins(updatedClass.admins || []);
      }
      setValue('newAdminEmail', '');
      setShowAddAdmin(false);
      setSuccess(status === 'accepted' ? 'Teacher added' : 'Teacher invite sent');
    } catch (err: any) {
      console.error('Error adding admin:', err);
      setError(serverMessage(err, 'Failed to add the teacher. Please try again.'));
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleRemoveAdmin = (email: string) => {
    Alert.alert(
      'Remove Teacher',
      `Are you sure you want to remove ${email}'s access?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            if (!classId) return;
            try {
              await removeAdmin(classId, email);
              // Refresh class data
              const updatedClass = await getClass(classId);
              if (updatedClass) {
                setAdmins(updatedClass.admins || []);
              }
              setSuccess('Teacher access removed');
            } catch (err: any) {
              console.error('Error removing admin:', err);
              setError(serverMessage(err, 'Failed to remove the teacher. Please try again.'));
            }
          },
        },
      ]
    );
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
            <View style={styles.section}>
              <Text variant={typography.h4} style={styles.sectionTitle}>
                Class Details
              </Text>

              <Input
                control={control}
                name="name"
                label="Class Name *"
                placeholder="e.g., Math 101, Grade 5"
                autoCapitalize="words"
              />

              <Input
                control={control}
                name="description"
                label="Description (Optional)"
                multiline
                numberOfLines={3}
              />
            </View>

            <Divider style={styles.divider} />

            {isSchoolAdmin && (
              <>
                <View style={styles.section}>
                  <Text variant={typography.h4} style={styles.sectionTitle}>
                    Class Owner
                  </Text>
                  <List.Item
                    title={ownerName ?? ' '}
                    left={(props) => <List.Icon {...props} icon="account-outline" />}
                    right={(props) => <List.Icon {...props} icon="chevron-right" />}
                    onPress={() =>
                      router.push(`/(teacher)/${inOrganization ? 'organization/class' : 'classes'}/${classId}/choose-owner`)
                    }
                    style={styles.owner}
                  />
                </View>
                <Divider style={styles.divider} />
              </>
            )}

            <View style={styles.section}>
              <View style={styles.adminHeader}>
                <Text variant={typography.h4} style={styles.sectionTitle}>
                  Teacher Access
                </Text>
                {canManageTeachers && !showAddAdmin && (
                  <IconButton
                    icon="plus"
                    mode="contained"
                    size={20}
                    onPress={() => setShowAddAdmin(true)}
                  />
                )}
              </View>

              <Text variant={typography.caption} style={styles.adminNote}>
                Invited teachers can view and manage students, homework, and attendance for this class.
              </Text>

              {showAddAdmin && (
                <View style={styles.addAdminSection}>
                  <Input
                    control={control}
                    name="newAdminEmail"
                    label="Teacher Email"
                    placeholder="teacher@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                  />
                  <View style={styles.addAdminActions}>
                    <Button
                      mode="contained"
                      onPress={handleAddAdmin}
                      loading={addingAdmin}
                      disabled={!newAdminEmail}
                      style={styles.addButton}
                    >
                      Add Teacher
                    </Button>
                    <Button
                      mode="text"
                      onPress={() => {
                        setShowAddAdmin(false);
                        setValue('newAdminEmail', '');
                      }}
                    >
                      Cancel
                    </Button>
                  </View>
                </View>
              )}

              {admins.length === 0 ? (
                <Text variant={typography.body} style={styles.noAdmins}>
                  No other teachers added yet
                </Text>
              ) : (
                admins.map((admin, index) => (
                  <View key={admin.email} style={styles.adminItem}>
                    <View style={styles.adminInfo}>
                      <Text variant={typography.body} style={styles.adminEmail}>
                        {admin.email}
                      </Text>
                      <Chip
                        compact
                        mode="outlined"
                        textStyle={styles.statusText}
                        style={[
                          styles.statusChip,
                          admin.inviteStatus === 'accepted' && styles.acceptedChip,
                        ]}
                      >
                        {admin.inviteStatus}
                      </Chip>
                    </View>
                    {canManageTeachers && (
                      <IconButton
                        icon="close"
                        size={16}
                        onPress={() => handleRemoveAdmin(admin.email)}
                      />
                    )}
                  </View>
                ))
              )}
            </View>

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
              <Text variant={typography.caption} style={styles.schoolNote}>
                This class belongs to your school. Only your school&apos;s admin can delete it.
              </Text>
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
        <AppSnackbar type="success" message={success} onDismiss={() => setSuccess(null)} wrapInPortal={false} />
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
  section: {
    marginBottom: spacing.lg,
  },
  sectionTitle: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.md,
  },
  divider: {
    marginVertical: spacing.lg,
  },
  adminHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  adminNote: {
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  addAdminSection: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    marginBottom: spacing.lg,
  },
  addAdminActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  addButton: {
    flex: 1,
  },
  noAdmins: {
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  adminItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  adminInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  adminEmail: {
    flex: 1,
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
  owner: {
    paddingLeft: 0,
    marginLeft: -8,
  },
  schoolNote: {
    color: colors.textSecondary,
    marginTop: spacing.lg,
    marginBottom: 32,
  },
});
