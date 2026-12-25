import React from 'react';
import { StyleSheet, type DimensionValue } from 'react-native';
import Animated from 'react-native-reanimated';
import { colors, radius } from '../../constants/theme';

interface SkeletonProps {
  width: DimensionValue;
  height?: number;
}

/**
 * A grey bar, gently pulsing, where text is still loading. For rows, use
 * CardRow with a null title: it keeps the row's height, so nothing jumps.
 */
export function Skeleton({ width, height = 14 }: SkeletonProps) {
  return <Animated.View accessible accessibilityLabel="Loading" style={[styles.bar, { width, height }]} />;
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.border,
    borderRadius: radius.sm,
    animationName: { from: { opacity: 1 }, to: { opacity: 0.4 } },
    animationDuration: '800ms',
    animationIterationCount: 'infinite',
    animationDirection: 'alternate',
  },
});
