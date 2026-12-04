import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Haptic feedback, in one place so its strength is tuned here and nowhere else. One per user action, at the
 * moment it takes effect, and never as the only feedback (it's off for many people). Never on passive events
 * (a track advancing by itself, playback position).
 *
 * By meaning, weakest to strongest:
 * - `tick`: a value passes a step while the finger moves (the text-size slider, the next lyrics slide, a seek
 *   bar reaching an end). Rate-limited, so a fast drag never turns into a buzz.
 * - `select`: a choice among peers changes (segmented controls, the mode switcher, a voice or tempo chip).
 * - `tap`: a button does something (play/pause, skip, open a sheet, add to the queue).
 * - `toggle(on)`: a switch or an on/off button flips; on is firmer than off.
 * - `pickUp` / `drop`: a row is lifted to reorder, and lands in a new place.
 * - `commit`: a bigger action goes through (save, publish, delete, sign out).
 * - `success` / `warning` / `error`: the result of something that took a moment (saved, signed in, failed).
 *
 * iOS uses the system impact / selection / notification generators. Android uses the system's own haptic
 * constants (`performAndroidHapticsAsync`, which the Expo docs recommend over the vibrator: crisper, follows
 * the phone's touch-feedback setting, needs no permission), stepping down to older constants on older Androids.
 *
 * People can turn it off in the app's settings (`setHapticsEnabled`); iOS also mutes it by itself in Low Power
 * Mode or when system haptics are off. No-op on web. expo-haptics is loaded lazily so a dev build made before
 * it was added keeps working (just without haptics) until the app is rebuilt.
 */
type HapticsModule = typeof import('expo-haptics');

let mod: HapticsModule | null | undefined;
function haptics(): HapticsModule | null {
  if (mod !== undefined) return mod;
  if (Platform.OS === 'web') return (mod = null);
  try {
    mod = require('expo-haptics') as HapticsModule;
  } catch {
    mod = null;
  }
  return mod;
}

// ── On/off, remembered on this device ───────────────────────────────────────────────────────────────────────
const KEY = 'exalto.haptics';
let enabled = true;
const listeners = new Set<() => void>();

if (Platform.OS !== 'web') {
  AsyncStorage.getItem(KEY)
    .then((v) => {
      if (v === '0' || v === '1') {
        enabled = v === '1';
        listeners.forEach((l) => l());
      }
    })
    .catch(() => {});
}

export const getHapticsEnabled = () => enabled;

export function setHapticsEnabled(on: boolean) {
  enabled = on;
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
  // Turning it on answers with what it feels like.
  if (on) toggle(true);
}

export function useHapticsEnabled(): [boolean, (on: boolean) => void] {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getHapticsEnabled,
    getHapticsEnabled,
  );
  return [value, setHapticsEnabled];
}

// ── Levels ──────────────────────────────────────────────────────────────────────────────────────────────────
type Level = 'tick' | 'select' | 'tap' | 'toggleOn' | 'toggleOff' | 'pickUp' | 'drop' | 'commit' | 'success' | 'warning' | 'error';

const ignore = () => {};
const androidApi = Platform.OS === 'android' ? Number(Platform.Version) : 0;

function playIos(h: HapticsModule, level: Level) {
  const { ImpactFeedbackStyle: I, NotificationFeedbackType: N } = h;
  switch (level) {
    case 'tick':
      return h.selectionAsync();
    case 'select':
    case 'toggleOff':
      return h.impactAsync(I.Light);
    case 'tap':
    case 'toggleOn':
    case 'pickUp':
      return h.impactAsync(I.Medium);
    case 'drop':
      return h.impactAsync(I.Rigid);
    case 'commit':
      return h.impactAsync(I.Heavy);
    case 'success':
      return h.notificationAsync(N.Success);
    case 'warning':
      return h.notificationAsync(N.Warning);
    case 'error':
      return h.notificationAsync(N.Error);
  }
}

function playAndroid(h: HapticsModule, level: Level) {
  const A = h.AndroidHaptics;
  const sys = (type: (typeof A)[keyof typeof A]) => h.performAndroidHapticsAsync(type);
  // Constants newer than the phone's Android throw, so pick by version: 34 for ticks, toggles and drags; 30 for
  // confirm, reject and gesture end.
  switch (level) {
    case 'tick':
      return sys(androidApi >= 34 ? A.Segment_Tick : A.Clock_Tick);
    case 'select':
      return sys(A.Context_Click);
    case 'tap':
      return sys(A.Virtual_Key);
    case 'toggleOn':
      return sys(androidApi >= 34 ? A.Toggle_On : A.Virtual_Key);
    case 'toggleOff':
      return sys(androidApi >= 34 ? A.Toggle_Off : A.Context_Click);
    case 'pickUp':
      return sys(androidApi >= 34 ? A.Drag_Start : A.Long_Press);
    case 'drop':
      return sys(androidApi >= 30 ? A.Gesture_End : A.Context_Click);
    case 'commit':
      return sys(A.Long_Press);
    case 'success':
      return androidApi >= 30 ? sys(A.Confirm) : h.notificationAsync(h.NotificationFeedbackType.Success);
    case 'warning':
      return h.notificationAsync(h.NotificationFeedbackType.Warning);
    case 'error':
      return androidApi >= 30 ? sys(A.Reject) : h.notificationAsync(h.NotificationFeedbackType.Error);
  }
}

/** Shortest time between two ticks, and between two of the same anything else (a double-fired handler). */
const TICK_GAP_MS = 70;
const SAME_GAP_MS = 40;
let lastAt = 0;
let lastLevel: Level | null = null;

function fire(level: Level) {
  if (!enabled) return;
  const h = haptics();
  if (!h) return;
  const now = Date.now();
  const since = now - lastAt;
  if (level === 'tick' ? since < TICK_GAP_MS : level === lastLevel && since < SAME_GAP_MS) return;
  lastAt = now;
  lastLevel = level;
  try {
    (Platform.OS === 'android' ? playAndroid(h, level) : playIos(h, level))?.catch(ignore);
  } catch {
    // A dev build without the native module: stay silent.
  }
}

export const tick = () => fire('tick');
export const select = () => fire('select');
export const tap = () => fire('tap');
export const toggle = (on: boolean) => fire(on ? 'toggleOn' : 'toggleOff');
export const pickUp = () => fire('pickUp');
export const drop = () => fire('drop');
export const commit = () => fire('commit');
export const success = () => fire('success');
export const warning = () => fire('warning');
export const error = () => fire('error');
