import AsyncStorage from '@react-native-async-storage/async-storage';
import { onIdTokenChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { useSyncExternalStore } from 'react';

import { auth } from '@/lib/auth/instance';
import { db, firebaseConfigured } from '@/lib/firebase';

/**
 * Feature switches, set in the admin (Features page) and kept in the public document `config/features`
 * (admin/src/lib/features.ts, firestore.rules). A missing document or key means the default: only the official
 * hymnals and their hymns, with the Discover tab. Until the first answer, and offline, the last saved copy is used.
 *
 * Testers (admin → Features → Testers, `testers/{email}`) get switches early: for a signed-in person a feature is
 * on when the global switch is on OR their tester entry allows it. Signed out, or not a tester: the global switches.
 * The rules only show someone their own entry, and only when the account's email is verified (Google and Apple
 * sign-in are; an email-and-password account is not until the person verifies it).
 */
export type Features = {
  /** Community hymnals and the hymns composers uploaded. Off: they're hidden everywhere in the app. */
  communityHymns: boolean;
  /** Everything about being a composer: requests, profiles and composers' editing tools. */
  composers: boolean;
  /**
   * Anonymous counts of how often each hymn is opened, played and favorited, for the admin's Top hymns
   * (lib/usage.ts). Global only: testers don't change it.
   */
  usageCounters: boolean;
  /** The Discover tab. On unless the admin turns it off; off, the tab is hidden and its links open Hymns. */
  discover: boolean;
};
export type FeatureKey = keyof Features;

export const FEATURE_DEFAULTS: Features = { communityHymns: false, composers: false, usageCounters: false, discover: true };
/** What a tester entry allows when there's none, or when it doesn't name a switch: nothing. */
const NONE: Features = { communityHymns: false, composers: false, usageCounters: false, discover: false };
const KEYS = Object.keys(FEATURE_DEFAULTS) as FeatureKey[];
const NO_EARLY: FeatureKey[] = [];

const CACHE_KEY = 'exalto.features.v1';
const VERSIONS_CACHE_KEY = 'exalto.app-versions.v1';

/**
 * Store versions from the same document (admin → System → Features → App versions): the newest in each store and the
 * oldest that still works, "" for none. Read by components/store-update.tsx.
 */
export type AppVersions = { latestIos: string; latestAndroid: string; minVersion: string };
const NO_VERSIONS: AppVersions = { latestIos: '', latestAndroid: '', minVersion: '' };
let versions: AppVersions = NO_VERSIONS;
const versionText = (v: unknown) => (typeof v === 'string' && /^\d{1,3}(\.\d{1,3}){0,2}$/.test(v) ? v : '');
function readVersions(x: Record<string, unknown> | undefined | null): AppVersions {
  return { latestIos: versionText(x?.latestIos), latestAndroid: versionText(x?.latestAndroid), minVersion: versionText(x?.minVersion) };
}
function publishVersions(next: AppVersions) {
  if (next.latestIos === versions.latestIos && next.latestAndroid === versions.latestAndroid && next.minVersion === versions.minVersion) return;
  versions = next;
  listeners.forEach((l) => l());
}
/** The signed-in person's tester entry, saved with their uid so it's never used for someone else. */
const TESTER_CACHE_KEY = 'exalto.tester-features.v1';

/** The switches for everyone, and what this person's tester entry allows (all off when there's none). */
let global: Features = FEATURE_DEFAULTS;
let tester: Features = NONE;
/** What the app uses: global OR tester. */
let current: Features = FEATURE_DEFAULTS;
/**
 * Community hymnals and composers' hymns are for signed-in people only: signed out, `communityHymns` is off
 * whatever the switch says (guests see only the official hymnals).
 */
let signedIn = false;
const ACCOUNT_ONLY: FeatureKey[] = ['communityHymns'];
/** Switches a tester entry can't turn on early. */
const GLOBAL_ONLY: FeatureKey[] = ['usageCounters'];
/** Features this person has only because they're a tester. */
let early: FeatureKey[] = NO_EARLY;
const listeners = new Set<() => void>();
let started = false;

function read(x: Record<string, unknown> | undefined | null): Features {
  return {
    communityHymns: typeof x?.communityHymns === 'boolean' ? x.communityHymns : FEATURE_DEFAULTS.communityHymns,
    composers: typeof x?.composers === 'boolean' ? x.composers : FEATURE_DEFAULTS.composers,
    usageCounters: typeof x?.usageCounters === 'boolean' ? x.usageCounters : FEATURE_DEFAULTS.usageCounters,
    discover: typeof x?.discover === 'boolean' ? x.discover : FEATURE_DEFAULTS.discover,
  };
}

/** A tester entry's `features`: only what it says is allowed (a missing switch is not). */
function readTester(x: Record<string, unknown> | undefined | null): Features {
  return Object.fromEntries(KEYS.map((k) => [k, x?.[k] === true])) as Features;
}

function publish(next: { global?: Features; tester?: Features }) {
  global = next.global ?? global;
  tester = next.tester ?? tester;
  const effective = Object.fromEntries(
    KEYS.map((k) => [k, (global[k] || (tester[k] && !GLOBAL_ONLY.includes(k))) && (signedIn || !ACCOUNT_ONLY.includes(k))]),
  ) as Features;
  const nextEarly = KEYS.filter((k) => tester[k] && !global[k] && !GLOBAL_ONLY.includes(k));
  if (KEYS.every((k) => effective[k] === current[k]) && nextEarly.join() === early.join()) return;
  current = effective;
  early = nextEarly.length ? nextEarly : NO_EARLY;
  listeners.forEach((l) => l());
}

function watchGlobal() {
  let live = false;
  AsyncStorage.getItem(CACHE_KEY)
    .then((raw) => raw && !live && publish({ global: read(JSON.parse(raw)) }))
    .catch(() => {});
  AsyncStorage.getItem(VERSIONS_CACHE_KEY)
    .then((raw) => raw && !live && publishVersions(readVersions(JSON.parse(raw))))
    .catch(() => {});
  if (!firebaseConfigured) return;
  onSnapshot(
    doc(db, 'config', 'features'),
    (snap) => {
      live = true;
      const next = read(snap.data());
      publish({ global: next });
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
      const nextVersions = readVersions(snap.data());
      publishVersions(nextVersions);
      AsyncStorage.setItem(VERSIONS_CACHE_KEY, JSON.stringify(nextVersions)).catch(() => {});
    },
    // Offline or refused: keep what we have.
    () => {},
  );
}

/** Follows the signed-in person's tester entry; signing out or switching account drops the old one at once. */
function watchTester() {
  if (!firebaseConfigured) return;
  let stop: (() => void) | null = null;
  let watching: string | null = null;
  onIdTokenChanged(auth, (user) => {
    if (signedIn !== Boolean(user)) {
      signedIn = Boolean(user);
      publish({});
    }
    const email = user?.emailVerified && user.email ? user.email.toLowerCase() : null;
    const key = user && email ? `${user.uid}:${email}` : null;
    if (key === watching) return;
    watching = key;
    stop?.();
    stop = null;
    publish({ tester: NONE });
    if (!user || !email) {
      AsyncStorage.removeItem(TESTER_CACHE_KEY).catch(() => {});
      return;
    }
    const uid = user.uid;
    let live = false;
    AsyncStorage.getItem(TESTER_CACHE_KEY)
      .then((raw) => {
        const saved = raw ? JSON.parse(raw) : null;
        if (saved?.uid === uid && !live && watching === key) publish({ tester: readTester(saved.features) });
      })
      .catch(() => {});
    stop = onSnapshot(
      doc(db, 'testers', email),
      (snap) => {
        live = true;
        // No entry (never added, or removed in the admin): nothing early.
        const next = readTester(snap.data()?.features);
        publish({ tester: next });
        AsyncStorage.setItem(TESTER_CACHE_KEY, JSON.stringify({ uid, features: next })).catch(() => {});
      },
      // Offline or refused: keep what we have.
      () => {},
    );
  });
}

function subscribe(listener: () => void) {
  if (!started) {
    started = true;
    watchGlobal();
    watchTester();
  }
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * The switches as they are for this person (the global switches, plus what their tester entry allows, with
 * community hymns only when signed in);
 * re-renders when the admin changes one.
 */
export const useFeatures = () => useSyncExternalStore(subscribe, () => current, () => FEATURE_DEFAULTS);

/**
 * The switches for everyone, before the sign-in rule: what an account would unlock (the welcome page's benefits).
 */
export const useGlobalFeatures = () => useSyncExternalStore(subscribe, () => global, () => FEATURE_DEFAULTS);

/** The store versions set in the admin (App versions); "" where none is set. */
export const useAppVersions = () => useSyncExternalStore(subscribe, () => versions, () => NO_VERSIONS);

/** Features this person has early as a tester (still off for everyone else). Empty for everybody else. */
export const useEarlyAccess = () => useSyncExternalStore(subscribe, () => early, () => NO_EARLY);

/** The switches right now, outside React (starts following them if nothing has yet). */
export function getFeatures(): Features {
  if (!started) subscribe(() => {});
  return current;
}
