import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { LyricColumns, lyricIndent, lyricRuns } from '@/components/player/lyric-runs';
import { ThemedText } from '@/components/themed-text';
import type { LyricSection } from '@/context/audio-context';
import { useLocale, useSectionLabel } from '@/context/locale-context';
import { Palette, Spacing } from '@/constants/theme';
import { select } from '@/lib/haptics';

/** Carousel text is larger than the scrolling view's, to read from a music stand or across a room. */
const SLIDE_SCALE = 1.5;
const SLIDE_MIN_FONT = 22;
/** A drag past this share of the width, or a flick, moves to the next block. */
const DISTANCE = 0.2;
const FLICK = 500;
const SETTLE = { duration: 400, dampingRatio: 1, overshootClamping: true } as const;
/** Web: CSS `text-wrap: pretty`, so a wrapped lyric line doesn't end on a lone word (react-native-web passes it through). */
const prettyWrap = (Platform.OS === 'web' ? { textWrap: 'pretty' } : null) as object | null;

/**
 * Lyrics one block (verse, chorus, bridge) per screen, in the same order as the scrolling view.
 * Swipe sideways or use the arrows; on web the ← / → keys work too. A block taller than the screen
 * scrolls inside its slide, so nothing is clipped.
 */
export function LyricsCarousel({
  sections,
  fontSize,
  lineHeight,
  showLabels,
}: {
  sections: LyricSection[];
  fontSize: number;
  /** The reading setting's line height for `fontSize`; scaled with the text. */
  lineHeight: number;
  showLabels: boolean;
}) {
  const { t } = useLocale();
  const reduced = useReducedMotion();
  const count = sections.length;
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const x = useSharedValue(0);

  const size = Math.max(SLIDE_MIN_FONT, Math.round(fontSize * SLIDE_SCALE));
  const leading = size * (lineHeight / fontSize);

  // Keep the index in range when the lyrics change under us.
  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1));
  }, [count, index]);

  // Settle on the current block: after a change, a resize or a rotation. No slide with reduced motion.
  useEffect(() => {
    if (!width) return;
    const target = -index * width;
    x.set(reduced ? target : withSpring(target, SETTLE));
  }, [index, width, reduced, x]);

  // A tick each time a new block lands (swipe, arrows or keys).
  const shown = useRef(index);
  useEffect(() => {
    if (shown.current !== index) select();
    shown.current = index;
  }, [index]);

  const go = useCallback((to: number) => setIndex(Math.min(count - 1, Math.max(0, to))), [count]);

  // Web: arrow keys move between blocks (not while typing in a field).
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(count - 1, i + 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        // Sideways only: a vertical drag scrolls a long block instead.
        .activeOffsetX([-12, 12])
        .failOffsetY([-12, 12])
        .onUpdate((e) => {
          'worklet';
          const base = -index * width;
          const atEdge = (index === 0 && e.translationX > 0) || (index === count - 1 && e.translationX < 0);
          // Rubber-band past the first and last block.
          x.set(base + (atEdge ? e.translationX * 0.3 : e.translationX));
        })
        .onEnd((e) => {
          'worklet';
          const forward = e.translationX < -width * DISTANCE || e.velocityX < -FLICK;
          const back = e.translationX > width * DISTANCE || e.velocityX > FLICK;
          const next = forward && index < count - 1 ? index + 1 : back && index > 0 ? index - 1 : index;
          if (next !== index) scheduleOnRN(setIndex, next);
          const target = -next * width;
          x.set(reduced ? target : withSpring(target, { duration: 400, dampingRatio: 0.9, velocity: e.velocityX, overshootClamping: true }));
        }),
    [index, width, count, reduced, x],
  );

  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  const first = index === 0;
  const last = index >= count - 1;

  return (
    <View style={styles.container}>
      <GestureDetector gesture={pan}>
        <View style={styles.viewport} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} collapsable={false}>
          {width > 0 ? (
            <Animated.View style={[styles.row, { width: width * count }, rowStyle]}>
              {sections.map((section, i) => (
                <Slide
                  key={i}
                  section={section}
                  width={width}
                  fontSize={size}
                  lineHeight={leading}
                  showLabel={showLabels}
                  hidden={i !== index}
                  position={t('lyrics.position', { n: i + 1, total: count })}
                />
              ))}
            </Animated.View>
          ) : null}
        </View>
      </GestureDetector>

      {/* Previous / where you are / next. The arrow at each end is hidden but keeps its place. */}
      <View style={styles.controls}>
        <ArrowButton side="prev" disabled={first} onPress={() => go(index - 1)} label={t('lyrics.prev')} />
        <View style={styles.position} accessible accessibilityLiveRegion="polite" accessibilityLabel={t('lyrics.position', { n: index + 1, total: count })}>
          {count <= 12 ? (
            <View style={styles.dots}>
              {sections.map((_, i) => (
                <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
              ))}
            </View>
          ) : null}
          <ThemedText style={styles.counter}>{`${index + 1} / ${count}`}</ThemedText>
        </View>
        <ArrowButton side="next" disabled={last} onPress={() => go(index + 1)} label={t('lyrics.next')} />
      </View>
    </View>
  );
}

