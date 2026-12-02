import { useEffect, useState } from 'react';
import { useTheme } from 'react-native-paper';

// How long Paper's floating label takes to move up when a field is focused
// (BLUR_ANIMATION_DURATION in react-native-paper's TextInput, scaled by the
// theme's animation.scale).
const LABEL_MOVE_MS = 180;

/**
 * Hint text for a Paper TextInput that has both a `label` and a `placeholder`.
 *
 * Paper shows the placeholder 50ms after focus, while the label is still
 * moving up, so the hint appears inside the field before the animation has
 * finished. This holds the placeholder back until the label is out of the way.
 *
 * Spread the result into the TextInput. If the field has its own onFocus /
 * onBlur, call these as well.
 */
export function usePlaceholderAfterLabel(placeholder?: string) {
  const { animation } = useTheme();
  const [focused, setFocused] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!focused || !placeholder) return;
    const timer = setTimeout(() => setReady(true), LABEL_MOVE_MS * animation.scale);
    return () => clearTimeout(timer);
  }, [focused, placeholder, animation.scale]);

  return {
    placeholder: focused && ready ? placeholder : undefined,
    onFocus: () => setFocused(true),
    onBlur: () => {
      setFocused(false);
      setReady(false);
    },
  };
}
