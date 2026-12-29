import React, { useState } from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { Icon, Text, Menu } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useOrganizations } from '../../../src/contexts/OrganizationContext';
import { CardRow, LoadingSpinner, SectionCard } from '../../../src/components/common';
import { colors, spacing, typography } from '../../../src/constants/theme';

/**
 * The organization's tools. A plain list so more can be added as rows.
 * Only reachable by people who administer an organization; the tab is hidden
 * for everyone else.
 */
export default function OrganizationScreen() {
  const { user } = useAuth();
  const { organizations, selectedOrg, selectOrg, loading } = useOrganizations();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  if (loading) return <LoadingSpinner />;

  if (!selectedOrg) {
    return (
      <SafeAreaView style={styles.empty} edges={[]}>
        <Text variant={typography.bodyLarge} style={styles.emptyText}>
          You don’t manage any organization.
        </Text>
      </SafeAreaView>
    );
  }

  const myRole = selectedOrg.members.find((m) => m.userId === user?.uid)?.role;
  const canSwitch = organizations.length > 1;

  const header = (
    <SectionCard>
      <CardRow
        alone
        icon="office-building"
        title={selectedOrg.name}
        detail={myRole === 'owner' ? 'Owner' : 'Admin'}
        right={canSwitch ? <Icon source="swap-horizontal" size={24} color={colors.textSecondary} /> : undefined}
        onPress={canSwitch ? () => setSwitcherOpen(true) : undefined}
      />
    </SectionCard>
  );

  return (
    <SafeAreaView style={styles.container} edges={[]}>
      <ScrollView contentContainerStyle={styles.content}>
        {canSwitch ? (
          <Menu
            visible={switcherOpen}
            onDismiss={() => setSwitcherOpen(false)}
            anchor={header}
            anchorPosition="bottom"
          >
            {organizations.map((org) => (
              <Menu.Item
                key={org.id}
                title={org.name}
                leadingIcon={org.id === selectedOrg.id ? 'check' : undefined}
                onPress={() => {
                  setSwitcherOpen(false);
                  selectOrg(org.id);
                }}
              />
            ))}
          </Menu>
        ) : (
          header
        )}

        <SectionCard>
          {/* Keep these rows in alphabetical order by title. */}
          <CardRow
            alone
            wrap
            icon="google-classroom"
            title="Classes"
            detail="Every class, its students and its teachers"
            onPress={() => router.push('/(teacher)/organization/classes')}
          />
          <CardRow
            wrap
            icon="timer-outline"
            title="Timekeeping"
            detail="Shifts and hours for your teachers"
            onPress={() => router.push('/(teacher)/organization/timekeeping')}
          />
        </SectionCard>

        {canSwitch && (
          <Text variant={typography.caption} style={styles.footerText}>
            Switching organization only changes this tab. Your Classes tab always shows the classes you teach.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    padding: spacing.xl,
  },
  emptyText: {
    color: colors.textSecondary,
    textAlign: 'center',
  },
  footerText: {
    color: colors.textSecondary,
  },
});
