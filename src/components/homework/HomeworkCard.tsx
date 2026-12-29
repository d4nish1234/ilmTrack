import React, { ReactNode } from 'react';
import { Linking, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Card, Icon, IconButton, Text } from 'react-native-paper';
import * as WebBrowser from 'expo-web-browser';
import { format } from 'date-fns';
import type { Homework, HomeworkEvaluation } from '../../types';
import { EVALUATION_LABELS } from '../../types';
import { quranLinkForTitle } from '../../utils/quranLink';
import { logEvent } from '../../services/event.service';
import { StatusLabel } from '../common';
import { colors, fontWeight, spacing, typography } from '../../constants/theme';

interface HomeworkCardProps {
  homework: Homework;
  /** Shown before the date: the child's name, where a list mixes children. */
  studentName?: string;
  /** Rightmost in the top row, after the book: the ⋮ menu, where there is one. */
  menu?: ReactNode;
  /** The status chip. Off where every item is still pending (Evaluate). */
  showStatus?: boolean;
  /** Description, due date, notes and the evaluation. Off in short "recent" lists, which show the stars alone. */
  showDetails?: boolean;
  /** The same layout without the card: a row in Rows, on a plain page. */
  plain?: boolean;
  /** At the right of the status chip: Evaluate. */
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Anything below, such as Evaluate's stars and buttons. */
  children?: ReactNode;
}

/**
 * One homework, laid out the same on every screen that lists homework (a card
 * in a history, `plain` on student details and a parent's Home):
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
  plain = false,
  action,
  style,
  children,
}: HomeworkCardProps) {
  const date = homework.createdAt ? format(homework.createdAt.toDate(), 'MMM d, yyyy') : 'Just now';
  const meta = studentName ? `${studentName} · ${date}` : date;

  const body = (
    <>
      <View style={styles.top}>
        <View style={styles.titleBlock}>
          {/* Under a section's title, regular like any Row's, so the section's stands out. */}
          <Text variant={plain ? typography.bodyLarge : typography.h4} style={!plain && styles.title}>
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

      {showStatus || action || (showDetails && homework.dueDate) ? (
        <View style={styles.statusRow}>
          {showStatus && <StatusLabel status={homework.status} />}
          {showDetails && homework.dueDate && (
            <Text variant={typography.caption} style={styles.meta}>
              Due: {format(homework.dueDate.toDate(), 'MMM d, yyyy')}
            </Text>
          )}
          {!showDetails && homework.evaluation && <SmallStars rating={homework.evaluation} />}
          {action && <View style={styles.action}>{action}</View>}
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

  if (plain) return <View style={[styles.content, styles.plain, style]}>{body}</View>;
  return (
    <Card mode="outlined" style={[styles.card, style]}>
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

/** What a screen reader says for one star to tap: "4 out of 5 stars, Great Work". */
export const starLabel = (star: HomeworkEvaluation, rating: number | null | undefined) => ({
  accessibilityRole: 'radio' as const,
  accessibilityLabel: `${star} out of 5 stars, ${EVALUATION_LABELS[star]}`,
  'aria-checked': star === rating,
});

/** The stars beside the status chip, where there's no room for their label. */
function SmallStars({ rating }: { rating: HomeworkEvaluation }) {
  return (
    <View style={styles.stars} accessible accessibilityLabel={`${rating} out of 5 stars, ${EVALUATION_LABELS[rating]}`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Icon
          key={star}
          source={star <= rating ? 'star' : 'star-outline'}
          color={star <= rating ? colors.star : colors.disabled}
          size={20}
        />
      ))}
    </View>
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
  plain: {
    paddingVertical: spacing.md,
  },
  action: {
    marginLeft: 'auto',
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
