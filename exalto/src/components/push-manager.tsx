import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';

import { splashDone } from '@/components/app-splash';
import { useAuth } from '@/context/auth-context';
import { useLocale } from '@/context/locale-context';
import { declinePushOffer, notifications, setPushEnabled, shouldOfferPush, syncPush } from '@/lib/push';

// Announcements that arrive while the app is open still show as a banner.
notifications()?.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/**
 * Keeps this device's push token in step with the account and language (lib/push.ts), offers notifications once
 * a few launches in, and opens the hymn an announcement points to (`data.hymnId`), or the hymnal (`data.hymnalId`, on the Hymns tab), when it's tapped, through the
 * same `?hymn=` path a shared link uses (SharedHymnOpener).
 */
export function PushManager() {
  const { user, ready, sheetPage } = useAuth();
  const { language, t } = useLocale();
  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!ready) return;
    syncPush({ uid, language }).catch(() => {});
  }, [ready, uid, language]);

  // The one-time offer: after the splash, and never over the account sheet (the welcome page at launch).
  const sheetOpen = useRef(false);
  sheetOpen.current = sheetPage !== null;
  const ctx = useRef({ uid, language });
  ctx.current = { uid, language };
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    Promise.all([shouldOfferPush(), splashDone]).then(([offer]) => {
      if (!offer || !live) return;
      timer = setTimeout(() => {
        if (!live || sheetOpen.current) return; // Not this time; the next launch asks again.
        Alert.alert(t('push.offerTitle'), t('push.offerBody'), [
          { text: t('push.offerLater'), style: 'cancel', onPress: declinePushOffer },
          { text: t('push.offerYes'), onPress: () => setPushEnabled(true, ctx.current).catch(() => {}) },
        ]);
      }, 4000);
    });
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
    // Once per launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A tapped announcement, whether it opened the app or arrived while it was running.
  useEffect(() => {
    const N = notifications();
    if (!N) return;
    const open = (response: import('expo-notifications').NotificationResponse | null) => {
      if (!response || response.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER) return;
      const data = response.notification.request.content.data;
      const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : null);
      N.clearLastNotificationResponse();
      const hymnId = id(data?.hymnId);
      const hymnalId = id(data?.hymnalId);
      if (hymnId) router.navigate({ pathname: '/', params: { hymn: hymnId } });
      else if (hymnalId) router.navigate({ pathname: '/hymns', params: { hymnal: hymnalId } });
    };
    open(N.getLastNotificationResponse());
    const sub = N.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);

  return null;
}
