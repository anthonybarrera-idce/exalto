import { useEffect } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { Palette } from '@/constants/theme';

const TRACK_W = 46;
const TRACK_H = 28;
const PAD = 3;
const THUMB = TRACK_H - PAD * 2;
const TRAVEL = TRACK_W - THUMB - PAD * 2;
/** The touch area is taller than the track; the extra is given back as negative margin so rows keep their height. */
const TOUCH_H = 44;
const OVERHANG = (TOUCH_H - TRACK_H) / 2;

type Props = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
};

/**
 * The app's on/off switch, drawn the same on iOS, Android and web: the thumb sits inside the track with the
 * same gap all round in both positions. (The system switches differ: Android's and react-native-web's thumb
 * is taller than its track and sits flush with the end.) Haptics stay with the caller (`toggle(on)`).
 */
export function Switch({ value, onValueChange, disabled, accessibilityLabel, style }: Props) {
  const on = useSharedValue(value ? 1 : 0);
  useEffect(() => {
    on.value = withTiming(value ? 1 : 0, { duration: 160 });
  }, [value, on]);

  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], [Palette.pill, Palette.cyan]) }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: on.value * TRAVEL }] }));

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      role="switch"
      aria-checked={value}
      aria-disabled={!!disabled}
      accessibilityLabel={accessibilityLabel}
      style={[styles.touch, disabled && styles.disabled, style]}>
      <Animated.View style={[styles.track, track]}>
        <Animated.View style={[styles.thumb, thumb]} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touch: { height: TOUCH_H, marginVertical: -OVERHANG, justifyContent: 'center', flexShrink: 0 },
  disabled: { opacity: 0.5 },
  track: { width: TRACK_W, height: TRACK_H, borderRadius: TRACK_H / 2, padding: PAD, justifyContent: 'center' },
  thumb: {
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: Palette.text,
    boxShadow: '0 1px 2px rgba(0, 0, 0, 0.3)',
  },
});
