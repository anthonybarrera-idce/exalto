import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Download, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Image, Linking, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ALL_ORIENTATIONS } from '@/constants/orientation';
import { FontFamily, Palette } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { useLocale } from '@/context/locale-context';
import { updatesSupported } from '@/hooks/use-app-updates';
import { useAppVersions } from '@/lib/features';

const APP_STORE_ID = '1519796034'; // eas.json submit.ios.ascAppId
const ANDROID_PACKAGE = 'com.iglesiadecristoenelgin.idchimnos'; // app.json android.package
const DISMISSED_KEY = 'exalto.store-update-dismissed.v1';

/** -1, 0 or 1; "3.3" and "3.3.0" are equal. */
export function compareVersions(a: string, b: string) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * The installed store version. The runtime version is the app version (app.json runtimeVersion policy "appVersion"),
 * and it stays the same through over-the-air updates, unlike the version in the update's own config.
 */
function installedVersion() {
  return Updates.runtimeVersion || Constants.expoConfig?.version || null;
}

async function openStore() {
  const [app, web] =
    Platform.OS === 'ios'
      ? [`itms-apps://apps.apple.com/app/id${APP_STORE_ID}`, `https://apps.apple.com/app/id${APP_STORE_ID}`]
      : [`market://details?id=${ANDROID_PACKAGE}`, `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`];
  try {
    await Linking.openURL(app);
  } catch {
    await Linking.openURL(web).catch(() => {});
  }
}

// Whether an over-the-air update is waiting: then its Restart banner shows instead of this one. Picked once, so
// the hook order never changes (useUpdates needs the native module, missing on web and in dev).
const useOtaPending = updatesSupported ? () => Updates.useUpdates().isUpdatePending : () => false;

/**
 * New versions in the App Store / Google Play (admin → System → Features → App versions; lib/features.ts):
 * - older than the latest for this platform: a banner with Update (opens the store), dismissible once per version;
 * - older than the minimum: a full screen that only leads to the store.
 * Over-the-air updates have their own banner (update-banner.tsx). The web app always runs the latest version.
 */
export function StoreUpdate() {
  return Platform.OS === 'web' ? null : <StoreUpdateNative />;
}

function StoreUpdateNative() {
  const { t } = useLocale();
  const insets = useSafeAreaInsets();
  const { closeAccount } = useAuth();
  const v = useAppVersions();
  const otaPending = useOtaPending();
  const installed = installedVersion();
  const latest = Platform.OS === 'ios' ? v.latestIos : v.latestAndroid;
  const required = Boolean(installed && v.minVersion && compareVersions(installed, v.minVersion) < 0);
  const newer = Boolean(installed && latest && compareVersions(installed, latest) < 0);
  const ios = Platform.OS === 'ios';

  // undefined until read, so a dismissed banner doesn't flash.
  const [dismissed, setDismissed] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    AsyncStorage.getItem(DISMISSED_KEY)
      .then((x) => setDismissed(x))
      .catch(() => setDismissed(null));
  }, []);

  // The required screen is a modal; another open sheet would keep it from showing on iOS.
  useEffect(() => {
    if (required) closeAccount();
  }, [required, closeAccount]);

  if (required) {
    return (
      <Modal visible animationType="fade" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={() => {}}>
        <View style={[styles.required, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 }]}>
          <Image source={require('@/assets/images/Exalto-Logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="Exalto" />
          <Text style={styles.requiredTitle} accessibilityRole="header">
            {t('storeUpdate.requiredTitle')}
          </Text>
          <Text style={styles.requiredBody}>{t(ios ? 'storeUpdate.requiredBodyIos' : 'storeUpdate.requiredBodyAndroid')}</Text>
          <Pressable
            onPress={openStore}
            accessibilityRole="button"
            accessibilityLabel={t('storeUpdate.updateLabel')}
            style={({ pressed }) => [styles.requiredButton, pressed && styles.pressed]}>
            <Download size={18} color={Palette.bg} />
            <Text style={styles.requiredButtonText}>{t('storeUpdate.update')}</Text>
          </Pressable>
        </View>
      </Modal>
    );
  }

  if (!newer || otaPending || dismissed === undefined || dismissed === latest) return null;

  const dismiss = () => {
    setDismissed(latest);
    AsyncStorage.setItem(DISMISSED_KEY, latest).catch(() => {});
  };

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 8 }]}>
      <View style={styles.banner} accessibilityRole="alert">
        <Download size={18} color={Palette.cyan} />
        <Text style={styles.text} numberOfLines={2}>
          {t(ios ? 'storeUpdate.availableIos' : 'storeUpdate.availableAndroid', { version: latest })}
        </Text>
        <Pressable
          onPress={openStore}
          accessibilityRole="button"
          accessibilityLabel={t('storeUpdate.updateLabel')}
          style={({ pressed }) => [styles.update, pressed && styles.pressed]}
          hitSlop={8}>
          <Text style={styles.updateText}>{t('storeUpdate.update')}</Text>
        </Pressable>
        <Pressable onPress={dismiss} accessibilityRole="button" accessibilityLabel={t('updates.later')} hitSlop={10} style={({ pressed }) => pressed && styles.pressed}>
          <X size={18} color={Palette.muted} />
        </Pressable>
      </View>
    </View>
  );
}

// The banner matches the over-the-air one (update-banner.tsx).
const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, alignItems: 'center', zIndex: 1000 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 520,
    width: '100%',
    paddingVertical: 10,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 16,
    backgroundColor: Palette.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Palette.line,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  text: { flex: 1, color: Palette.text, fontFamily: FontFamily.medium, fontSize: 14 },
  update: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: Palette.cyan },
  updateText: { color: Palette.bg, fontFamily: FontFamily.bold, fontSize: 13 },
  pressed: { opacity: 0.6 },
  required: { flex: 1, backgroundColor: Palette.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
  logo: { width: 64, height: 76, marginBottom: 8 },
  requiredTitle: { color: Palette.text, fontFamily: FontFamily.bold, fontSize: 24, textAlign: 'center' },
  requiredBody: { color: Palette.muted, fontFamily: FontFamily.regular, fontSize: 16, lineHeight: 23, textAlign: 'center', maxWidth: 420 },
  requiredButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 999,
    backgroundColor: Palette.cyan,
  },
  requiredButtonText: { color: Palette.bg, fontFamily: FontFamily.bold, fontSize: 16 },
});
