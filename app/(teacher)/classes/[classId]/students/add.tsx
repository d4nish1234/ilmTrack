import React, { useState, useEffect, useCallback } from 'react';
import { BackHandler, StyleSheet, View, Keyboard, ScrollView } from 'react-native';
import { Text, Divider, IconButton, Card, RadioButton } from 'react-native-paper';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { emailKey, emailMatches, INVALID_EMAIL } from '../../../../../src/utils/email';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../../../src/contexts/AuthContext';
import { createStudent, linkExistingStudentToClass } from '../../../../../src/services/student.service';
import { getClass } from '../../../../../src/services/class.service';
import { AppSnackbar, Button, HeaderBack, HelpLink, Input, Tappable, SheetFooter, headerButtons, useFinish, useUnsavedChanges } from '../../../../../src/components/common';
import { firestore } from '../../../../../src/config/firebase';
import { collection, query, where, getDocs, limit } from 'firebase/firestore';
import { Student, User } from '../../../../../src/types';
import { colors, fontWeight, radius, spacing, typography } from '../../../../../src/constants/theme';
import { logEvent } from '../../../../../src/services/event.service';

// Look up if a user account exists with this email
async function getUserByEmail(email: string): Promise<User | null> {
  const usersRef = collection(firestore, 'users');
  const q = query(usersRef, where('email', '==', email.toLowerCase()), limit(1));
  const snapshot = await getDocs(q);
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return { uid: doc.id, ...doc.data() } as User;
}

