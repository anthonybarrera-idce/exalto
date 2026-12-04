import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { collection, onSnapshot } from 'firebase/firestore';
import { useMemo, useSyncExternalStore } from 'react';

import { useFeatures } from '@/lib/features';
import { db, firebaseConfigured } from '@/lib/firebase';

/**
 * Hymnals come from Firestore (`hymnals/{id}`), edited in the admin and Hymn Studio (admin/src/lib/hymnals.ts).
 * These built-in ones are the defaults: a doc with the same id overrides them, and they're used until the
 * first answer (or offline, from the last saved copy).
 */
export type Hymnal = {
  id: string;
  name: string;
  shortName: string;
  color: string;
  kind: 'official' | 'community';
  visible: boolean;
  /** Cached on the phone so it works offline. */
  offline: boolean;
  order: number;
  /** Name of the person who created it, shown under the hymnal name (not on the built-in hymnals). */
  createdByName?: string;
  /** Composer who owns this community hymnal (`users/{uid}`); opens their composer profile. */
  ownerUid?: string;
  /** Square image (admin Hymnals page) shown as the artwork of every hymn in this hymnal. */
  thumbnailUrl?: string;
};

export const DEFAULT_HYMNALS: Hymnal[] = [
  { id: 'idc-himnario', name: 'IDC Himnario', shortName: 'Himnario', color: '#1A6B9A', kind: 'official', visible: true, offline: true, order: 0 },
  { id: 'canticos-espirituales', name: 'Cánticos Espirituales', shortName: 'Cánticos', color: '#7A3E1E', kind: 'official', visible: true, offline: true, order: 1 },
  { id: 'community', name: 'Community', shortName: 'Community', color: '#4A2E6B', kind: 'community', visible: true, offline: false, order: 2 },
];

const CACHE_KEY = 'exalto.hymnals.v1';
let current: Hymnal[] = DEFAULT_HYMNALS;
const listeners = new Set<() => void>();
let started = false;

function merge(docs: Hymnal[]) {
  const byId = new Map(DEFAULT_HYMNALS.map((h) => [h.id, h]));
  for (const d of docs) byId.set(d.id, d);
  return [...byId.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}

const prefetched = new Set<string>();

function publish(next: Hymnal[]) {
  current = next;
  listeners.forEach((l) => l());
  // Offline hymnals' hymns are kept on the phone (hymns-context), so keep their thumbnails on disk too.
  const urls = next.filter((h) => h.offline && h.thumbnailUrl && !prefetched.has(h.thumbnailUrl)).map((h) => h.thumbnailUrl!);
  if (urls.length) {
    urls.forEach((u) => prefetched.add(u));
    Image.prefetch(urls, 'memory-disk').catch(() => {});
  }
}

/** Starts watching once (called by HymnsProvider); safe to call again. */
export function watchHymnals() {
  if (started) return;
  started = true;
  AsyncStorage.getItem(CACHE_KEY)
    .then((raw) => raw && current === DEFAULT_HYMNALS && publish(JSON.parse(raw) as Hymnal[]))
    .catch(() => {});
  if (!firebaseConfigured) return;
  onSnapshot(
    collection(db, 'hymnals'),
    (snap) => {
      const next = merge(
        snap.docs.map((d) => {
          const x = d.data();
          const base = DEFAULT_HYMNALS.find((h) => h.id === d.id);
          return {
            id: d.id,
            name: x.name ?? base?.name ?? d.id,
            shortName: x.shortName || base?.shortName || x.name || d.id,
            color: x.color || base?.color || '#4A2E6B',
            kind: x.kind === 'official' ? 'official' : 'community',
            visible: x.visible !== false,
            offline: x.offline === true,
            order: typeof x.order === 'number' ? x.order : (base?.order ?? 99),
            ...(typeof x.createdByName === 'string' && x.createdByName ? { createdByName: x.createdByName } : {}),
            ...(typeof x.ownerUid === 'string' && x.ownerUid ? { ownerUid: x.ownerUid } : {}),
            ...(typeof x.thumbnailUrl === 'string' && x.thumbnailUrl ? { thumbnailUrl: x.thumbnailUrl } : {}),
          } satisfies Hymnal;
        }),
      );
      publish(next);
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next)).catch(() => {});
    },
    () => {},
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Every hymnal in display order, hidden ones and (whatever the feature switch says) community ones included. */
export const useAllHymnals = () => useSyncExternalStore(subscribe, () => current);

/**
 * The hymnals the app works with, in display order, hidden ones included. While the "Community hymns" feature is
 * off (admin → Features) these are only the official ones, so community hymnals don't show anywhere.
 */
export function useHymnals() {
  const all = useAllHymnals();
  const { communityHymns } = useFeatures();
  return useMemo(() => (communityHymns ? all : all.filter((h) => h.kind === 'official')), [all, communityHymns]);
}

export function hymnalById(id: string | undefined) {
  return current.find((h) => h.id === id);
}
