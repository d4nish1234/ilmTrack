import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { IconButton, Menu, Text } from 'react-native-paper';
import { router, Stack, useFocusEffect } from 'expo-router';
import { format } from 'date-fns';
import { getStudentProfile, type StudentProfile } from '../../../../../../src/services/student.service';
import { subscribeToRecentHomeworkAsTeacher } from '../../../../../../src/services/homework.service';
import { subscribeToRecentAttendanceAsTeacher } from '../../../../../../src/services/attendance.service';
import { useAuth } from '../../../../../../src/contexts/AuthContext';
import { useStudentRoute } from '../../../../../../src/hooks/useStudentRoute';
import {
  Button,
  CardNote,
  CardRow,
  FormSection,
  PlainLabel,
  Skeleton,
  StatusLabel,
  headerButtons,
} from '../../../../../../src/components/common';
import { QuranLinkButton } from '../../../../../../src/components/homework/HomeworkCard';
import { EVALUATION_LABELS, type Attendance, type Homework } from '../../../../../../src/types';
import { statusText } from '../../../../../../src/utils/statusText';
import {
  colors,
  fontWeight,
  headerButtonColor,
  radius,
  spacing,
  statusSoftColor,
  statusTextColor,
  typography,
} from '../../../../../../src/constants/theme';

// How many this page shows, and so loads; View All has the rest.
const RECENT_HOMEWORK = 3;
const RECENT_DAYS = 5;

/**
 * A student's page, for the class's teachers, and from the Organization tab
 * for the school's admins: they see the student's classes at the school and
 * can edit the student, but homework and attendance are read-only for them.
 */
export default function StudentDetailScreen() {
  const { classId, studentId } = useStudentRoute();
  // Afresh for another class: nothing of the last one's records stays on screen.
  return <StudentDetails key={`${classId}/${studentId}`} />;
}

