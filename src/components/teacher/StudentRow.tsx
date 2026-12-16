import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Badge, Chip, IconButton, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Tappable } from '../common';
import { Student, AttendanceStatus } from '../../types';
import { colors, fontSize, fontWeight, radius, spacing, statusColor, typography } from '../../constants/theme';

/** Width of the Clear / Absent / Present panel the card slides over to show. */
const PANEL_WIDTH = 216;
const SLIDE_MS = 220;

/** Size of the round action buttons: the smallest comfortable touch target. */
const ACTION_SIZE = 44;

type PanelChoice = 'present' | 'absent' | null;

interface StudentRowProps {
  student: Student;
  status: AttendanceStatus | null;
  /** Homework waiting to be evaluated. The Evaluate button shows only above 0. */
  pendingCount: number;
  /** Whether the attendance panel is showing. The list keeps one open at a time. */
  open: boolean;
  /**
   * An attendance save for this student is still running. Attendance waits
   * for it: two saves at once could each find no record and create one each.
   */
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onPress: () => void;
  onEvaluate: () => void;
  onNewHomework: () => void;
  /** Present, Absent, or null to clear today's mark. */
  onSetAttendance: (status: PanelChoice) => void;
}

export function attendanceLabel(status: AttendanceStatus | null): string {
  switch (status) {
    case 'present':
      return 'Present';
    case 'absent':
      return 'Absent';
    case 'late':
      return 'Late';
    case 'excused':
      return 'Excused';
    default:
      return 'Not marked';
  }
}

/**
 * A student on the Classes screen. Buttons, not swipes: Evaluate (only when
 * homework is waiting, with the count), New homework, and Attendance, which
 * slides the card left to show Clear, Absent and Present. Swiping was dropped
 * because on Android a vertical scroll kept opening rows sideways.
 */
export function StudentRow({
  student,
  status,
  pendingCount,
  open,
  busy,
  onOpenChange,
  onPress,
  onEvaluate,
  onNewHomework,
  onSetAttendance,
}: StudentRowProps) {
  const offset = useSharedValue(0);

  useEffect(() => {
    offset.value = withTiming(open ? -PANEL_WIDTH : 0, { duration: SLIDE_MS });
  }, [open, offset]);

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));
  // Hidden outright while closed: otherwise it shows through the card's
  // rounded corners, and through the card while Tappable fades it on press.
  const panelStyle = useAnimatedStyle(() => ({
    opacity: offset.value < 0 ? 1 : 0,
  }));

  const label = attendanceLabel(status);
  const name = student.firstName;

  const panelButton = (
    choice: PanelChoice,
    text: string,
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'],
    backgroundColor: string,
    disabled = false
  ) => (
    <Tappable
      style={[styles.panelButton, { backgroundColor }, disabled && styles.panelButtonDisabled]}
      onPress={() => onSetAttendance(choice)}
      disabled={disabled || !open || busy}
      accessibilityLabel={choice ? `Mark ${name} ${choice}` : `Clear ${name}'s attendance`}
    >
      <MaterialCommunityIcons name={icon} size={22} color={colors.onPrimary} />
      <Text style={styles.panelText}>{text}</Text>
    </Tappable>
  );

  return (
    <View style={styles.row}>
      <Animated.View
        style={[styles.panel, panelStyle]}
        pointerEvents={open ? 'auto' : 'none'}
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      >
        {panelButton(null, 'Clear', 'restore', colors.textSecondary, status === null)}
        {panelButton('absent', 'Absent', 'close', colors.danger)}
        {panelButton('present', 'Present', 'check', colors.success)}
      </Animated.View>

      {/* The name and the buttons are siblings, not one tappable card with
          buttons inside: an accessible parent hides its children from
          VoiceOver, so the buttons would be unreachable. */}
      <Animated.View style={[styles.card, cardStyle]}>
        <Tappable
          style={styles.info}
          // While the panel is open a tap on the card closes it, like tapping
          // outside, rather than leaving for the student's page.
          onPress={open ? () => onOpenChange(false) : onPress}
          accessibilityLabel={open ? 'Close attendance' : `${student.lastName}, ${student.firstName}, ${label}`}
        >
          {/* The chevron says the name opens the student's page, now that the
              buttons beside it draw the eye. Next to the name, not at the
              row's edge, so it doesn't read as a fourth button. */}
          <View style={styles.nameRow}>
            <Text variant={typography.h4} style={styles.name} numberOfLines={1}>
              {student.lastName}, {student.firstName}
            </Text>
            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textSecondary} />
          </View>
          <Chip
            compact
            style={[styles.chip, { backgroundColor: statusColor(status) }]}
            textStyle={styles.chipText}
          >
            {label}
          </Chip>
        </Tappable>

        <View style={styles.actions}>
          {pendingCount > 0 && (
            <View>
              <IconButton
                icon="clipboard-check-outline"
                mode="outlined"
                iconColor={colors.primary}
                size={20}
                style={styles.action}
                onPress={onEvaluate}
                accessibilityLabel={`Evaluate ${name}'s homework, ${pendingCount} waiting`}
              />
              {/* Lets a tap on the badge reach the button, and stays out of
                  the screen reader's way (the label already says the count). */}
              <View
                style={styles.badgeHolder}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Badge size={18} style={styles.badge}>
                  {pendingCount > 99 ? '99+' : pendingCount}
                </Badge>
              </View>
            </View>
          )}
          <IconButton
            icon="pencil-plus-outline"
            mode="outlined"
            iconColor={colors.primary}
            size={20}
            style={styles.action}
            onPress={onNewHomework}
            accessibilityLabel={`New homework for ${name}`}
          />
          <IconButton
            icon="calendar-check"
            mode="contained"
            containerColor={colors.primary}
            iconColor={colors.onPrimary}
            size={20}
            style={[styles.action, styles.actionFilled]}
            onPress={() => onOpenChange(!open)}
            disabled={busy}
            accessibilityLabel={`Attendance for ${name}, ${label}`}
            accessibilityState={{ expanded: open, disabled: busy }}
          />
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    marginBottom: spacing.md,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surface,
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: PANEL_WIDTH,
    flexDirection: 'row',
  },
  panelButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  // Clear with nothing to clear. Tappable doesn't dim on its own.
  panelButtonDisabled: {
    opacity: 0.5,
  },
  panelText: {
    color: colors.onPrimary,
    fontSize: fontSize.sm,
    fontWeight: fontWeight.semibold,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingRight: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  info: {
    flex: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: spacing.xs,
    paddingVertical: spacing.md,
    paddingLeft: spacing.lg,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // Lets a long name shrink and truncate instead of pushing the chevron out.
    maxWidth: '100%',
  },
  name: {
    flexShrink: 1,
    fontWeight: fontWeight.semibold,
  },
  chip: {
    borderRadius: radius.sm,
  },
  chipText: {
    color: colors.onPrimary,
    fontSize: fontSize.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  action: {
    width: ACTION_SIZE,
    height: ACTION_SIZE,
    borderRadius: ACTION_SIZE / 2,
    margin: 0,
    borderColor: colors.border,
  },
  actionFilled: {
    borderColor: colors.primary,
  },
  badgeHolder: {
    position: 'absolute',
    top: -4,
    right: -4,
  },
  badge: {
    backgroundColor: colors.warning,
    color: colors.onPrimary,
    fontWeight: fontWeight.bold,
  },
});
