import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import type { SheetPage } from '@/context/audio-context';
import { useLocale } from '@/context/locale-context';
import { tick } from '@/lib/haptics';
import { isTablet } from '@/hooks/use-desktop';
import { ALL_ORIENTATIONS } from '@/constants/orientation';

/**
 * The sheet music full screen and sideways, one page at a time, to sing from a phone on a stand:
 * tap the right half for the next page, the left half to go back.
 *
 * iPhone is portrait-only, so a phone held upright gets the page turned a quarter turn (hold the
 * phone with its top to the left). Tablets (iPad, Android) turn with the device, and a window that is
 * already wide (tablet, web) is not turned. A wide landscape window shows two pages side by side, like an open book,
 * and a tap turns two at a time.
 */

/** Narrowest landscape window that shows two pages at once (an 11-inch iPad on its side is 1180 pt). */
const TWO_PAGE_MIN_WIDTH = 1000;

export function SheetPresenter({ pages, start, onClose }: { pages: SheetPage[]; start: number; onClose: () => void }) {
  const { t } = useLocale();
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [at, setAt] = useState(Math.min(start, pages.length - 1));
  const turn = H > W && !isTablet;
  const spread = !turn && W > H && W >= TWO_PAGE_MIN_WIDTH && pages.length > 1;
  const step = spread ? 2 : 1;
  // The pages on screen: one, or this one and the next as a spread.
  const shown = pages.slice(at, at + step);
  const last = at + shown.length - 1;

  // Have the neighbours ready, so a tap shows the next pages at once.
  useEffect(() => {
    const near = [...pages.slice(at + step, at + 2 * step), ...pages.slice(Math.max(0, at - step), at)].map((p) => p.url);
    if (near.length) Image.prefetch(near, 'disk').catch(() => {});
  }, [at, step, pages]);

  const go = (d: 1 | -1) => {
    // Backwards from the first spread lands on page 1, not before it.
    const next = d > 0 ? at + step : Math.max(0, at - step);
    if (next === at || next >= pages.length) return;
    tick();
    setAt(next);
  };

  // Turned: the frame is as wide as the screen is tall. Its left edge is the phone's top (the notch).
  const frame = turn
    ? { position: 'absolute' as const, width: H, height: W, left: (W - H) / 2, top: (H - W) / 2, transform: [{ rotate: '90deg' }], paddingLeft: insets.top, paddingRight: insets.bottom }
    : { flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right };

  return (
    <Modal supportedOrientations={ALL_ORIENTATIONS} visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar hidden />
      <View style={styles.root}>
        <View style={frame}>
          <View style={styles.paper}>
            <View style={styles.pages}>
              {shown.map((page, i) => (
                <Image key={at + i} source={{ uri: page.url }} style={styles.pageImage} contentFit="contain" cachePolicy="disk" accessibilityLabel={t('reading.sheetPage', { n: at + i + 1, total: pages.length })} />
              ))}
            </View>
            {/* Left half: back. Right half: next. */}
            <View style={styles.halves}>
              <Pressable style={styles.half} onPress={() => go(-1)} disabled={at === 0} accessibilityRole="button" accessibilityLabel={t('reading.sheetPrev')} />
              <Pressable style={styles.half} onPress={() => go(1)} disabled={last >= pages.length - 1} accessibilityRole="button" accessibilityLabel={t('reading.sheetNext')} />
            </View>
            <View style={styles.count} pointerEvents="none">
              <ThemedText style={styles.countText}>
                {last > at ? `${at + 1}–${last + 1}` : at + 1} / {pages.length}
              </ThemedText>
            </View>
            <Pressable onPress={onClose} hitSlop={12} style={styles.close} accessibilityRole="button" accessibilityLabel={t('player.close')}>
              <X size={20} color="#fff" />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000', overflow: 'hidden' },
  // The page is paper: white, filling the frame.
  paper: { flex: 1, backgroundColor: '#fff' },
  pages: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  pageImage: { flex: 1, height: '100%' },
  halves: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  half: { flex: 1 },
  count: { position: 'absolute', bottom: 8, alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  countText: { color: '#fff', fontSize: 12, lineHeight: 16, fontWeight: '600' },
  close: { position: 'absolute', top: 8, right: 8, width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
});
