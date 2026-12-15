import { BookOpen, Sun, Type, X } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Switch } from '@/components/ui/switch';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import { MODE_SWITCHER_HEIGHT } from '@/components/ModeSwitcher';
import { BottomSheet } from '@/components/playlists/ui';
import { ThemedText } from '@/components/themed-text';
import { Palette } from '@/constants/theme';
import { useLocale } from '@/context/locale-context';
import type { StringKey } from '@/i18n/strings';
import { select, tick, toggle } from '@/lib/haptics';
import { FONT_MAX, FONT_MIN, LAYOUTS, SPACINGS, setReadingSettings, useReadingSettings, type LineSpacing, type LyricsLayout } from '@/lib/reading-settings';

const SPACING_LABEL: Record<LineSpacing, StringKey> = { compact: 'reading.compact', normal: 'reading.normal', relaxed: 'reading.relaxed' };
const LAYOUT_LABEL: Record<LyricsLayout, StringKey> = { scroll: 'reading.scroll', carousel: 'reading.carousel', sheet: 'reading.sheet' };

/**
 * The lyrics view: Scroll, Slides, and Sheet music when the hymn has pages. In the Reading sheet it fills the
 * row; `compact` is the smaller one in the player's top bar on iPad, to switch views without opening the sheet.
 */
