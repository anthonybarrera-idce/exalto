import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { SheetPresenter } from '@/components/player/SheetPresenter';

import type { SheetPage } from '@/context/audio-context';
import { Spacing } from '@/constants/theme';
import { useLocale } from '@/context/locale-context';
import { PLAYER_CONTENT_MAX } from '@/hooks/use-desktop';

/**
 * The hymn's sheet music as its original pages (the slides Hymn Studio read the notes from), one under
 * another. Each page keeps its shape from the stored size, so nothing jumps while the images load.
 * On iOS the whole view pinch-zooms; pages stay cached on the device once seen. A tap on a page opens
 * it full screen and sideways (SheetPresenter); the player's top bar has a Present button too.
 */
export function SheetPages({ pages }: { pages: SheetPage[] }) {
  const { t } = useLocale();
  // The page shown full screen (null: the scrolling view).
  const [presenting, setPresenting] = useState<number | null>(null);
  return (
    <>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} maximumZoomScale={4} minimumZoomScale={1} bouncesZoom>
      {pages.map((p, i) => (
        // (by position: a repeated chorus lists the same image again)
        <Pressable key={i} onPress={() => setPresenting(i)} style={[styles.page, { aspectRatio: p.width / p.height }]} accessibilityRole="imagebutton" accessibilityHint={t('reading.present')}>
          <Image
            source={{ uri: p.url }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            cachePolicy="disk"
            transition={150}
            accessibilityLabel={t('reading.sheetPage', { n: i + 1, total: pages.length })}
          />
        </Pressable>
      ))}
    </ScrollView>
    {presenting !== null && <SheetPresenter pages={pages} start={presenting} onClose={() => setPresenting(null)} />}
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    gap: Spacing.two,
    paddingBottom: Spacing.five,
    width: '100%',
    maxWidth: PLAYER_CONTENT_MAX,
    alignSelf: 'center',
  },
  // The pages are paper: white in the dark player too.
  page: { width: '100%', backgroundColor: '#fff', borderRadius: 8, overflow: 'hidden' },
});