function Slide({
  section,
  width,
  fontSize,
  lineHeight,
  showLabel,
  hidden,
  position,
}: {
  section: LyricSection;
  width: number;
  fontSize: number;
  lineHeight: number;
  showLabel: boolean;
  /** Off-screen slides are skipped by screen readers. */
  hidden: boolean;
  position: string;
}) {
  const heading = useSectionLabel()(section);
  const chorus = section.type === 'chorus';
  return (
    <View
      style={{ width }}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      aria-hidden={hidden}
      accessibilityLabel={position}>
      <ScrollView style={styles.flex} contentContainerStyle={styles.slideContent} showsVerticalScrollIndicator={false}>
        {showLabel ? (
          <View style={[styles.badge, chorus && styles.badgeChorus]}>
            <ThemedText style={[styles.heading, chorus && styles.headingChorus]}>{heading}</ThemedText>
          </View>
        ) : null}
        <LyricColumns section={section} style={styles.lines} labelStyle={styles.columnLabel}>
          {(part, i) => (
            <ThemedText
              key={i}
              style={[styles.line, prettyWrap, { fontSize, lineHeight }, lyricIndent(part, i, fontSize)]}
              // A wrapped line never leaves one word on its own: iOS pushes words down, Android balances the lines.
              lineBreakStrategyIOS="push-out"
              textBreakStrategy="balanced">
              {lyricRuns(part, i, 600)}
            </ThemedText>
          )}
        </LyricColumns>
      </ScrollView>
    </View>
  );
}

function ArrowButton({ side, disabled, onPress, label }: { side: 'prev' | 'next'; disabled: boolean; onPress: () => void; label: string }) {
  const Icon = side === 'prev' ? ChevronLeft : ChevronRight;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      accessibilityElementsHidden={disabled}
      importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'}
      style={({ pressed }) => [styles.arrow, disabled && styles.arrowOff, pressed && styles.arrowPressed]}>
      <Icon size={26} color={Palette.text} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1 },
  viewport: { flex: 1, overflow: 'hidden' },
  row: { flex: 1, flexDirection: 'row' },
  // Centred when the block fits; scrolls from the top when it doesn't.
  slideContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.four,
  },
  badge: {
    backgroundColor: 'rgba(245, 192, 128, 0.14)', // Palette.amber, faint (same badge as the scrolling view)
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  badgeChorus: { backgroundColor: 'rgba(4, 193, 255, 0.14)' },
  heading: {
    color: Palette.amber,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: 0.78,
    textTransform: 'uppercase',
  },
  headingChorus: { color: Palette.cyan },
  lines: { gap: 4, alignSelf: 'stretch' },
  columnLabel: { textAlign: 'center' },
  line: { color: Palette.text, textAlign: 'center', fontWeight: '600' },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.two,
  },
  arrow: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.pill,
  },
  arrowOff: { opacity: 0 },
  arrowPressed: { transform: [{ scale: 0.95 }], opacity: 0.85 },
  position: { alignItems: 'center', gap: 6 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Palette.pill },
  dotOn: { backgroundColor: Palette.amber },
  counter: { color: Palette.muted, fontSize: 12, lineHeight: 16, fontWeight: '600' },
});
