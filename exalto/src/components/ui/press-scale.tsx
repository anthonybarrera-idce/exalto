import { type ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';

import { EASE_OUT } from '@/components/ui/transitions';
import { select, tap } from '@/lib/haptics';

/**
 * A button that shrinks under the finger (feedback on press-in, commit on release) and can play a short
 * haptic when pressed. Pass `pop` (the current on/off state, e.g. liked) to bounce once when a press turns it on.
 * With Reduce Motion on, it dims instead of shrinking and doesn't bounce.
 */
export function PressScale({
  children,
  style,
  scaleTo = 0.88,
  haptic,
  pop,
  onPress,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  /** Styles the part that scales (background, padding), not the touch area. */
  style?: StyleProp<ViewStyle>;
  /** How small it gets while pressed: ~0.88 for icons, ~0.96 for wide pills. */
  scaleTo?: number;
  /** Feedback on press. Leave it out when the action already gives its own (e.g. a like). */
  haptic?: 'tap' | 'select';
  /** Current on/off state; a press while it's off bounces the button. */
  pop?: boolean;
}) {
  const reduced = useReducedMotion();
  const scale = useSharedValue(1);
  const dim = useSharedValue(1);

  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }], opacity: dim.get() }));

  return (
    <Pressable
      {...rest}
      onPressIn={(e) => {
        if (reduced) dim.set(withTiming(0.6, { duration: 100 }));
        else scale.set(withTiming(scaleTo, { duration: 110, easing: EASE_OUT }));
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        if (reduced) dim.set(withTiming(1, { duration: 150 }));
        else scale.set(withSpring(1, { duration: 300, dampingRatio: 1 }));
        rest.onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic === 'tap') tap();
        else if (haptic === 'select') select();
        // Turning on (e.g. liking): bounce right away, in the same frame as the press.
        if (pop === false && !reduced) {
          scale.set(withSequence(withTiming(1.25, { duration: 120, easing: EASE_OUT }), withSpring(1, { duration: 380, dampingRatio: 0.45 })));
        }
        onPress?.(e);
      }}>
      <Animated.View style={[style, animated]}>{children}</Animated.View>
    </Pressable>
  );
}
