import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, Ellipse, G, Line, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';

/**
 * Splash 2 · "Through the staff" (Figma: App icons & splash screens). The native splash is the mark on
 * #3C2E1E; this overlay starts as exactly that, then the brown gradient, a staff passing behind the mark
 * and the wordmark come in, and the whole thing fades away once the app is ready.
 * Reduce Motion: no sliding, just fades. Native only (web opens straight into the app); on web it can be
 * previewed with `?splash` in the URL.
 */
const TOP = '#3C2E1E';
const BOTTOM = '#1A120A';
/** Same size as the native splash image (`imageWidth` in app.json), so the handoff doesn't jump. */
const MARK = 160;
/** The splash stays at least this long, so it reads as a moment rather than a flicker. */
const MIN_MS = 1300;
const OUT_MS = 320;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const webPreview = Platform.OS === 'web' && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('splash');
const enabled = Platform.OS !== 'web' || webPreview;

/** Resolves once the splash has faded away (right away where there's none), so a sheet doesn't open under it. */
let markDone: () => void = () => {};
export const splashDone = new Promise<void>((resolve) => {
  markDone = resolve;
  if (!enabled) resolve();
});

// Keep the native splash up until this overlay has drawn its first frame (it hides it then).
if (Platform.OS !== 'web') SplashScreen.preventAutoHideAsync().catch(() => {});

export function AppSplash() {
  const [shown, setShown] = useState(enabled);
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();

  const gradient = useSharedValue(0);
  const staff = useSharedValue(0);
  const word = useSharedValue(0);
  const all = useSharedValue(1);

  useEffect(() => {
    if (!enabled) return;
    gradient.set(withTiming(1, { duration: 260, easing: EASE_OUT }));
    staff.set(withDelay(120, withTiming(1, { duration: reduced ? 300 : 700, easing: EASE_OUT })));
    word.set(withDelay(380, withTiming(1, { duration: 360, easing: EASE_OUT })));
    const done = () => {
      setShown(false);
      markDone();
    };
    const t = setTimeout(() => {
      all.set(
        withTiming(0, { duration: OUT_MS, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(done);
        }),
      );
    }, MIN_MS);
    return () => clearTimeout(t);
  }, [reduced, gradient, staff, word, all]);

  const allStyle = useAnimatedStyle(() => ({ opacity: all.get() }));
  const gradientStyle = useAnimatedStyle(() => ({ opacity: gradient.get() }));
  const staffStyle = useAnimatedStyle(() => ({
    opacity: staff.get() * 0.55,
    transform: reduced ? [] : [{ translateX: (1 - staff.get()) * 28 }],
  }));
  const wordStyle = useAnimatedStyle(() => ({ opacity: word.get() }));

  if (!shown) return null;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, allStyle]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={() => SplashScreen.hideAsync().catch(() => {})}>
      <Animated.View style={[StyleSheet.absoluteFill, gradientStyle]}>
        <LinearGradient colors={[TOP, BOTTOM]} style={StyleSheet.absoluteFill} />
      </Animated.View>
      <Animated.View style={[styles.staff, { top: height / 2 }, staffStyle]}>
        <Staff width={width + 80} />
      </Animated.View>
      <View style={[styles.center, { top: height / 2 - MARK / 2, left: width / 2 - MARK / 2 }]}>
        <Image source={require('@/assets/images/splash-icon.png')} style={styles.mark} contentFit="contain" />
      </View>
      <Animated.View style={[styles.word, { top: height * 0.82 }, wordStyle]}>
        <ThemedText style={styles.wordText}>EXALTO</ThemedText>
      </Animated.View>
    </Animated.View>
  );
}

// ── The staff: the website's FlowingStaff geometry (five sine lines, cyan → amber, faded ends, notes) ──
const AMP = 34;
const GAP = 14;
const NOTE_SCALE = 1.2;
type NoteKind = 'q' | 'e' | 'h';
/** Every other note of the website's pattern; the middle stays clear for the mark. */
const NOTES: [number, number, NoteKind][] = [
  [0.1, 2, 'q'],
  [0.2, -2, 'e'],
  [0.74, 4, 'e'],
  [0.9, -1, 'q'],
];
const FROM = [0x04, 0xc1, 0xff];
const TO = [0xed, 0xa1, 0x45];

function Staff({ width }: { width: number }) {
  const H = Math.ceil(2 * AMP + 4 * GAP + 2 * (46 * NOTE_SCALE + 8));
  const { lines, notes } = useMemo(() => {
    const c = H / 2;
    // One wave across the width, starting downward, like the Figma frame.
    const y = (x: number) => c + Math.sin((x / width) * Math.PI * 2 + Math.PI) * AMP;
    const lines = [-2, -1, 0, 1, 2].map((i) => {
      let d = '';
      for (let x = 0; x <= width; x += 4) d += `${x === 0 ? 'M' : 'L'}${x},${(y(x) + i * GAP).toFixed(1)}`;
      return d;
    });
    const notes = NOTES.map(([f, step, kind]) => {
      const a = f < 0.15 ? f / 0.15 : f > 0.85 ? (1 - f) / 0.15 : 1;
      const k = Math.min(Math.max((f - 0.15) / 0.7, 0), 1);
      const rgb = FROM.map((v, i) => Math.round(v + (TO[i] - v) * k));
      return { x: f * width, y: y(f * width) - (step * GAP) / 2, kind, alpha: a, color: `rgb(${rgb.join(',')})` };
    });
    return { lines, notes };
  }, [width, H]);

  return (
    <Svg width={width} height={H} style={{ marginTop: -H / 2 }}>
      <Defs>
        <SvgGradient id="staff" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
          <Stop offset="0" stopColor="#04C1FF" stopOpacity="0" />
          <Stop offset="0.15" stopColor="#04C1FF" />
          <Stop offset="0.85" stopColor="#EDA145" />
          <Stop offset="1" stopColor="#EDA145" stopOpacity="0" />
        </SvgGradient>
      </Defs>
      <G stroke="url(#staff)" strokeWidth={1.8} fill="none">
        {lines.map((d, i) => (
          <Path key={i} d={d} />
        ))}
      </G>
      {notes.map((n, i) => (
        <G key={i} transform={`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)}) scale(${NOTE_SCALE})`} opacity={n.alpha}>
          <Ellipse rx={7.5} ry={5.2} rotation={-22} fill={n.kind === 'h' ? 'none' : n.color} stroke={n.color} strokeWidth={n.kind === 'h' ? 2 : 0} />
          <Line x1={6.7} y1={-1.5} x2={6.7} y2={-38} stroke={n.color} strokeWidth={1.8} />
          {n.kind === 'e' ? <Path d="M6.7,-38 c 6,6 14,9 11,22" fill="none" stroke={n.color} strokeWidth={2} strokeLinecap="round" /> : null}
        </G>
      ))}
    </Svg>
  );
}

const styles = StyleSheet.create({
  root: { backgroundColor: TOP, zIndex: 1000 },
  staff: { position: 'absolute', left: -40 },
  center: { position: 'absolute', width: MARK, height: MARK },
  mark: { width: MARK, height: MARK },
  word: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  wordText: { color: '#958A7F', fontSize: 15, lineHeight: 20, fontWeight: '700', letterSpacing: 6, paddingLeft: 6 },
});
