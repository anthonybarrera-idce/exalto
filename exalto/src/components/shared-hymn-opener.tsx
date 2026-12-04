import { router, useGlobalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import { useHymns } from '@/context/hymns-context';
import { useAudio } from '@/hooks/use-audio';

/**
 * Opens the hymn named in `?hymn=<id>`: where a shared link lands in the app (see app/+native-intent.tsx) and
 * what the hymn's page on exalto.app links to on web.exalto.app. Shows its lyrics without starting playback,
 * then drops the parameter. A hymn that isn't published (or is switched off) just leaves the app on Home.
 */
export function SharedHymnOpener() {
  const { hymn: id } = useGlobalSearchParams<{ hymn?: string }>();
  const { hymns, loading, stale } = useHymns();
  const { loadHymn, expandPlayer } = useAudio();

  useEffect(() => {
    if (!id || loading) return;
    const hymn = hymns.find((h) => h.id === id);
    // Not in the saved copy: wait for the list from the server before giving up.
    if (!hymn && stale) return;
    if (hymn) {
      loadHymn(hymn, [hymn], 0, { play: false });
      expandPlayer();
    }
    router.setParams({ hymn: undefined });
  }, [id, hymns, loading, stale, loadHymn, expandPlayer]);

  return null;
}
