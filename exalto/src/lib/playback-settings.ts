import AsyncStorage from '@react-native-async-storage/async-storage';
import { onAuthStateChanged } from 'firebase/auth';
import { useSyncExternalStore } from 'react';

import { auth } from '@/lib/auth/instance';

/**
 * "Auto-play recordings" (off by default): when on, opening a hymn that has a recording starts playing it;
 * otherwise (or when the hymn has no recording) the lyrics open. Remembered on this device.
 * Only for signed-in people (the switch is in the account part of Settings): signed out it counts as off, and the
 * saved choice comes back when they sign in.
 */
const KEY = 'exalto.autoPlay';
let autoPlay = false;
let signedIn = false;
const listeners = new Set<() => void>();

onAuthStateChanged(auth, (user) => {
  if (signedIn === Boolean(user)) return;
  signedIn = Boolean(user);
  listeners.forEach((l) => l());
});

AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === '0' || v === '1') {
      autoPlay = v === '1';
      listeners.forEach((l) => l());
    }
  })
  .catch(() => {});

export const getAutoPlay = () => signedIn && autoPlay;

export function setAutoPlay(on: boolean) {
  autoPlay = on;
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});
}

export function useAutoPlay(): [boolean, (on: boolean) => void] {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getAutoPlay,
    getAutoPlay,
  );
  return [value, setAutoPlay];
}