export function LayoutSwitch({ hasSheet, compact = false }: { hasSheet: boolean; compact?: boolean }) {
  const { t } = useLocale();
  const { layout } = useReadingSettings();
  return (
    <View style={[styles.track, compact && styles.trackCompact]} accessibilityRole="radiogroup" accessibilityLabel={t('reading.layout')}>
      {LAYOUTS.filter((value) => value !== 'sheet' || hasSheet).map((value) => {
        // (a hymn without pages shows as Scroll while Sheet music stays the saved choice)
        const selected = (layout === 'sheet' && !hasSheet ? 'scroll' : layout) === value;
        return (
          <Pressable
            key={value}
            onPress={() => {
              if (!selected) select();
              setReadingSettings({ layout: value });
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            style={[styles.segment, compact && styles.segmentCompact, selected && styles.segmentOn]}>
            <ThemedText style={[styles.segmentText, compact && styles.segmentTextCompact, selected && { color: Palette.bg }]}>{t(LAYOUT_LABEL[value])}</ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Figma "Lyrics · reading settings": view (scrolling or one block at a time), text size, line spacing, keep the screen on, and verse labels. */
/** `hasSheet`: the open hymn has sheet-music pages, so the Sheet music view is offered. */
export function ReadingSheet({ visible, onClose, hasSheet = false }: { visible: boolean; onClose: () => void; hasSheet?: boolean }) {
  const { t } = useLocale();
  const s = useReadingSettings();

  return (
    <BottomSheet visible={visible} onClose={onClose} closeLabel={t('player.close')}>
      <View style={styles.body}>
        <View style={styles.row}>
          <ThemedText style={styles.title} accessibilityRole="header">
            {t('reading.title')}
          </ThemedText>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('player.close')}>
            <X size={18} color={Palette.muted} />
          </Pressable>
        </View>

        <LayoutSwitch hasSheet={hasSheet} />

        <View style={styles.row}>
          <Type size={14} color={Palette.text} />
          <SizeSlider value={s.fontSize} onChange={(fontSize) => setReadingSettings({ fontSize })} label={t('reading.textSize')} />
          <Type size={20} color={Palette.text} />
        </View>

        <View style={styles.track} accessibilityRole="radiogroup" accessibilityLabel={t('reading.spacing')}>
          {SPACINGS.map((value) => {
            const selected = s.spacing === value;
            return (
              <Pressable
                key={value}
                onPress={() => {
                  if (!selected) select();
                  setReadingSettings({ spacing: value });
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={[styles.segment, selected && styles.segmentOn]}>
                <ThemedText style={[styles.segmentText, selected && { color: Palette.bg }]}>{t(SPACING_LABEL[value])}</ThemedText>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.row}>
          <Sun size={18} color={Palette.amber} />
          <View style={styles.flex}>
            <ThemedText style={styles.option}>{t('reading.keepAwake')}</ThemedText>
            <ThemedText style={styles.hint}>{t('reading.keepAwakeHint')}</ThemedText>
          </View>
          <Switch
            value={s.keepAwake}
            onValueChange={(keepAwake) => {
              toggle(keepAwake);
              setReadingSettings({ keepAwake });
            }}
            accessibilityLabel={t('reading.keepAwake')}
          />
        </View>

        <View style={styles.row}>
          <BookOpen size={18} color={Palette.text} />
          <ThemedText style={[styles.option, styles.flex]}>{t('reading.showLabels')}</ThemedText>
          <Switch
            value={s.showLabels}
            onValueChange={(showLabels) => {
              toggle(showLabels);
              setReadingSettings({ showLabels });
            }}
            accessibilityLabel={t('reading.showLabels')}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

/** Text size from FONT_MIN to FONT_MAX: drag or tap the bar. Screen readers adjust it one point at a time. */
function SizeSlider({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  const [width, setWidth] = useState(0);
  const ratio = (value - FONT_MIN) / (FONT_MAX - FONT_MIN);
  // The size the thumb was last at, so each new step ticks once (a ref, so the gesture isn't rebuilt mid-drag).
  const last = useRef(value);
  useEffect(() => {
    last.current = value;
  }, [value]);

  const gesture = useMemo(() => {
    const set = (x: number) => {
      if (width <= 0) return;
      const next = Math.round(FONT_MIN + Math.min(1, Math.max(0, x / width)) * (FONT_MAX - FONT_MIN));
      // A tick for each size step the thumb passes, like a detent.
      if (next !== last.current) tick();
      last.current = next;
      onChange(next);
    };
    const pan = Gesture.Pan()
      // Sideways only, so dragging the sheet down still closes it.
      .activeOffsetX([-4, 4])
      .failOffsetY([-14, 14])
      .onBegin((e) => runOnJS(set)(e.x))
      .onUpdate((e) => runOnJS(set)(e.x));
    const tap = Gesture.Tap().onEnd((e) => runOnJS(set)(e.x));
    return Gesture.Race(pan, tap);
  }, [width, onChange]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.slider}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min: FONT_MIN, max: FONT_MAX, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => onChange(value + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}>
        <View style={styles.sliderTrack}>
          <View style={[styles.sliderFill, { width: `${ratio * 100}%` }]} />
        </View>
        <View style={[styles.thumb, { left: `${ratio * 100}%` }]} />
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { gap: 14, paddingHorizontal: 4, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, color: Palette.text, fontSize: 15, lineHeight: 22, fontWeight: '800' },
  option: { color: Palette.text, fontSize: 13, lineHeight: 19, fontWeight: '600' },
  hint: { color: Palette.muted, fontSize: 11, lineHeight: 16 },
  track: { flexDirection: 'row', backgroundColor: Palette.pill, borderRadius: 999, padding: 3, gap: 2 },
  segment: { flex: 1, alignItems: 'center', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  segmentOn: { backgroundColor: Palette.amber },
  segmentText: { color: Palette.text, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  // Same height as the Read / Listen / Practice switcher beside it in the top bar.
  trackCompact: { alignSelf: 'center', height: MODE_SWITCHER_HEIGHT },
  segmentCompact: { flex: 0, paddingHorizontal: 16, paddingVertical: 0, justifyContent: 'center' },
  segmentTextCompact: { fontSize: 13, lineHeight: 18 },
  // A tall touch area around a 4px bar.
  slider: { flex: 1, height: 32, justifyContent: 'center' },
  sliderTrack: { height: 4, borderRadius: 4, backgroundColor: Palette.pill, overflow: 'hidden' },
  sliderFill: { height: 4, backgroundColor: Palette.cyan },
  thumb: { position: 'absolute', width: 16, height: 16, borderRadius: 8, marginLeft: -8, backgroundColor: Palette.cyan },
});
