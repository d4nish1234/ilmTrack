import React, { type ReactNode } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';
import { Text, IconButton } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../common';
import { colors, fontWeight, headerButtonColor, spacing, typography } from '../../constants/theme';

interface ReportPreviewProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** The class or school it's about, under the title. */
  name: string;
  dateRange: string;
  onExportPdf: () => void;
  pdfLoading: boolean;
  /** Nothing in it to export. */
  empty: boolean;
  children: ReactNode;
}

/**
 * A report before it's exported, full screen: the app's blue header with the
 * report's title and whose it is, its dates, the report, then Close and Export PDF.
 */
export function ReportPreview({ visible, onClose, title, name, dateRange, onExportPdf, pdfLoading, empty, children }: ReportPreviewProps) {
  const insets = useSafeAreaInsets();
  return (
    // Behind the system bars on Android too, so the header fills the top as it does elsewhere.
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={styles.container}>
        <View style={[styles.header, { paddingTop: insets.top }]}>
          <View style={styles.headerText}>
            <Text variant={typography.h4} style={styles.title} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
            <Text variant={typography.caption} style={styles.name} numberOfLines={1}>
              {name}
            </Text>
          </View>
          <IconButton
            icon="close"
            iconColor={headerButtonColor}
            size={24}
            onPress={onClose}
            style={styles.close}
            accessibilityLabel="Close"
          />
        </View>
        <Text variant={typography.caption} style={styles.dates}>
          {dateRange}
        </Text>

        {children}

        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
          <Button mode="outlined" onPress={onClose} style={styles.bottomButton}>
            Close
          </Button>
          <Button
            mode="contained"
            onPress={onExportPdf}
            disabled={pdfLoading || empty}
            loading={pdfLoading}
            style={styles.bottomButton}
            icon={pdfLoading ? undefined : 'file-pdf-box'}
          >
            {pdfLoading ? 'Generating...' : 'Export PDF'}
          </Button>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    backgroundColor: colors.brand,
  },
  // Where each platform puts its titles: in the middle on iOS (with room for
  // the X on both sides), at the left on Android.
  headerText: {
    minHeight: 56,
    justifyContent: 'center',
    alignItems: Platform.OS === 'ios' ? 'center' : 'flex-start',
    paddingLeft: Platform.OS === 'ios' ? 56 : spacing.lg,
    paddingRight: 56,
  },
  title: {
    color: colors.onPrimary,
    fontWeight: fontWeight.semibold,
  },
  name: {
    color: colors.onPrimary,
  },
  close: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.sm,
    margin: 0,
  },
  dates: {
    color: colors.textSecondary,
    textAlign: Platform.OS === 'ios' ? 'center' : 'left',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  bottomBar: {
    flexDirection: 'row',
    padding: spacing.lg,
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bottomButton: {
    flex: 1,
  },
});
