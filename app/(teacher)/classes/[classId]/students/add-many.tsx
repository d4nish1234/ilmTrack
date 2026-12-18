import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Share, StyleSheet, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from 'react-native-paper';
import { router, useLocalSearchParams } from 'expo-router';
import { HelpSheet, type HelpItem } from '../../../../../src/components/common';
import { WEBSITE_URL, displayAddress } from '../../../../../src/config/links';
import { colors, fontWeight, spacing, typography } from '../../../../../src/constants/theme';

function items(className?: string): HelpItem[] {
  const theClass = className ? `“${className}”` : 'this class';
  return [
    {
      icon: 'monitor',
      title: 'Sign in on a computer',
      text: `Go to ${displayAddress(WEBSITE_URL)} with the same account you use here.`,
    },
    {
      icon: 'file-download-outline',
      title: 'Fill in the template',
      text: `Open ${theClass}, click Import students and download the template. One row per student.`,
    },
    {
      icon: 'file-upload-outline',
      title: 'Upload and confirm',
      text: 'We check every row first, then invite each parent, just like adding a student here.',
    },
  ];
}

async function shareLink() {
  try {
    await Share.share({ message: WEBSITE_URL });
  } catch {
    // Closing the share sheet, or no share sheet: nothing to do.
  }
}

/** How long "Copied" shows after Copy link, in ms. */
const COPIED_MS = 2000;

/**
 * Kept to three short rows: the sheet fits its content and can't scroll, so
 * it must fit a small phone. The website explains the details (the columns,
 * the 200-student limit); this only gets the teacher there.
 *
 * How to add a whole class at once: the student import on the ilmTrack
 * website (ilmTrack-admin), which calls this project's importStudents
 * function. Opened from the Add Student sheet's link, never by itself; a
 * pointer, not feature help, so nothing is marked as seen.
 *
 * The phone can't do the import itself, so the link is shared (to email or
 * AirDrop it to a computer) rather than opened here.
 */
export default function AddManyStudentsScreen() {
  const { className } = useLocalSearchParams<{ className?: string }>();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copyLink = async () => {
    try {
      await Clipboard.setStringAsync(WEBSITE_URL);
    } catch {
      return; // Nothing copied, so don't say it was.
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <HelpSheet
      title="Add many students at once"
      intro="Add your whole class from a computer instead of one by one."
      items={items(className)}
      onDone={() => router.back()}
    >
      <View style={styles.more}>
        <MoreLink icon="share-variant-outline" label="Send the link to your computer" onPress={shareLink} />
        <MoreLink
          icon={copied ? 'check' : 'content-copy'}
          label={copied ? 'Link copied' : 'Copy link'}
          onPress={copyLink}
        />
      </View>
    </HelpSheet>
  );
}

function MoreLink({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      hitSlop={4}
    >
      <MaterialCommunityIcons
        name={icon as keyof typeof MaterialCommunityIcons.glyphMap}
        size={20}
        color={colors.primaryDark}
      />
      <Text variant={typography.label} style={styles.linkText}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  more: {
    marginTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  pressed: {
    opacity: 0.6,
  },
  linkText: {
    color: colors.primaryDark,
    fontWeight: fontWeight.bold,
  },
});
