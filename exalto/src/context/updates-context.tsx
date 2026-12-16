import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/context/auth-context';
import { useHymns } from '@/context/hymns-context';
import { markUpdatesSeen, setFollowing } from '@/lib/auth/profile';
import { useFeatures } from '@/lib/features';
import { toggle as toggleHaptic } from '@/lib/haptics';
import { loadUpdatesCache, refreshUpdates, saveUpdatesCache, type UpdateItem, type UpdatesCache } from '@/lib/updates';

/** A refresh at launch, on opening the inbox, or back in the app after this long. */
const REFRESH_EVERY_MS = 15 * 60 * 1000;

type UpdatesState = {
  /** Newest first: announcements, and new hymns from followed composers the app can show. */
  items: UpdateItem[];
  /** Entries newer than this were added since the inbox was last opened. */
  seenAt: number;
  unread: number;
  loading: boolean;
  /** Fetches anything new (skipped if it just did, unless `force`). */
  refresh: (force?: boolean) => void;
  /** Opening the inbox: everything in it counts as read, on the account too when signed in. */
  markSeen: () => void;
  following: string[];
  isFollowing: (composerUid: string) => boolean;
  /** Signed out: opens sign-in instead. */
  toggleFollow: (composerUid: string) => void;
};

const UpdatesContext = createContext<UpdatesState | null>(null);

/**
 * The Updates inbox (lib/updates.ts): kept on the device and brought up to date at launch, when the app comes back
 * after a while, and when the inbox opens. Read state is "seen up to" a time: on the account when signed in
 * (`users/{uid}.updatesSeenAt`), on the device otherwise. Follows live on the account (`followingComposers`).
 */
export function UpdatesProvider({ children }: { children: React.ReactNode }) {
  const { user, profile, ready, requireVerified, openAccount } = useAuth();
  const { hymns } = useHymns();
  const { composers: composersOn } = useFeatures();
  const uid = user?.uid;
  // Signed in, wait for the profile so a refresh doesn't drop the followed composers' entries meanwhile.
  const profileReady = ready && (!uid || profile !== null);
  const following = useMemo(() => (composersOn && profile ? profile.followingComposers : []), [composersOn, profile]);
  const followKey = following.join(',');

  const [cache, setCache] = useState<UpdatesCache | null>(null);
  const cacheRef = useRef(cache);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);

  const apply = useCallback((c: UpdatesCache) => {
    cacheRef.current = c;
    setCache(c);
    saveUpdatesCache(c);
  }, []);

  useEffect(() => {
    loadUpdatesCache().then((c) => {
      // First run: what's already there counts as read, so a new install doesn't open with a pile of unread.
      const start = c ?? { items: [], composers: [], seenAt: Date.now(), checkedAt: 0 };
      cacheRef.current = start;
      setCache(start);
    });
  }, []);

  const followRef = useRef(following);
  followRef.current = following;
  const refresh = useCallback(
    (force = false) => {
      const c = cacheRef.current;
      if (!c || !profileReady || busy.current) return;
      const sameFollows = c.composers.join(',') === followRef.current.join(',');
      if (!force && sameFollows && Date.now() - c.checkedAt < REFRESH_EVERY_MS) return;
      busy.current = true;
      setLoading(true);
      refreshUpdates(c, followRef.current)
        .then((next) => apply({ ...next, seenAt: cacheRef.current?.seenAt ?? next.seenAt }))
        .catch(() => {}) // Offline: keep what's saved.
        .finally(() => {
          busy.current = false;
          setLoading(false);
        });
    },
    [profileReady, apply],
  );

  const loaded = cache !== null;
  useEffect(() => {
    if (loaded) refresh();
  }, [loaded, refresh, followKey]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const accountSeen = profile?.updatesSeenAt?.toMillis?.() ?? 0;
  const seenAt = Math.max(cache?.seenAt ?? Date.now(), accountSeen);

  // Composer entries only for hymns the app can open (still published, community hymns on).
  const items = useMemo(() => {
    const shown = new Set(hymns.map((h) => h.id));
    return (cache?.items ?? []).filter((i) => i.type === 'announcement' || shown.has(i.hymnId));
  }, [cache, hymns]);
  const unread = items.filter((i) => i.at > seenAt).length;

  const markSeen = useCallback(() => {
    const c = cacheRef.current;
    if (c) apply({ ...c, seenAt: Date.now() });
    if (uid) markUpdatesSeen(uid).catch(() => {});
  }, [uid, apply]);

  const isFollowing = useCallback((id: string) => following.includes(id), [following]);
  const toggleFollow = useCallback(
    (id: string) => {
      if (!uid) return openAccount('welcome');
      if (!requireVerified()) return;
      const on = !following.includes(id);
      toggleHaptic(on);
      setFollowing(uid, id, on).catch(() => {});
    },
    [uid, following, openAccount, requireVerified],
  );

  const value = useMemo(
    () => ({ items, seenAt, unread, loading, refresh, markSeen, following, isFollowing, toggleFollow }),
    [items, seenAt, unread, loading, refresh, markSeen, following, isFollowing, toggleFollow],
  );
  return <UpdatesContext.Provider value={value}>{children}</UpdatesContext.Provider>;
}

export function useUpdates() {
  const ctx = useContext(UpdatesContext);
  if (!ctx) throw new Error('useUpdates must be inside UpdatesProvider');
  return ctx;
}