function StudentDetails() {
  const { classId, studentId, asOrgAdmin, studentPath } = useStudentRoute();
  const uid = useAuth().user?.uid;
  const [student, setStudent] = useState<StudentProfile | null>(null);
  // Null until loaded, so nothing says "none yet" too early.
  const [homework, setHomework] = useState<Homework[] | null>(null);
  const [attendance, setAttendance] = useState<Attendance[] | null>(null);
  const [recordsFailed, setRecordsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  // A fresh Menu each time it opens.
  const [menuKey, setMenuKey] = useState(0);
  const lastMenuAction = useRef(0);

  // Again on return: Edit Student may have changed them.
  useFocusEffect(
    useCallback(() => {
      let current = true;
      getStudentProfile(studentId, classId, asOrgAdmin)
        .then((found) => {
          if (!current) return;
          setStudent(found);
          setFailed(false);
        })
        .catch((err) => {
          console.error('Error loading the student:', err);
          if (current) setFailed(true);
        })
        .finally(() => {
          if (current) setLoading(false);
        });
      return () => {
        current = false;
      };
    }, [studentId, classId, asOrgAdmin])
  );

  useEffect(() => {
    if (!uid) return;
    const quiet = (err: Error) => {
      setRecordsFailed(true);
      // Refused once the student is removed, while this page is closing.
      if (!err.message?.includes('permissions')) console.error(err);
    };
    const stopHomework = subscribeToRecentHomeworkAsTeacher(studentId, classId, RECENT_HOMEWORK, setHomework, quiet);
    const stopAttendance = subscribeToRecentAttendanceAsTeacher(studentId, classId, RECENT_DAYS, setAttendance, quiet);
    return () => {
      stopHomework();
      stopAttendance();
    };
  }, [studentId, classId, uid]);

  if (!student && !loading) {
    return (
      <View style={styles.center}>
        <Text>{failed ? "Couldn't load this student. Please go back and try again." : 'Student not found'}</Text>
      </View>
    );
  }

  const MENU_DEBOUNCE_MS = 300;
  const openMenu = () => {
    // A tap that closed the menu also lands on its button.
    if (Date.now() - lastMenuAction.current < MENU_DEBOUNCE_MS) return;
    setMenuKey((k) => k + 1);
    setMenuVisible(true);
  };
  const closeMenu = () => {
    lastMenuAction.current = Date.now();
    setMenuVisible(false);
  };

  const recentDays = attendance && [...attendance].reverse();

  return (
    <>
      <Stack.Screen
        options={{
          title: student ? `${student.firstName} ${student.lastName}` : '',
          ...headerButtons({
            right: () => student && (
              <Menu
                key={menuKey}
                visible={menuVisible}
                onDismiss={closeMenu}
                anchor={
                  <IconButton
                    icon="dots-vertical"
                    accessibilityLabel="Student options"
                    iconColor={headerButtonColor}
                    size={24}
                    onPress={openMenu}
                    style={styles.menuButton}
                  />
                }
              >
                <Menu.Item
                  title="Edit Student"
                  leadingIcon="pencil"
                  onPress={() => {
                    closeMenu();
                    router.push(`${studentPath}/edit`);
                  }}
                />
              </Menu>
            ),
          }),
        }}
      />

      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        {!asOrgAdmin && (
          <View style={styles.actions}>
            <Button
              icon="clipboard-check"
              style={styles.action}
              onPress={() => router.push({ pathname: '/(teacher)/classes/add-attendance', params: { classId, studentId } })}
            >
              Add Attendance
            </Button>
            <Button
              icon="book"
              style={styles.action}
              onPress={() => router.push({ pathname: '/(teacher)/classes/add-homework', params: { classId, studentId } })}
            >
              Add Homework
            </Button>
          </View>
        )}

        {(student ? student.classes : asOrgAdmin) && (
          <FormSection title="Classes">
            {!student && <CardRow title={null} detail={null} />}
            {student?.classes?.map((cls) => (
              <CardRow
                key={cls.id}
                title={cls.name}
                detail={cls.teacherName}
                right={cls.id === classId ? <PlainLabel>Viewing</PlainLabel> : undefined}
                onPress={cls.id === classId ? undefined : () => router.setParams({ classId: cls.id })}
              />
            ))}
          </FormSection>
        )}

        <FormSection
          title="Homework"
          action={homework?.length ? { label: 'View All', onPress: () => router.push(`${studentPath}/homework`) } : undefined}
        >
          {!homework &&
            (recordsFailed ? (
              <CardNote>{"Couldn't load homework"}</CardNote>
            ) : (
              [0, 1].map((i) => <CardRow key={i} title={null} detail={null} />)
            ))}
          {homework?.length === 0 && <CardNote>No homework assigned yet</CardNote>}
          {homework?.map((hw) => (
            <CardRow
              key={hw.id}
              title={hw.title}
              detail={hw.createdAt ? format(hw.createdAt.toDate(), 'MMM d') : 'Just now'}
              right={
                <>
                  <QuranLinkButton title={hw.title} />
                  {hw.status === 'assigned' && !asOrgAdmin ? (
                    <Button
                      mode="outlined"
                      onPress={() =>
                        router.push({ pathname: '/(teacher)/classes/evaluate-homework', params: { classId, studentId } })
                      }
                    >
                      Evaluate
                    </Button>
                  ) : (
                    <StatusLabel status={hw.status}>
                      {hw.status === 'completed' && hw.evaluation
                        ? `${EVALUATION_LABELS[hw.evaluation]}, ${hw.evaluation} of 5`
                        : undefined}
                    </StatusLabel>
                  )}
                </>
              }
            />
          ))}
        </FormSection>

        <FormSection
          title="Attendance"
          action={attendance?.length ? { label: 'View All', onPress: () => router.push(`${studentPath}/attendance`) } : undefined}
        >
          {!recentDays ? (
            recordsFailed ? (
              <CardNote>{"Couldn't load attendance"}</CardNote>
            ) : (
              <View style={styles.daysLoading}>
                <Skeleton width="100%" height={52} />
              </View>
            )
          ) : recentDays.length === 0 ? (
            <CardNote>No attendance records yet</CardNote>
          ) : (
            <View style={styles.days}>
              {recentDays.map((record) => (
                <View
                  key={record.id}
                  accessible
                  style={[styles.day, { backgroundColor: statusSoftColor(record.status) }]}
                >
                  <Text variant={typography.caption} numberOfLines={1}>
                    {record.date ? format(record.date.toDate(), 'MMM d') : 'Today'}
                  </Text>
                  <Text
                    variant={typography.caption}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[styles.dayStatus, { color: statusTextColor(record.status) }]}
                  >
                    {statusText(record.status)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </FormSection>

        <FormSection title="Parents">
          {!student && <CardRow title={null} detail={null} />}
          {student?.parents.map((parent) => (
            <CardRow
              key={parent.email}
              title={`${parent.firstName} ${parent.lastName}`}
              detail={parent.email}
              right={<StatusLabel status={parent.inviteStatus} />}
            />
          ))}
        </FormSection>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  menuButton: {
    margin: 0,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  action: {
    flex: 1,
    marginVertical: 0,
  },
  days: {
    flexDirection: 'row',
    gap: 6,
    paddingBottom: spacing.md,
  },
  daysLoading: {
    paddingBottom: spacing.md,
  },
  // A fifth each, however many there are.
  day: {
    flexBasis: 0,
    flexGrow: 1,
    maxWidth: '20%',
    alignItems: 'center',
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: 2,
  },
  dayStatus: {
    fontWeight: fontWeight.semibold,
    marginTop: 2,
  },
});
