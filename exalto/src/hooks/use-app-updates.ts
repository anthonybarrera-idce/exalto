import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import * as Updates from 'expo-updates';

/** How long to wait between checks when the app keeps coming back to the foreground. */
const CHECK_INTERVAL_MS = 30 * 60 * 1000;

/** Over-the-air updates only run in release builds with expo-updates enabled (never on web or in dev). */
export const updatesSupported = Platform.OS !== 'web' && !__DEV__ && Updates.isEnabled;

export type UpdateCheckResult = 'unsupported' | 'upToDate' | 'downloaded' | 'error';

let checking: Promise<UpdateCheckResult> | null = null;

/**
 * Checks the update server now and downloads a new update if there is one. Safe to call from
 * anywhere (the automatic check and a "Check for updates" button share one request at a time).
 * Resolves to 'downloaded' when an update is ready to apply with `Updates.reloadAsync()`.
 */
export function checkForAppUpdate(): Promise<UpdateCheckResult> {
  if (!updatesSupported) return Promise.resolve('unsupported');
  if (checking) return checking;
  checking = (async (): Promise<UpdateCheckResult> => {
    try {
      const result = await Updates.checkForUpdateAsync();
      if (!result.isAvailable) return 'upToDate';
      await Updates.fetchUpdateAsync();
      return 'downloaded';
    } catch (e) {
      // Offline or the update server is unreachable.
      console.warn('[updates] check failed', e);
      return 'error';
    } finally {
      checking = null;
    }
  })();
  return checking;
}

/**
 * Listens for over-the-air updates. It checks when the app opens and whenever it comes back to the
 * foreground (at most every 30 minutes), and every 30 minutes while it stays open, and downloads any new update in the background. It never
 * reloads on its own, so playback isn't cut off: `isUpdatePending` turns true once an update is
 * downloaded, and `applyUpdate()` restarts into it. Otherwise it applies on the next cold start.
 */
export function useAppUpdates() {
  const { isUpdatePending, isChecking, isDownloading } = Updates.useUpdates();
  const lastCheck = useRef(0);

  useEffect(() => {
    if (!updatesSupported) return;

    const check = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastCheck.current < CHECK_INTERVAL_MS) return;
      lastCheck.current = now;
      await checkForAppUpdate();
    };

    check(true);
    // While the app stays open, check again every 30 minutes; pause the timer in the background.
    let timer: ReturnType<typeof setInterval> | null = setInterval(() => check(), CHECK_INTERVAL_MS);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check();
        if (!timer) timer = setInterval(() => check(), CHECK_INTERVAL_MS);
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      sub.remove();
      if (timer) clearInterval(timer);
    };
  }, []);

  return {
    isUpdatePending: updatesSupported && isUpdatePending,
    isChecking,
    isDownloading,
    applyUpdate: () => Updates.reloadAsync(),
  };
}
