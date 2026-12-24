import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Divider, HelperText, RadioButton, Switch, Text, TextInput } from 'react-native-paper';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppSnackbar, Button, LoadingSpinner, SheetFooter, useFinish, useUnsavedChanges } from '../../../src/components/common';
import { useOrganizations } from '../../../src/contexts/OrganizationContext';
import { getClass, transferClass } from '../../../src/services/class.service';
import { getOrgTeachers } from '../../../src/services/organization.service';
import type { Class, OrgTeacher } from '../../../src/types';
import { emailMatches, INVALID_EMAIL } from '../../../src/utils/email';
import { serverMessage } from '../../../src/utils/serverError';
import { DeleteClassSection } from '../../../src/components/classes/DeleteClassSection';
import { colors, fontWeight, spacing, typography } from '../../../src/constants/theme';

const SOMEONE_ELSE = 'someone-else';
const nameOf = (t?: OrgTeacher) => (t ? `${t.firstName} ${t.lastName}`.trim() : '');

/**
 * Hand a school's class to another teacher: someone already at the school, or
 * a new teacher by email. The students, homework, attendance and co-teachers
 * stay. All the rules are in transferClass (functions/src/classTeachers.ts).
 * Or delete the class, which only the school's admins may.
 */
export default function HandOverClassScreen() {
  const { classId } = useLocalSearchParams<{ classId: string }>();
  const { selectedOrg } = useOrganizations();
  const [cls, setCls] = useState<Class | null>(null);
  const [people, setPeople] = useState<OrgTeacher[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [emailLeft, setEmailLeft] = useState(false);
  const [keepPrevious, setKeepPrevious] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { done, finish } = useFinish(() => router.back());
  useUnsavedChanges(!done && chosen !== null);

  const orgId = selectedOrg?.id;
  const memberKey = (selectedOrg?.memberUserIds ?? []).join(',');
  useEffect(() => {
    if (!orgId || !classId) return;
    Promise.all([getClass(classId), getOrgTeachers(orgId, memberKey ? memberKey.split(',') : [])])
      .then(([found, all]) => {
        setCls(found);
        setPeople(all);
      })
      .catch((err) => {
        console.error('Error loading the class to hand over:', err);
        setPeople([]);
        setError("Couldn't load teachers. Please close this and try again.");
      });
  }, [orgId, classId, memberKey]);

  if (!people) return <LoadingSpinner />;

  const previous = nameOf(people.find((p) => p.uid === cls?.teacherId)) || 'The current teacher';
  const others = people.filter((p) => p.uid !== cls?.teacherId);
  const typed = email.trim();
  const emailOk = emailMatches[0].test(typed);
  const byEmail = chosen === SOMEONE_ELSE;
  const ready = !!cls && (byEmail ? emailOk : !!chosen);

  const handOver = async () => {
    if (!cls || !chosen) return;
    setSaving(true);
    setError(null);
    try {
      await transferClass(cls.id, byEmail ? { toEmail: typed } : { toUserId: chosen }, keepPrevious);
      finish();
    } catch (err) {
      console.error('Error handing over class:', err);
      setError(serverMessage(err, "Couldn't hand over the class. Check your connection and try again."));
      setSaving(false);
    }
  };

  const confirm = () => {
    const to = byEmail ? typed : nameOf(others.find((p) => p.uid === chosen));
    Alert.alert(
      `Hand over ${cls?.name}?`,
      `${to} will own the class, with its students, homework and attendance. ${previous} ${
        keepPrevious ? 'stays as a co-teacher.' : 'will no longer see it.'
      }`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Hand Over', onPress: handOver },
      ]
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <KeyboardAvoidingView style={styles.container} behavior="padding" automaticOffset>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text variant={typography.h3} style={styles.title}>
            {cls?.name ?? 'Class not found'}
          </Text>
          <Text variant={typography.body} style={styles.note}>
            Now taught by {previous}. Who should have it next?
          </Text>

          <RadioButton.Group value={chosen ?? ''} onValueChange={setChosen}>
            {others.map((p) => (
              <RadioButton.Item mode="android" key={p.uid} label={nameOf(p)} value={p.uid} position="leading" labelStyle={styles.label} />
            ))}
            <RadioButton.Item mode="android" label="Someone new" value={SOMEONE_ELSE} position="leading" labelStyle={styles.label} />
          </RadioButton.Group>
          {byEmail && (
            <>
              <TextInput
                label="Their email *"
                value={email}
                onChangeText={setEmail}
                onBlur={() => setEmailLeft(true)}
                error={emailLeft && !!typed && !emailOk}
                mode="outlined"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.input}
              />
              <HelperText type={emailLeft && !!typed && !emailOk ? 'error' : 'info'}>
                {emailLeft && !!typed && !emailOk ? INVALID_EMAIL : 'They need a teacher account in ilmTrack first.'}
              </HelperText>
            </>
          )}

          <Divider style={styles.divider} />
          <View style={styles.keepRow}>
            <Text variant={typography.body} style={styles.keepLabel}>
              Keep {previous} as a co-teacher
            </Text>
            <Switch value={keepPrevious} onValueChange={setKeepPrevious} />
          </View>
          <Text variant={typography.caption} style={styles.note}>
            Turn this off if they are leaving the school.
          </Text>
          {cls && <DeleteClassSection classId={cls.id} className={cls.name} onClose={finish} onError={setError} />}
        </ScrollView>
        {!done && (
          <SheetFooter>
            <Button onPress={confirm} loading={saving} disabled={!ready || saving}>
              Hand Over Class
            </Button>
          </SheetFooter>
        )}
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
  content: {
    padding: spacing.lg,
  },
  title: {
    fontWeight: fontWeight.semibold,
    marginBottom: spacing.xs,
  },
  note: {
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  label: {
    textAlign: 'left',
  },
  input: {
    backgroundColor: colors.card,
  },
  divider: {
    marginVertical: spacing.lg,
  },
  keepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.xs,
  },
  keepLabel: {
    flex: 1,
  },
});
