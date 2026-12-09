import React, { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SegmentedButtons, Text } from 'react-native-paper';
import { router } from 'expo-router';
import { HelpSheet, type HelpItem } from '../../src/components/common';
import { SUPPORT_EMAIL } from '../../src/constants/contact';
import { colors, fontWeight, spacing, typography } from '../../src/constants/theme';

type Who = 'teacher' | 'parent';

// Three each, so the sheet keeps its height when the toggle flips. Keep them
// true to the app: only a class's owner can add another teacher, and parents
// are notified of new homework (not attendance).
const ITEMS: Record<Who, HelpItem[]> = {
  teacher: [
    {
      icon: 'google-classroom',
      title: 'Create a class',
      text: 'Sign up as a Teacher, confirm your email, then create your first class.',
    },
    {
      icon: 'account-plus-outline',
      title: 'Add your students',
      text: "Add each student with a parent's email. We email the parent an invite to join.",
    },
    {
      icon: 'clipboard-check-outline',
      title: 'Attendance and homework',
      text: "Mark attendance and assign homework, and parents see it. To share a class, add another teacher's email in its settings.",
    },
  ],
  parent: [
    {
      icon: 'email-outline',
      title: 'Your teacher adds you',
      text: "When your child's teacher adds them to a class, you get an email invite.",
    },
    {
      icon: 'account-check-outline',
      title: 'Sign up with that email',
      text: 'Choose Parent and use the same email the invite went to. Your children show up on their own.',
    },
    {
      icon: 'bell-outline',
      title: 'Stay in the loop',
      text: 'See homework and attendance, and get a notification when new homework is assigned.',
    },
  ],
};

async function contactUs() {
  const url = `mailto:${SUPPORT_EMAIL}?subject=ilmTrack%20for%20our%20school`;
  if (await Linking.canOpenURL(url)) {
    Linking.openURL(url);
  } else {
    Alert.alert('Contact us', `Email us at ${SUPPORT_EMAIL}`);
  }
}

/**
 * How ilmTrack works, for people who haven't signed in yet: a Teacher | Parent
 * toggle with three steps each, a link to the demo video, and a way to ask
 * about setting up a school (organizations are created for people, not
 * self-serve). Opened from the login screen's link, never by itself.
 */
export default function HowItWorksScreen() {
  const [who, setWho] = useState<Who>('teacher');

  return (
    <HelpSheet
      title="How ilmTrack works"
      intro="ilmTrack helps teachers track homework and attendance, and keeps parents in the loop."
      items={ITEMS[who]}
      onDone={() => router.back()}
      controls={
        <SegmentedButtons
          value={who}
          onValueChange={(value) => setWho(value as Who)}
          buttons={[
            { value: 'teacher', label: "I'm a teacher" },
            { value: 'parent', label: "I'm a parent" },
          ]}
          style={styles.toggle}
        />
      }
    >
      <View style={styles.more}>
        <MoreLink
          icon="play-circle-outline"
          label="Watch a 2-minute demo"
          onPress={() => router.push('/(auth)/demo')}
        />
        <MoreLink
          icon="email-outline"
          label="Several teachers? Contact us about your school"
          onPress={contactUs}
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
  toggle: {
    marginBottom: spacing.sm,
  },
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
    flexShrink: 1,
  },
});
