import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { useSyncExternalStore } from 'react';
import { Linking, Platform } from 'react-native';

import { db, firebaseConfigured } from '@/lib/firebase';

/**
 * Push notifications (announcements sent from the admin → Notifications, through the Expo push service).
 *
 * One Firestore doc per device: `pushTokens/{expoPushToken}` → { token, platform, locale, uid, updatedAt }.
 * Guests get announcements too, so the doc lives at the top level with `uid: null` when nobody is signed in;
 * signing in tags it with the account, signing out clears the tag again (before Firebase signs out, since only
 * that account may change it). Nobody can read these docs; the `sendPush` Cloud Function reads them with the
 * Admin SDK and deletes the ones Expo says are no longer registered.
 *
 * On/off is remembered on this device (`exalto.push.v1`: '1' on, '0' off, missing = never asked). Turning it on
 * asks the system for permission; the app offers it once, a few launches in (see PushManager), never on the first.
 * iOS and Android only: Expo push doesn't cover the web app.
 *
 * expo-notifications is loaded lazily so an over-the-air update reaching a build made before it was added keeps
 * working (just without notifications) until the app is rebuilt.
 */
type NotificationsModule = typeof import('expo-notifications');

let mod: NotificationsModule | null | undefined;
export function notifications(): NotificationsModule | null {
  if (mod !== undefined) return mod;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return (mod = null);
  try {
    mod = require('expo-notifications') as NotificationsModule;
  } catch {
    mod = null;
  }
  return mod;
}

/** Android channel every announcement goes to (the `sendPush` function sends with this channelId). */
export const PUSH_CHANNEL = 'announcements';

const PREF_KEY = 'exalto.push.v1';
const WRITTEN_KEY = 'exalto.push.written.v1';
const LAUNCHES_KEY = 'exalto.push.launches.v1';
/** Rewrite the doc at least this often, so `updatedAt` shows the device is still around. */
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

export type PushStatus =
  /** Web, or a build without the native module. */
  | 'unsupported'
  | 'loading'
  | 'off'
  | 'on'
  /** Turned on here but the system setting is off: the switch sends people to the phone's settings. */
  | 'blocked'
  /**
   * Turned on and allowed, but the device couldn't be registered (offline, or the token or Firestore write failed),
   * so no announcement would reach it. The switch shows off so tapping it tries again; launches retry too.
   */
  | 'failed';

export type PushContext = { uid: string | null; language: 'es' | 'en' };

type Written = { token: string; uid: string | null; locale: string; at: number };

let status: PushStatus = notifications() && firebaseConfigured ? 'loading' : 'unsupported';
const listeners = new Set<() => void>();
function setStatus(s: PushStatus) {
  if (s === status) return;
  status = s;
  listeners.forEach((l) => l());
}

export function usePushStatus(): PushStatus {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
    () => status,
  );
}

async function readPref(): Promise<'1' | '0' | null> {
  const v = await AsyncStorage.getItem(PREF_KEY).catch(() => null);
  return v === '1' || v === '0' ? v : null;
}

async function readWritten(): Promise<Written | null> {
  try {
    const raw = await AsyncStorage.getItem(WRITTEN_KEY);
    return raw ? (JSON.parse(raw) as Written) : null;
  } catch {
    return null;
  }
}

/** Android 13+ shows the permission prompt (and hands out a token) only once a channel exists. */
async function ensureChannel(N: NotificationsModule, language: 'es' | 'en') {
  if (Platform.OS !== 'android') return;
  await N.setNotificationChannelAsync(PUSH_CHANNEL, {
    name: language === 'es' ? 'Avisos' : 'Announcements',
    importance: N.AndroidImportance.HIGH,
  });
}

async function permissionGranted(N: NotificationsModule): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await N.getPermissionsAsync();
  if (p.granted) return 'granted';
  // iOS "provisional" (quiet delivery) also counts as allowed.
  if (p.ios?.status === N.IosAuthorizationStatus.PROVISIONAL) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

async function expoToken(N: NotificationsModule): Promise<string> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return (await N.getExpoPushTokenAsync({ projectId })).data;
}

/**
 * Gets the token and registers the device, and only then says it's on: until the doc is written, the server
 * doesn't know this device and nothing would reach it.
 */
