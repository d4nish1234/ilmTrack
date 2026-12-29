import React, { useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { IconButton, Menu } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { headerButtonColor } from '../../constants/theme';

interface HeaderMenuProps {
  /** For screen readers: "Student options". */
  label: string;
  items: { title: string; icon: string; onPress: () => void }[];
}

const DEBOUNCE_MS = 300;
/** From the status bar to just under the button, on both platforms. */
const BELOW_BUTTON = 48;

/**
 * The ⋮ in a screen's header, for headerButtons' `right`. The menu is placed
 * by hand, under the button at the right edge: Paper would measure the button,
 * but inside the native header that sometimes answers 0, which put the menu
 * over the clock.
 */
export function HeaderMenu({ label, items }: HeaderMenuProps) {
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [visible, setVisible] = useState(false);
  // A fresh Menu each time: Paper's doesn't always open a second time.
  const [menuKey, setMenuKey] = useState(0);
  const lastClosed = useRef(0);

  const open = () => {
    // A tap that closed the menu also lands on its button.
    if (Date.now() - lastClosed.current < DEBOUNCE_MS) return;
    setMenuKey((k) => k + 1);
    setVisible(true);
  };
  const close = () => {
    lastClosed.current = Date.now();
    setVisible(false);
  };

  return (
    <>
      <IconButton
        icon="dots-vertical"
        accessibilityLabel={label}
        iconColor={headerButtonColor}
        size={24}
        onPress={open}
        style={{ margin: 0 }}
      />
      <Menu key={menuKey} visible={visible} onDismiss={close} anchor={{ x: width, y: top + BELOW_BUTTON }}>
        {items.map((item) => (
          <Menu.Item
            key={item.title}
            title={item.title}
            leadingIcon={item.icon}
            onPress={() => {
              setVisible(false);
              item.onPress();
            }}
          />
        ))}
      </Menu>
    </>
  );
}
