import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Modal, Portal } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { colors, radius, spacing } from '../../constants/theme';

interface FormPopupProps {
  visible: boolean;
  onDismiss: () => void;
  /** False: only its own buttons close it, not a tap outside or Android's back. */
  dismissable?: boolean;
  /** The buttons (and a field that belongs with them): always in view, below what scrolls. */
  footer: React.ReactNode;
  children: React.ReactNode;
}

/**
 * A pop-up with something to type in. Paper's Modal centres itself on the
 * whole screen, so the keyboard covers its buttons; this one centres in the
 * space above the keyboard, and when that's too short for everything the
 * content scrolls while the buttons stay put. Use it for every pop-up with a
 * text field, never Paper's Modal directly.
 */
export function FormPopup({ visible, onDismiss, dismissable = true, footer, children }: FormPopupProps) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        dismissable={dismissable}
        style={{ marginBottom: Math.max(insets.bottom, keyboardHeight) }}
        contentContainerStyle={styles.card}
      >
        <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled" alwaysBounceVertical={false}>
          {children}
        </ScrollView>
        <View style={styles.footer}>{footer}</View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    margin: 20,
    padding: spacing.xl,
    borderRadius: radius.lg,
    flexShrink: 1,
  },
  // As tall as its content, less when there isn't room.
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  // So a field's label up here doesn't touch text cut off by the scroll.
  footer: {
    paddingTop: spacing.sm,
  },
});