async function register(N: NotificationsModule, ctx: PushContext): Promise<'on' | 'failed'> {
  try {
    await ensureChannel(N, ctx.language);
    await writeToken(await expoToken(N), ctx);
    setStatus('on');
    return 'on';
  } catch (e) {
    // Already registered for this account and language (e.g. a launch offline, when the token can't be fetched):
    // announcements still reach it.
    const last = await readWritten();
    if (last && last.uid === ctx.uid && last.locale === ctx.language) {
      setStatus('on');
      return 'on';
    }
    console.warn('Couldn’t register for announcements', e);
    setStatus('failed');
    return 'failed';
  }
}

/** Writes this device's doc when anything changed, or once a week. */
async function writeToken(token: string, ctx: PushContext) {
  const last = await readWritten();
  if (last && last.token === token && last.uid === ctx.uid && last.locale === ctx.language && Date.now() - last.at < REFRESH_MS) return;
  // A new token (reinstall, token roll): drop the old doc so the old one isn't sent to twice.
  if (last && last.token !== token) await deleteDoc(doc(db, 'pushTokens', last.token)).catch(() => {});
  await setDoc(doc(db, 'pushTokens', token), {
    token,
    platform: Platform.OS,
    locale: ctx.language,
    uid: ctx.uid,
    updatedAt: serverTimestamp(),
  });
  const written: Written = { token, uid: ctx.uid, locale: ctx.language, at: Date.now() };
  await AsyncStorage.setItem(WRITTEN_KEY, JSON.stringify(written)).catch(() => {});
}

async function removeToken() {
  const last = await readWritten();
  if (!last) return;
  await deleteDoc(doc(db, 'pushTokens', last.token));
  await AsyncStorage.removeItem(WRITTEN_KEY).catch(() => {});
}

/**
 * Brings the device's doc in line with the switch, the permission, the account and the language. Runs at launch
 * and whenever the account or language changes. Never asks for permission.
 */
export async function syncPush(ctx: PushContext): Promise<void> {
  const N = notifications();
  if (!N || !firebaseConfigured) return setStatus('unsupported');
  const pref = await readPref();
  if (pref !== '1') {
    setStatus('off');
    // Turned off, but a doc is still there (the delete failed offline): try again.
    if (pref === '0') await removeToken().catch(() => {});
    return;
  }
  const permission = await permissionGranted(N);
  if (permission !== 'granted') {
    setStatus('blocked');
    await removeToken().catch(() => {});
    return;
  }
  await register(N, ctx);
}

/**
 * The Settings switch (and the one-time offer). Turning on asks for permission if it hasn't been asked yet, or
 * opens the phone's settings when it was refused before. Returns the new status.
 */
export async function setPushEnabled(on: boolean, ctx: PushContext): Promise<PushStatus> {
  const N = notifications();
  if (!N || !firebaseConfigured) return 'unsupported';
  if (!on) {
    await AsyncStorage.setItem(PREF_KEY, '0').catch(() => {});
    setStatus('off');
    await removeToken().catch(() => {});
    return 'off';
  }
  await AsyncStorage.setItem(PREF_KEY, '1').catch(() => {});
  await ensureChannel(N, ctx.language);
  let permission = await permissionGranted(N);
  if (permission === 'undetermined') {
    await N.requestPermissionsAsync();
    permission = await permissionGranted(N);
  }
  if (permission !== 'granted') {
    setStatus('blocked');
    Linking.openSettings().catch(() => {});
    return 'blocked';
  }
  return register(N, ctx);
}

/**
 * Before signing out or deleting the account: keep announcements coming to this device, but untie it from the
 * account (the rules let only that account change it, so this must run while still signed in).
 */
export async function detachPush(language: 'es' | 'en'): Promise<void> {
  const last = await readWritten();
  if (!last?.uid) return;
  await writeToken(last.token, { uid: null, language });
}

/**
 * Counts launches and says whether to offer notifications now: once, from the third launch on, when the person
 * has never turned them on or off and the system hasn't been asked.
 */
export async function shouldOfferPush(): Promise<boolean> {
  const N = notifications();
  if (!N || !firebaseConfigured) return false;
  const launches = Number((await AsyncStorage.getItem(LAUNCHES_KEY).catch(() => null)) ?? '0') + 1;
  AsyncStorage.setItem(LAUNCHES_KEY, String(launches)).catch(() => {});
  if (launches < 3 || (await readPref()) !== null) return false;
  return (await permissionGranted(N)) === 'undetermined';
}

/** "Not now" on the offer: remembered as off, so it isn't offered again (the Settings switch still works). */
export function declinePushOffer() {
  AsyncStorage.setItem(PREF_KEY, '0').catch(() => {});
  setStatus('off');
}