// Deduplicate students by name (same child in multiple classes)
function deduplicateStudentsByName(students: Student[]): Student[] {
  const seen = new Map<string, Student>();
  for (const student of students) {
    const key = `${student.firstName.toLowerCase()}-${student.lastName.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.set(key, student);
    }
  }
  return Array.from(seen.values());
}

// Check if a student with the same name is already in a specific class
function isStudentNameInClass(students: Student[], studentName: { firstName: string; lastName: string }, classId: string): boolean {
  return students.some(
    (s) =>
      s.firstName.toLowerCase() === studentName.firstName.toLowerCase() &&
      s.lastName.toLowerCase() === studentName.lastName.toLowerCase() &&
      s.classId === classId
  );
}

// Step 1: Email lookup schema
const emailSchema = yup.object({
  email: yup
    .string()
    .trim()
    .email(INVALID_EMAIL)
    .matches(...emailMatches)
    .required('Email is required'),
});

// Step 2: Parent info schema
const parentSchema = yup.object({
  firstName: yup.string().trim().required('First name is required'),
  lastName: yup.string().trim().required('Last name is required'),
  email: yup
    .string()
    .trim()
    .email(INVALID_EMAIL)
    .matches(...emailMatches)
    .required('Email is required'),
});

// Full student schema
const studentSchema = yup.object({
  firstName: yup.string().trim().required('Student first name is required'),
  lastName: yup.string().trim().required('Student last name is required'),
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

type EmailFormData = yup.InferType<typeof emailSchema>;
type StudentFormData = yup.InferType<typeof studentSchema>;

type Step = 'email' | 'select-or-add' | 'add-student';

export default function AddStudentScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const { user } = useAuth();
  const [classOwnerId, setClassOwnerId] = useState<string | null>(null);
  const [className, setClassName] = useState<string | null>(null);

  // Fetch the class owner's teacherId so co-teachers create students under the correct owner
  useEffect(() => {
    if (!classId) return;
    getClass(classId).then((cls) => {
      if (cls) {
        setClassOwnerId(cls.teacherId);
        setClassName(cls.name);
      }
    });
  }, [classId]);

  const [step, setStep] = useState<Step>('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [parentEmail, setParentEmail] = useState('');
  const [allMatchingStudents, setAllMatchingStudents] = useState<Student[]>([]);
  const [uniqueStudents, setUniqueStudents] = useState<Student[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  // Track if parents have existing accounts (to show their names as read-only)
  // Key is parent index (0 or 1)
  const [existingParentUsers, setExistingParentUsers] = useState<Record<number, { firstName: string; lastName: string }>>({});

  // Email form
  const emailForm = useForm<EmailFormData>({
    resolver: yupResolver(emailSchema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: { email: '' },
  });

  // Student form
  const studentForm = useForm<StudentFormData>({
    resolver: yupResolver(studentSchema),
    // Check a field when the person leaves it, then as they fix it.
    mode: 'onTouched',
    defaultValues: {
      firstName: '',
      lastName: '',
      parents: [{ firstName: '', lastName: '', email: '' }],
    },
  });

  // After adding, close the sheet (see useFinish); a new student waits 2s so
  // the "invite sent" message can be read.
  const [leaveDelay, setLeaveDelay] = useState(0);
  const { done, finish } = useFinish(() => router.back(), leaveDelay);
  // Closing part-way through asks first (the X and a drag down both): past the
  // email step, or with something typed.
  const changed =
    step !== 'email' || emailForm.formState.isDirty || studentForm.formState.isDirty;
  useUnsavedChanges(!done && changed, undefined, { form: 'add_student', classId });

  const { fields, append, remove } = useFieldArray({
    control: studentForm.control,
    name: 'parents',
  });

  // Each step's main button stays disabled until its required fields are
  // filled in (the ones marked *). What's typed is still validated on press.
  const emailReady = !!useWatch({ control: emailForm.control, name: 'email' })?.trim();
  const [studentFirst, studentLast, parentValues] = useWatch({
    control: studentForm.control,
    name: ['firstName', 'lastName', 'parents'],
  });
  const studentReady =
    !!studentFirst?.trim() &&
    !!studentLast?.trim() &&
    (parentValues || []).every((p) => !!p?.firstName?.trim() && !!p?.lastName?.trim() && !!p?.email?.trim());

  const handleEmailLookup = async (data: EmailFormData) => {
    setLoading(true);
    setError(null);

    try {
      const normalizedEmail = data.email.toLowerCase().trim();
      setParentEmail(normalizedEmail);

      // Check if a user account already exists with this email
      const existingUser = await getUserByEmail(normalizedEmail);
      if (existingUser) {
        setExistingParentUsers((prev) => ({
          ...prev,
          0: { firstName: existingUser.firstName, lastName: existingUser.lastName },
        }));
        // Pre-fill their name in the form
        studentForm.setValue('parents.0.firstName', existingUser.firstName);
        studentForm.setValue('parents.0.lastName', existingUser.lastName);
      } else {
        setExistingParentUsers((prev) => {
          const { 0: _, ...rest } = prev;
          return rest;
        });
      }

      // Look for students with this parent email
      // Co-teachers must query via invitedTeacherIds to satisfy security rules
      const studentsRef = collection(firestore, 'students');
      const isOwner = !classOwnerId || classOwnerId === user?.uid;
      const q = isOwner
        ? query(studentsRef, where('teacherId', '==', user?.uid))
        : query(studentsRef, where('invitedTeacherIds', 'array-contains', user?.uid));
      const snapshot = await getDocs(q);

      const matchingStudents: Student[] = [];
      snapshot.docs.forEach((doc) => {
        const student = { id: doc.id, ...doc.data() } as Student;
        // Check if any parent has this email
        const hasParent = student.parents?.some(
          (p) => p.email.toLowerCase() === normalizedEmail
        );
        if (hasParent) {
          matchingStudents.push(student);
        }
      });

      setAllMatchingStudents(matchingStudents);
      const deduplicated = deduplicateStudentsByName(matchingStudents);
      setUniqueStudents(deduplicated);

      // Pre-fill the parent email in the student form
      studentForm.setValue('parents.0.email', normalizedEmail);

      if (deduplicated.length > 0) {
        // Show selection screen
        setStep('select-or-add');
      } else {
        // Go directly to add student
        setStep('add-student');
      }
    } catch (err) {
      console.error('Error looking up email:', err);
      setError('Failed to look up email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectExisting = async () => {
    if (!selectedStudentId || !classId) return;

    setLoading(true);
    setError(null);

    try {
      await linkExistingStudentToClass(selectedStudentId, classId);
      logEvent('form_saved', { form: 'add_student', classId });
      finish();
    } catch (err: any) {
      console.error('Error linking student:', err);
      if (err.message?.includes('already in this class')) {
        setError('This student is already in this class.');
      } else {
        setError('Failed to add student to class. Please try again.');
      }
      setLoading(false);
    }
  };

  const handleAddNewStudent = async (data: StudentFormData) => {
    if (!classId || !user) return;

    setLoading(true);
    setError(null);

    try {
      await createStudent(classId, classOwnerId || user.uid, {
        firstName: data.firstName,
        lastName: data.lastName,
        parents: data.parents as any,
      });
      const parentNames = (data.parents || []).map((p) => p.firstName).join(' & ');
      setSuccess(`Student added! Invite sent to ${parentNames}`);
      setLeaveDelay(2000);
      logEvent('form_saved', { form: 'add_student', classId });
      finish();
    } catch (err: any) {
      console.error('Error creating student:', err);
      setError('Failed to add student. Please try again.');
      setLoading(false);
    }
  };

  const addParent = () => {
    if (fields.length < 2) {
      append({ firstName: '', lastName: '', email: '' });
    }
  };

  // Look up if a parent email has an existing account
  const lookupParentEmail = async (index: number) => {
    const email = studentForm.getValues(`parents.${index}.email`);
    if (!email) return;

    const normalizedEmail = email.toLowerCase().trim();
    const existingUser = await getUserByEmail(normalizedEmail);

    if (existingUser) {
      setExistingParentUsers((prev) => ({
        ...prev,
        [index]: { firstName: existingUser.firstName, lastName: existingUser.lastName },
      }));
      // Pre-fill their name in the form
      studentForm.setValue(`parents.${index}.firstName`, existingUser.firstName);
      studentForm.setValue(`parents.${index}.lastName`, existingUser.lastName);
    } else {
      // Clear if no account found
      setExistingParentUsers((prev) => {
        const { [index]: _, ...rest } = prev;
        return rest;
      });
    }
  };

  // A step back, from the header arrow or Android's back button. Leaving the
  // whole sheet is the X (or a drag down), which asks first.
  const goBack = useCallback(() => {
    if (step === 'add-student' && uniqueStudents.length > 0) {
      setStep('select-or-add');
    } else if (step === 'add-student' || step === 'select-or-add') {
      setStep('email');
      setAllMatchingStudents([]);
      setUniqueStudents([]);
      setSelectedStudentId(null);
      setExistingParentUsers({});
    } else {
      router.back();
    }
  }, [step, uniqueStudents.length]);

  useEffect(() => {
    if (step === 'email') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => sub.remove();
  }, [step, goBack]);

  // The first step has nothing to go back to; later steps get the arrow, top left.
  const header = (
    <Stack.Screen
      options={headerButtons({ left: step === 'email' ? null : () => <HeaderBack onPress={goBack} /> })}
    />
  );

  // Step 1: Email lookup
  if (step === 'email') {
    return (
      <SafeAreaView style={styles.container} edges={[]}>
        {header}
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
          >
            <Text variant={typography.h3} style={styles.stepTitle}>
              Add Student
            </Text>
            <Text variant={typography.body} style={styles.stepDescription}>
              Enter a parent&apos;s email to check if they already have children in your classes.
            </Text>

            <Input
              control={emailForm.control}
              name="email"
              label="Parent Email *"
              placeholder="parent@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              autoFocus
            />

            <HelpLink
              label="Adding many students at once?"
              onPress={() => {
                // The email field has the keyboard up; it would cover the sheet.
                Keyboard.dismiss();
                router.push({
                  pathname: '/(teacher)/classes/[classId]/students/add-many',
                  params: { classId: classId!, ...(className ? { className } : {}) },
                });
              }}
              style={styles.addManyLink}
            />
          </ScrollView>

          <SheetFooter>
            <Button
              onPress={emailForm.handleSubmit(handleEmailLookup)}
              loading={loading}
              disabled={loading || !emailReady}
            >
              Continue
            </Button>
          </SheetFooter>
        </KeyboardAvoidingView>

        <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
      </SafeAreaView>
    );
  }

  // Step 2: Select existing or add new
  if (step === 'select-or-add') {
    return (
      <SafeAreaView style={styles.container} edges={[]}>
        {header}
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.scrollContent}>
          <Text variant={typography.h3} style={styles.stepTitle}>
            Existing Children Found
          </Text>
          <Text variant={typography.body} style={styles.stepDescription}>
            We found {uniqueStudents.length} child{uniqueStudents.length > 1 ? 'ren' : ''} linked to {parentEmail}.
            Select one to add to this class, or add a new child.
          </Text>

          <RadioButton.Group
            value={selectedStudentId || ''}
            onValueChange={(value) => setSelectedStudentId(value)}
          >
            {uniqueStudents.map((student) => {
              const alreadyInThisClass = isStudentNameInClass(allMatchingStudents, student, classId!);
              return (
                <Tappable
                  key={student.id}
                  onPress={() => setSelectedStudentId(student.id)}
                >
                  <Card
                    style={[
                      styles.studentCard,
                      selectedStudentId === student.id && styles.studentCardSelected,
                    ]}
                  >
                    <Card.Content style={styles.studentCardContent}>
                      <RadioButton value={student.id} />
                      <View style={styles.studentInfo}>
                        <Text variant={typography.h4}>
                          {student.firstName} {student.lastName}
                        </Text>
                        {alreadyInThisClass && (
                          <Text variant={typography.caption} style={styles.alreadyInClass}>
                            Already in this class
                          </Text>
                        )}
                      </View>
                    </Card.Content>
                  </Card>
                </Tappable>
              );
            })}
          </RadioButton.Group>

          <Divider style={styles.divider} />

          <Tappable
            style={styles.addNewOption}
            onPress={() => setStep('add-student')}
          >
            <IconButton icon="plus" size={24} />
            <Text variant={typography.h4} style={styles.addNewText}>
              Add a new child for this parent
            </Text>
          </Tappable>
        </ScrollView>

        <SheetFooter>
          <Button
            onPress={handleSelectExisting}
            loading={loading}
            disabled={loading || !selectedStudentId || (() => {
              const selected = uniqueStudents.find(s => s.id === selectedStudentId);
              return selected ? isStudentNameInClass(allMatchingStudents, selected, classId!) : false;
            })()}
          >
            Add Selected Student
          </Button>
        </SheetFooter>

        <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
      </SafeAreaView>
    );
  }

  // Step 3: Add new student form
  return (
    <SafeAreaView style={styles.container} edges={[]}>
      {header}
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
          <Text variant={typography.h4} style={styles.sectionTitle}>
            Student Information
          </Text>

          <View style={styles.nameRow}>
            <View style={styles.nameField}>
              <Input
                control={studentForm.control}
                name="firstName"
                label="First Name *"
                autoCapitalize="words"
                autoFocus
              />
            </View>
            <View style={styles.nameField}>
              <Input
                control={studentForm.control}
                name="lastName"
                label="Last Name *"
                autoCapitalize="words"
              />
            </View>
          </View>

          <Divider style={styles.divider} />

          <View style={styles.parentHeader}>
            <Text variant={typography.h4} style={styles.sectionTitle}>
              Parent/Guardian Information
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
            // Check if this parent has an existing account
            const existingParent = existingParentUsers[index];

            return (
              <View key={field.id} style={styles.parentSection}>
                <View style={styles.parentTitleRow}>
                  <Text variant={typography.h5} style={styles.parentTitle}>
                    Parent {index + 1}
                  </Text>
                  {fields.length > 1 && (
                    <IconButton
                      icon="close"
                      size={16}
                      onPress={() => {
                        remove(index);
                        // Clear existing parent lookup for this index
                        setExistingParentUsers((prev) => {
                          const { [index]: _, ...rest } = prev;
                          return rest;
                        });
                      }}
                    />
                  )}
                </View>

                {existingParent ? (
                  // Show read-only name for existing account
                  <View style={styles.existingParentInfo}>
                    <Text variant={typography.caption} style={styles.existingParentLabel}>
                      Account found - name from their profile:
                    </Text>
                    <Text variant={typography.h4} style={styles.existingParentName}>
                      {existingParent.firstName} {existingParent.lastName}
                    </Text>
                  </View>
                ) : (
                  // Editable name fields for new parent
                  <View style={styles.nameRow}>
                    <View style={styles.nameField}>
                      <Input
                        control={studentForm.control}
                        name={`parents.${index}.firstName`}
                        label="First Name *"
                        autoCapitalize="words"
                      />
                    </View>
                    <View style={styles.nameField}>
                      <Input
                        control={studentForm.control}
                        name={`parents.${index}.lastName`}
                        label="Last Name *"
                        autoCapitalize="words"
                      />
                    </View>
                  </View>
                )}

                {/* First parent email is pre-filled and disabled */}
                {index === 0 ? (
                  <Input
                    control={studentForm.control}
                    name={`parents.${index}.email`}
                    label="Email *"
                    placeholder="parent@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoComplete="email"
                    disabled
                  />
                ) : (
                  // Second parent - show email with lookup button
                  <View style={styles.emailWithLookup}>
                    <View style={styles.emailField}>
                      <Input
                        control={studentForm.control}
                        name={`parents.${index}.email`}
                        label="Email *"
                        placeholder="parent@example.com"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoComplete="email"
                      />
                    </View>
                    <IconButton
                      icon="account-search"
                      mode="contained"
                      size={20}
                      onPress={() => lookupParentEmail(index)}
                      style={styles.lookupButton}
                    />
                  </View>
                )}
              </View>
            );
          })}

          <Text variant={typography.caption} style={styles.inviteNote}>
            An invitation email will be sent to each parent to create their
            account and view their child&apos;s homework and attendance.
          </Text>
        </ScrollView>

        <SheetFooter>
          <Button
            onPress={studentForm.handleSubmit(handleAddNewStudent)}
            loading={loading}
            disabled={loading || !studentReady}
          >
            Add Student
          </Button>
        </SheetFooter>
      </KeyboardAvoidingView>

      <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
      <AppSnackbar type="success" message={success} onDismiss={() => setSuccess(null)} wrapInPortal={false} />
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
  stepTitle: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.sm,
  },
  addManyLink: {
    paddingHorizontal: 0,
    marginTop: spacing.sm,
  },
  stepDescription: {
    color: colors.textSecondary,
    marginBottom: spacing.xl,
    lineHeight: 22,
  },
  sectionTitle: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.md,
  },
  nameRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  nameField: {
    flex: 1,
  },
  divider: {
    marginVertical: 20,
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
  parentTitle: {
    color: colors.textSecondary,
  },
  existingParentInfo: {
    backgroundColor: colors.successSoft,
    padding: spacing.md,
    borderRadius: radius.md,
    marginBottom: spacing.md,
  },
  existingParentLabel: {
    color: colors.success,
    marginBottom: spacing.xs,
  },
  existingParentName: {
    color: colors.success,
    fontWeight: fontWeight.semibold,
  },
  emailWithLookup: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  emailField: {
    flex: 1,
  },
  lookupButton: {
    marginTop: spacing.sm,
  },
  inviteNote: {
    color: colors.textSecondary,
    marginTop: spacing.sm,
    marginBottom: spacing.lg,
    fontStyle: 'italic',
  },
  studentCard: {
    marginBottom: spacing.md,
    backgroundColor: colors.card,
  },
  studentCardSelected: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  studentCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  studentInfo: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  alreadyInClass: {
    color: colors.danger,
    marginTop: 2,
  },
  addNewOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
  },
  addNewText: {
    color: colors.primary,
    flex: 1,
  },
});
