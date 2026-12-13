import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RefreshCw, X } from 'lucide-react-native';

import { FontFamily, Palette } from '@/constants/theme';
import { useLocale } from '@/context/locale-context';
import { updatesSupported, useAppUpdates } from '@/hooks/use-app-updates';

/** Shows "A new version is ready · Restart" once an over-the-air update has downloaded. */
export function UpdateBanner() {
  // useUpdates() needs the native module, so the listener only mounts where updates can run.
  return updatesSupported ? <UpdateBannerNative /> : null;
}

function UpdateBannerNative() {
  const { t } = useLocale();
  const insets = useSafeAreaInsets();
  const { isUpdatePending, applyUpdate } = useAppUpdates();
  const [dismissed, setDismissed] = useState(false);

  if (!isUpdatePending || dismissed) return null;

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + 8 }]}>
      <View style={styles.banner} accessibilityRole="alert">
        <RefreshCw size={18} color={Palette.cyan} />
        <Text style={styles.text} numberOfLines={2}>
          {t('updates.ready')}
        </Text>
        <Pressable
          onPress={applyUpdate}
          accessibilityRole="button"
          accessibilityLabel={t('updates.restartLabel')}
          style={({ pressed }) => [styles.restart, pressed && styles.pressed]}
          hitSlop={8}
        >
          <Text style={styles.restartText}>{t('updates.restart')}</Text>
        </Pressable>
        <Pressable
          onPress={() => setDismissed(true)}
          accessibilityRole="button"
          accessibilityLabel={t('updates.later')}
          hitSlop={10}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <X size={18} color={Palette.muted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    alignItems: 'center',
    zIndex: 1000,
  },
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
  text: {
    flex: 1,
    color: Palette.text,
    fontFamily: FontFamily.medium,
    fontSize: 14,
  },
  restart: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: Palette.cyan,
  },
  restartText: {
    color: Palette.bg,
    fontFamily: FontFamily.bold,
    fontSize: 13,
  },
  pressed: { opacity: 0.6 },
});
