import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * How the lyrics read (Figma "Lyrics · reading settings"): text size, line spacing, whether the screen stays
 * on while a hymn is open, and whether "Verse 1" / "Chorus" labels show. Remembered on this device.
 */
export type LineSpacing = 'compact' | 'normal' | 'relaxed';
/**
 * 'scroll': every block in one scrolling page. 'carousel': one block per screen, swipe or arrows to move.
 * 'sheet': the sheet music's pages as images, for hymns that have them (others fall back to 'scroll').
 */
export type LyricsLayout = 'scroll' | 'carousel' | 'sheet';
export type ReadingSettings = { fontSize: number; spacing: LineSpacing; keepAwake: boolean; showLabels: boolean; layout: LyricsLayout };

export const FONT_MIN = 11;
/** Large enough to read from a music stand. */
export const FONT_MAX = 39;
/** Line height as a multiple of the text size. */
export const LINE_HEIGHT: Record<LineSpacing, number> = { compact: 1.35, normal: 1.6, relaxed: 1.9 };
export const SPACINGS: LineSpacing[] = ['compact', 'normal', 'relaxed'];
export const LAYOUTS: LyricsLayout[] = ['scroll', 'carousel', 'sheet'];

/** Starting text size: 15 on phones; halfway along the slider on iPad, read from further away (on a stand). */
const DEFAULT_FONT_SIZE = Platform.OS === 'ios' && Platform.isPad ? Math.round((FONT_MIN + FONT_MAX) / 2) : 15;

const DEFAULTS: ReadingSettings = { fontSize: DEFAULT_FONT_SIZE, spacing: 'normal', keepAwake: true, showLabels: true, layout: 'scroll' };
const KEY = 'exalto.reading.v1';
let current = DEFAULTS;
const listeners = new Set<() => void>();

const clampSize = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(n))) : DEFAULTS.fontSize);

AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (!raw) return;
    const x = JSON.parse(raw) as Partial<ReadingSettings>;
    current = {
      fontSize: clampSize(x.fontSize),
      spacing: SPACINGS.includes(x.spacing as LineSpacing) ? (x.spacing as LineSpacing) : DEFAULTS.spacing,
      keepAwake: typeof x.keepAwake === 'boolean' ? x.keepAwake : DEFAULTS.keepAwake,
      showLabels: typeof x.showLabels === 'boolean' ? x.showLabels : DEFAULTS.showLabels,
      layout: LAYOUTS.includes(x.layout as LyricsLayout) ? (x.layout as LyricsLayout) : DEFAULTS.layout,
    };
    listeners.forEach((l) => l());
  })
  .catch(() => {});

export function setReadingSettings(patch: Partial<ReadingSettings>) {
  current = { ...current, ...patch, fontSize: clampSize(patch.fontSize ?? current.fontSize) };
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useReadingSettings = () =>
  useSyncExternalStore(
    subscribe,
    () => current,
    () => DEFAULTS,
  );
