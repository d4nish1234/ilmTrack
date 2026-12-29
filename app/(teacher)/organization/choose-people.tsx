import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Text } from 'react-native-paper';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, PickRow, SearchList, SheetFooter } from '../../../src/components/common';
import { peoplePickerRequest } from '../../../src/components/timekeeping/peoplePicker';
import { personText, pickResult, type PickablePerson } from '../../../src/utils/peoplePicker';
import { colors, spacing, typography } from '../../../src/constants/theme';

/**
 * Choose People, shared by every screen that picks people (opened with
 * openPeoplePicker): a SearchList with tick boxes, Select All (of the people the
 * search shows), and Continue to hand the choice back. Back discards changes. The tab bar is hidden here
 * ((teacher)/_layout.tsx) so Continue sits at the bottom.
 */
export default function ChoosePeopleScreen() {
  // Read once: the list and the starting ticks come from the screen that opened this.
  const [request] = useState(peoplePickerRequest);
  const people = [...(request?.people ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const [ticked, setTicked] = useState<Set<string>>(
    () => new Set(request?.chosen ?? request?.people.map((p) => p.uid) ?? [])
  );
  const tickedCount = people.filter((p) => ticked.has(p.uid)).length;
  const allTicked = people.length > 0 && tickedCount === people.length;
  const setAll = (some: PickablePerson[], on: boolean) =>
    setTicked((current) => {
      const next = new Set(current);
      some.forEach((p) => (on ? next.add(p.uid) : next.delete(p.uid)));
      return next;
    });

  const toggle = (uid: string) =>
    setTicked((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });

  const done = () => {
    if (!request) return;
    request.onDone(pickResult(people, ticked, request.everyoneOption));
    router.back();
  };

  // Select All / Clear act on the people the search shows, so typing a name
  // and tapping it ticks just the matches.
  const header = (shown: PickablePerson[], searching: boolean) => {
    const allShownTicked = shown.length > 0 && shown.every((p) => ticked.has(p.uid));
    return (
      <View style={styles.header}>
        <Text variant={typography.h5} style={styles.count}>
          {allTicked ? `Everyone · ${people.length}` : `${tickedCount} of ${people.length} chosen`}
        </Text>
        {shown.length > 1 && (
          <Button mode="text" onPress={() => setAll(shown, !allShownTicked)}>
            {allShownTicked ? (searching ? 'Clear These' : 'Clear') : searching ? 'Select These' : 'Select All'}
          </Button>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <KeyboardAvoidingView style={styles.keyboard} behavior="padding" automaticOffset>
        <SearchList
          keyboardHandled
          items={people}
          keyOf={(p) => p.uid}
          textOf={personText}
          placeholder="Search by name or email..."
          header={header}
          empty="No one to choose yet. People appear here once they teach one of the organization's classes."
          renderItem={(p) => (
            <PickRow
              pick="many"
              title={p.name}
              detail={p.email}
              selected={ticked.has(p.uid)}
              onPress={() => toggle(p.uid)}
            />
          )}
        />
        <SheetFooter>
          <Button onPress={done} disabled={!request || tickedCount === 0}>
            {tickedCount === 0 ? 'Choose at least one person' : 'Continue'}
          </Button>
        </SheetFooter>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    minHeight: 52,
  },
  count: {
    color: colors.textSecondary,
  },
  keyboard: {
    flex: 1,
  },
});
