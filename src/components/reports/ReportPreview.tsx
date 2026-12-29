import React, { type ReactNode } from 'react';
import { StyleSheet, View, Modal } from 'react-native';
import { Text, IconButton } from 'react-native-paper';
import { Button } from '../common';
import { colors, fontWeight, spacing, typography } from '../../constants/theme';

interface ReportPreviewProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  dateRange: string;
  onExportPdf: () => void;
  pdfLoading: boolean;
  /** Nothing in it to export. */
  empty: boolean;
  children: ReactNode;
}

/** A report before it's exported, full screen: its name and dates, the report, then Close and Export PDF. */
export function ReportPreview({ visible, onClose, title, dateRange, onExportPdf, pdfLoading, empty, children }: ReportPreviewProps) {
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text variant={typography.h4} style={styles.title}>
              {title}
            </Text>
            <Text variant={typography.caption} style={styles.subtitle}>
              {dateRange}
            </Text>
          </View>
          <IconButton icon="close" size={24} onPress={onClose} accessibilityLabel="Close" />
        </View>

        {children}

        <View style={styles.bottomBar}>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: 48,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontWeight: fontWeight.semibold,
  },
  subtitle: {
    color: colors.textSecondary,
    marginTop: 2,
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
