import React, { ReactNode } from 'react';
import { Linking, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Card, Chip, IconButton, Text } from 'react-native-paper';
import * as WebBrowser from 'expo-web-browser';
import { format } from 'date-fns';
import type { Homework, HomeworkEvaluation } from '../../types';
import { EVALUATION_LABELS } from '../../types';
import { quranLinkForTitle } from '../../utils/quranLink';
import { logEvent } from '../../services/event.service';
import { colors, fontWeight, spacing, statusColor, typography } from '../../constants/theme';

interface HomeworkCardProps {
  homework: Homework;
  /** Shown before the date: the child's name, where a list mixes children. */
  studentName?: string;
  /** Rightmost in the top row, after the book: the ⋮ menu, where there is one. */
  menu?: ReactNode;
  /** The status chip. Off where every item is still pending (Evaluate). */
  showStatus?: boolean;
  /** Description, due date, notes and the evaluation. Off in short "recent" lists. */
  showDetails?: boolean;
  /** 'card' is a card of its own; 'row' is one row of a section card. */
  variant?: 'card' | 'row';
  style?: StyleProp<ViewStyle>;
  /** Anything below, such as Evaluate's stars and buttons. */
  children?: ReactNode;
}

/**
 * One homework, laid out the same on every screen that lists homework:
 * title and date on the left, the Quran book (Quran Mode homework only) then
 * the ⋮ menu on the right, and the status chip underneath. Change the layout
 * here, not in a screen, so teachers always find the book in the same place.
 */
export function HomeworkCard({
  homework,
  studentName,
  menu,
  showStatus = true,
  showDetails = true,
  variant = 'card',
  style,
  children,
}: HomeworkCardProps) {
  const date = homework.createdAt ? format(homework.createdAt.toDate(), 'MMM d, yyyy') : 'Just now';
  const meta = studentName ? `${studentName} · ${date}` : date;

  const body = (
    <>
      <View style={styles.top}>
        <View style={styles.titleBlock}>
          <Text variant={typography.h4} style={styles.title}>
            {homework.title}
          </Text>
          <Text variant={typography.caption} style={styles.meta}>
            {meta}
          </Text>
        </View>
        <QuranLinkButton title={homework.title} />
        {menu}
      </View>

      {showDetails && homework.description ? (
        <Text variant={typography.body}>{homework.description}</Text>
      ) : null}

      {showStatus || (showDetails && homework.dueDate) ? (
        <View style={styles.statusRow}>
          {showStatus && (
            <Chip
              compact
              style={{ backgroundColor: statusColor(homework.status) }}
              textStyle={styles.chipText}
            >
              {homework.status}
            </Chip>
          )}
          {showDetails && homework.dueDate && (
            <Text variant={typography.caption} style={styles.meta}>
              Due: {format(homework.dueDate.toDate(), 'MMM d, yyyy')}
            </Text>
          )}
        </View>
      ) : null}

      {showDetails && homework.notes ? (
        <Text variant={typography.caption} style={styles.italic}>
          Note: {homework.notes}
        </Text>
      ) : null}

      {showDetails && homework.evaluation ? (
        <View style={styles.evaluation}>
          <EvaluationStars rating={homework.evaluation} />
          {homework.evaluationNotes ? (
            <Text variant={typography.caption} style={styles.italic}>
              {homework.evaluationNotes}
            </Text>
          ) : null}
        </View>
      ) : null}

      {children}
    </>
  );

  if (variant === 'row') {
    return <View style={[styles.row, style]}>{body}</View>;
  }
  return (
    <Card style={[styles.card, style]}>
      <Card.Content style={styles.content}>{body}</Card.Content>
    </Card>
  );
}

/** True from a book tap until its browser sheet closes. */
let browserOpening = false;

/**
 * The book icon: opens a Quran Mode homework's first ayah on QURAN_SITE
 * (utils/quranLink.ts) in an in-app browser sheet (Safari's on iPhone, a
 * Chrome tab on Android), so the teacher taps Done and is back where they
 * were. Nothing for other homework.
 */
export function QuranLinkButton({ title }: { title: string }) {
  const link = quranLinkForTitle(title);
  if (!link) return null;

  const open = async () => {
    // A second tap while the sheet is still opening would fail and fall
    // through to the outside browser.
    if (browserOpening) return;
    browserOpening = true;
    logEvent('quran_link_opened');
    try {
      await WebBrowser.openBrowserAsync(link.url, {
        controlsColor: colors.primary,
        toolbarColor: colors.card,
      });
    } catch {
      // No in-app browser on this phone: hand the link to the phone instead.
      Linking.openURL(link.url).catch(() => {});
    } finally {
      browserOpening = false;
    }
  };

  return (
    <IconButton
      icon="book-open-variant"
      mode="contained"
      containerColor={colors.primarySoft}
      iconColor={colors.primary}
      size={22}
      style={styles.iconButton}
      onPress={open}
      accessibilityLabel={`Open ${link.surahName} ${link.surah}:${link.ayah} in the Quran`}
    />
  );
}

/** A given evaluation: five small stars and the friendly label. */
function EvaluationStars({ rating }: { rating: HomeworkEvaluation }) {
  return (
    <View style={styles.starsBlock}>
      <View
        style={styles.stars}
        accessible
        accessibilityLabel={`${rating} out of 5 stars, ${EVALUATION_LABELS[rating]}`}
      >
        {[1, 2, 3, 4, 5].map((star) => (
          <IconButton
            key={star}
            icon={star <= rating ? 'star' : 'star-outline'}
            iconColor={star <= rating ? colors.star : colors.disabled}
            size={18}
            style={styles.star}
          />
        ))}
      </View>
      <Text variant={typography.caption} style={styles.starLabel}>
        {EVALUATION_LABELS[rating]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
  },
  content: {
    gap: spacing.md,
  },
  row: {
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontWeight: fontWeight.semibold,
  },
  meta: {
    color: colors.textSecondary,
    marginTop: 2,
  },
  // A 44pt circle, the smallest comfortable touch target.
  iconButton: {
    margin: 0,
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  chipText: {
    color: colors.onPrimary,
  },
  italic: {
    color: colors.textSecondary,
    fontStyle: 'italic',
  },
  evaluation: {
    gap: spacing.xs,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  starsBlock: {
    alignItems: 'flex-start',
  },
  stars: {
    flexDirection: 'row',
  },
  star: {
    margin: 0,
  },
  starLabel: {
    color: colors.textSecondary,
    fontWeight: fontWeight.medium,
  },
});
