import { Platform, useWindowDimensions } from 'react-native';

/** Native: phones and iPads use the native tabs, never the web's sidebar layout (use-desktop.web.ts). */
export const DESKTOP_MIN_WIDTH = 900;
export const SIDEBAR_WIDTH = 248;
/**
 * Largest the player's artwork and its Listen / sheet-music column get. Phones are narrower than both, so
 * they only matter on iPad, where a full-width sheet would blow the artwork up.
 */
export const PLAYER_ART_MAX = 420;
export const PLAYER_CONTENT_MAX = 760;

/**
 * Narrowest window that iPadOS gives the regular width size class, where the native tabs move to the top
 * (or the sidebar) instead of the bottom. Narrower iPad windows (Split View, Slide Over, small Stage
 * Manager windows) get the phone's bottom tab bar.
 */
const IPAD_REGULAR_MIN_WIDTH = 678;

export function useIsDesktop() {
  return false;
}

/** Width the player lays itself out in: the whole window. Follows rotation, Split View and Stage Manager. */
export function usePlayerAreaWidth() {
  return useWindowDimensions().width;
}

/** An iPad window wide enough for iPadOS's regular layout (tabs at the top, room for extra controls). */
export function useWideIPad() {
  const { width } = useWindowDimensions();
  return Platform.OS === 'ios' && Platform.isPad && width >= IPAD_REGULAR_MIN_WIDTH;
}

/** Whether the tab bar sits along the bottom of the window (phones, and narrow iPad windows). */
export function useBottomTabBar() {
  return !useWideIPad();
}

/**
 * Size of the open player's artwork: 24 pt in from each side of the sheet on phones, capped on iPad and
 * wide web windows (where it is centred). PlayerModal's floating art and FullPlayer's placeholder share it.
 */
export function fullArtSize(areaWidth: number) {
  return Math.min(areaWidth - 68, PLAYER_ART_MAX);
}
