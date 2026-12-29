import React, { useState, useEffect, useCallback } from 'react';
import { BackHandler, StyleSheet, View, Keyboard, ScrollView } from 'react-native';
import { Text, Divider, IconButton, Card, RadioButton } from 'react-native-paper';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useForm, useFieldArray, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { emailKey, emailMatches, INVALID_EMAIL } from '../../../../../src/utils/email';
import { KeyboardAvoidingView, KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { addStudent, enrollStudent, newRequestId, type FoundChild, type SimilarChild } from '../../../../../src/services/student.service';
import { getClass } from '../../../../../src/services/class.service';
import { ParentName } from '../../../../../src/components/classes/ParentName';
import { useParentLookup } from '../../../../../src/hooks/useParentLookup';
import {
  AppSnackbar,
  Button,
  CardAddRow,
  CardNote,
  HeaderBack,
  HelpLink,
  Input,
  FormSection,
  Tappable,
  SheetFooter,
  headerButtons,
  useFinish,
  useUnsavedChanges,
} from '../../../../../src/components/common';
import { colors, fontWeight, radius, spacing, typography } from '../../../../../src/constants/theme';
import { logEvent } from '../../../../../src/services/event.service';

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

type Step = 'email' | 'select-or-add' | 'add-student' | 'same-child';

export default function AddStudentScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const [className, setClassName] = useState<string | null>(null);

  // For Add many's title.
  useEffect(() => {
    if (!classId) return;
    getClass(classId).then((cls) => {
      if (cls) {
        setClassName(cls.name);
      }
    });
  }, [classId]);

  const [step, setStep] = useState<Step>('email');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [parentEmail, setParentEmail] = useState('');
  const lookups = [useParentLookup(classId!), useParentLookup(classId!)];
  // This parent's children you could add to the class.
  const [children, setChildren] = useState<FoundChild[]>([]);
  // Children the new one might be (the same-child step), and the ones the
  // teacher has said it isn't.
  const [similar, setSimilar] = useState<SimilarChild[]>([]);
  const [differentFrom, setDifferentFrom] = useState<string[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  // One per opening of the sheet: a retry can't add the child twice.
  const [requestId] = useState(newRequestId);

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
    (parentValues || []).every(
      (p, i) => !!p?.firstName?.trim() && !!p?.lastName?.trim() && !!lookups[i]?.isChecked(p?.email)
    );

  // Its email comes before its name, so the main button looks it up first.
  const second = parentValues?.[1];
  const secondToLookUp = second && !lookups[1].isChecked(second.email) ? second : null;

  const handleEmailLookup = async (data: EmailFormData) => {
    if (!classId) return;
    setLoading(true);
    setError(null);

    try {
      const email = data.email.toLowerCase().trim();
      const found = await lookups[0].lookUp(email);
      setParentEmail(email);
      setChildren(found.children);
      setSelectedStudentId(null);
      studentForm.setValue('parents.0.email', email);
      // A different email is a different person: don't keep the last one's name.
      if (found.parent || email !== parentEmail) {
        studentForm.setValue('parents.0.firstName', found.parent?.firstName ?? '');
        studentForm.setValue('parents.0.lastName', found.parent?.lastName ?? '');
      }
      setStep(found.children.length > 0 ? 'select-or-add' : 'add-student');
    } catch (err) {
      console.error('Error looking up email:', err);
      setError('Failed to look up email. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // A child who is already here joins this class: the same record, so the
  // parent goes on seeing one child.
  const enroll = async (child: FoundChild | undefined, email: string) => {
    if (!child || !classId) return;

    setLoading(true);
    setError(null);

    try {
      await enrollStudent(classId, child.studentId, email);
      logEvent('form_saved', { form: 'add_student', classId });
      finish();
    } catch (err) {
      console.error('Error enrolling student:', err);
      setError('Failed to add student to class. Please try again.');
      setLoading(false);
    }
  };

  const handleAddNewStudent = async (data: StudentFormData, notThese: string[] = differentFrom) => {
    if (!classId) return;

    setLoading(true);
    setError(null);

    try {
      const result = await addStudent(
        classId,
        requestId,
        { firstName: data.firstName, lastName: data.lastName, parents: data.parents ?? [] },
        notThese
      );
      if (result.status === 'similar') {
        setSimilar(result.children);
        setSelectedStudentId(result.children.length === 1 ? result.children[0].studentId : null);
        setStep('same-child');
        setLoading(false);
        return;
      }
      const parentNames = (data.parents || []).map((p) => p.firstName).join(' & ');
      setSuccess(`Student added! Invite sent to ${parentNames}`);
      setLeaveDelay(2000);
      logEvent('form_saved', { form: 'add_student', classId });
      finish();
    } catch (err) {
      console.error('Error adding student:', err);
      setError('Failed to add student. Please try again.');
      setLoading(false);
    }
  };

  const addAsDifferentChild = () => {
    const notThese = [...new Set([...differentFrom, ...similar.map((c) => c.studentId)])];
    setDifferentFrom(notThese);
    studentForm.handleSubmit((data) => handleAddNewStudent(data, notThese))();
  };

  // The second parent, looked up in their own card. Another child of theirs
  // isn't offered: this form is already for a new one.
  const lookUpSecondParent = async () => {
    if (!(await studentForm.trigger('parents.1.email'))) return;
    const email = studentForm.getValues('parents.1.email') ?? '';
    setError(null);
    try {
      const { parent } = await lookups[1].lookUp(email);
      // Removed while it was looking.
      if (studentForm.getValues('parents.1.email') !== email) return;
      studentForm.setValue('parents.1.firstName', parent?.firstName ?? '');
      studentForm.setValue('parents.1.lastName', parent?.lastName ?? '');
    } catch (err) {
      console.error('Error looking up the second parent:', err);
      setError('Failed to look up email. Please try again.');
    }
  };

  const addParent = () => {
    if (fields.length < 2) {
      lookups[1].setChecked(null);
      append({ firstName: '', lastName: '', email: '' });
    }
  };

  // A step back, from the header arrow or Android's back button. Leaving the
  // whole sheet is the X (or a drag down), which asks first.
  const goBack = useCallback(() => {
    if (step === 'same-child') {
      setStep('add-student');
    } else if (step === 'add-student' && children.length > 0) {
      setSelectedStudentId(null);
      setStep('select-or-add');
    } else if (step === 'add-student' || step === 'select-or-add') {
      setStep('email');
      setChildren([]);
      setSelectedStudentId(null);
    } else {
      router.back();
    }
  }, [step, children.length]);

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
              Enter a parent&apos;s email to check if their child is already here.
            </Text>

            <FormSection title="Parent">
              <Input
                control={emailForm.control}
                name="email"
                label="Email *"
                placeholder="parent@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                autoFocus
              />
            </FormSection>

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

  const childCards = (list: FoundChild[]) => (
    <View accessibilityRole="radiogroup">
      {list.map((child) => (
        <Tappable
          key={child.studentId}
          onPress={() => setSelectedStudentId(child.studentId)}
          accessibilityRole="radio"
          aria-checked={selectedStudentId === child.studentId}
        >
          <Card style={[styles.studentCard, selectedStudentId === child.studentId && styles.studentCardSelected]}>
            <Card.Content style={styles.studentCardContent}>
              {/* The Android look on both, as in PersonRow: the iOS one shows nothing until it's picked. */}
              <View pointerEvents="none">
                <RadioButton.Android
                  value={child.studentId}
                  status={selectedStudentId === child.studentId ? 'checked' : 'unchecked'}
                />
              </View>
              <View style={styles.studentInfo}>
                <Text variant={typography.h4}>
                  {child.firstName} {child.lastName}
                </Text>
                {child.inClass && (
                  <Text variant={typography.caption} style={styles.alreadyInClass}>
                    Already in this class
                  </Text>
                )}
              </View>
            </Card.Content>
          </Card>
        </Tappable>
      ))}
    </View>
  );

  // Step 2: Select existing or add new
  if (step === 'select-or-add') {
    const selected = children.find((c) => c.studentId === selectedStudentId);
    return (
      <SafeAreaView style={styles.container} edges={[]}>
        {header}
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.scrollContent}>
          <Text variant={typography.h3} style={styles.stepTitle}>
            Existing Children Found
          </Text>
          <Text variant={typography.body} style={styles.stepDescription}>
            We found {children.length} child{children.length > 1 ? 'ren' : ''} linked to {parentEmail}.
            Select one to add to this class, or add a new child.
          </Text>

          {childCards(children)}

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
            onPress={() => enroll(selected, parentEmail)}
            loading={loading}
            disabled={loading || !selected || selected.inClass}
          >
            Add Selected Student
          </Button>
        </SheetFooter>

        <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
      </SafeAreaView>
    );
  }

  // After step 3, only when the new child's name is close to one already here
  if (step === 'same-child') {
    const selected = similar.find((c) => c.studentId === selectedStudentId);
    return (
      <SafeAreaView style={styles.container} edges={[]}>
        {header}
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.scrollContent}>
          <Text variant={typography.h3} style={styles.stepTitle}>
            Is This the Same Child?
          </Text>
          <Text variant={typography.body} style={styles.stepDescription}>
            You&apos;re adding {studentFirst?.trim()} {studentLast?.trim()}. This parent already has a child here with a
            similar name. If it&apos;s the same child, add them to this class as they are, so their parent sees one
            child and not two.
          </Text>

          {childCards(similar)}
        </ScrollView>

        <SheetFooter>
          <Button
            onPress={() => enroll(selected, selected?.email ?? '')}
            loading={loading}
            disabled={loading || !selected || selected.inClass}
          >
            {selected?.inClass ? 'Already in This Class' : 'Yes, Same Child'}
          </Button>
          <Button mode="outlined" onPress={addAsDifferentChild} disabled={loading}>
            No, a Different Child
          </Button>
        </SheetFooter>

        <AppSnackbar message={error} onDismiss={() => setError(null)} wrapInPortal={false} />
        <AppSnackbar type="success" message={success} onDismiss={() => setSuccess(null)} wrapInPortal={false} />
      </SafeAreaView>
    );
  }

  // Step 3: Add new student form, in the same cards as Edit Student
  return (
    <SafeAreaView style={styles.container} edges={[]}>
      {header}
      <KeyboardAwareScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[styles.scrollContent, styles.sections]}
        keyboardShouldPersistTaps="handled"
        // Keeps the field being typed in above the pinned button.
        bottomOffset={96}
      >
        <FormSection title="Student">
          <Input
            control={studentForm.control}
            name="firstName"
            label="First Name *"
            autoCapitalize="words"
            autoFocus
          />
          <Input control={studentForm.control} name="lastName" label="Last Name *" autoCapitalize="words" />
        </FormSection>

        {fields.map((field, index) => (
          <FormSection
            key={field.id}
            title={fields.length > 1 ? `Parent ${index + 1}` : 'Parent'}
            // The first parent is the one looked up.
            action={index > 0 ? { label: 'Remove', onPress: () => remove(index) } : undefined}
          >
            <Input
              control={studentForm.control}
              name={`parents.${index}.email`}
              label="Email *"
              placeholder="parent@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              // The first was looked up a step ago; the arrow goes back to it.
              disabled={index === 0 || lookups[index].lookingUp}
            />
            {lookups[index].isChecked(parentValues?.[index]?.email) ? (
              <>
                <ParentName
                  control={studentForm.control}
                  firstName={`parents.${index}.firstName`}
                  lastName={`parents.${index}.lastName`}
                  signedUp={lookups[index].signedUp}
                />
                <CardNote>
                  They&apos;ll get an email inviting them to see {studentFirst?.trim() || 'their child'}&apos;s homework
                  and attendance.
                </CardNote>
              </>
            ) : (
              <CardNote>We&apos;ll check if they&apos;re already here.</CardNote>
            )}
            {fields.length < 2 && <CardAddRow label="Add Parent" onPress={addParent} />}
          </FormSection>
        ))}
      </KeyboardAwareScrollView>

      <KeyboardStickyView>
        <SheetFooter>
          {secondToLookUp ? (
            <Button
              onPress={lookUpSecondParent}
              loading={lookups[1].lookingUp}
              disabled={lookups[1].lookingUp || !secondToLookUp.email?.trim()}
            >
              Continue
            </Button>
          ) : (
            <Button
              onPress={studentForm.handleSubmit((data) => handleAddNewStudent(data))}
              loading={loading}
              disabled={loading || !studentReady}
            >
              Add Student
            </Button>
          )}
        </SheetFooter>
      </KeyboardStickyView>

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
  sections: {
    gap: spacing.lg,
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
  divider: {
    marginVertical: 20,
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
