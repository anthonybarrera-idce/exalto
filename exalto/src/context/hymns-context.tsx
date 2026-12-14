import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, getDoc, onSnapshot, query, where, type DocumentData } from 'firebase/firestore';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';

import type { Hymn } from '@/context/audio-context';
import { useAllHymnals, watchHymnals, type Hymnal } from '@/data/hymnals';
import { useFeatures } from '@/lib/features';
import { db, firebaseConfigured } from '@/lib/firebase';
import { hymnNumberText } from '@/lib/hymn-number';

const CACHE_KEY = 'exalto.hymns.v1';
/** The app catalog (see admin/functions `syncHymnToCatalog`): one AsyncStorage item per chunk, to stay under size limits. */
const CATALOG_INDEX_KEY = 'exalto.catalog.v1';
const catalogChunkKey = (id: string) => `exalto.catalog.v1.${id}`;

type CatalogChunk = { version: number; hymns: Record<string, DocumentData> };
type CatalogStore = Record<string, CatalogChunk>;

async function loadCatalog(): Promise<CatalogStore> {
  try {
    const index = JSON.parse((await AsyncStorage.getItem(CATALOG_INDEX_KEY)) ?? '{}') as Record<string, number>;
    const store: CatalogStore = {};
    await Promise.all(
      Object.entries(index).map(async ([id, version]) => {
        const raw = await AsyncStorage.getItem(catalogChunkKey(id));
        if (raw) store[id] = { version, hymns: JSON.parse(raw) };
      }),
    );
    return store;
  } catch {
    return {};
  }
}

async function saveCatalog(store: CatalogStore, changed: string[], removed: string[]) {
  try {
    await Promise.all([
      ...changed.map((id) => AsyncStorage.setItem(catalogChunkKey(id), JSON.stringify(store[id].hymns))),
      ...removed.map((id) => AsyncStorage.removeItem(catalogChunkKey(id))),
    ]);
    await AsyncStorage.setItem(CATALOG_INDEX_KEY, JSON.stringify(Object.fromEntries(Object.entries(store).map(([id, c]) => [id, c.version]))));
  } catch {
    // Full (web storage is small) or unavailable: next launch fetches the chunks again, which is still cheap.
  }
}

const catalogDocs = (store: CatalogStore) => Object.values(store).flatMap((c) => Object.entries(c.hymns).map(([id, data]) => ({ id, data })));

type HymnsState = {
  hymns: Hymn[];
  /** True until either the offline cache or the first server snapshot has loaded. */
  loading: boolean;
  /** True while showing cached hymns that haven't been refreshed from the server yet. */
  stale: boolean;
  error: string | null;
  byHymnal: (hymnalId: string) => Hymn[];
};

const HymnsContext = createContext<HymnsState | null>(null);

/** `sheetPages` as Hymn Studio writes it; anything malformed is dropped. */
function toSheetPages(raw: unknown) {
  if (!Array.isArray(raw)) return undefined;
  const pages = raw.flatMap((p) =>
    p && typeof p.url === 'string' && p.url && Number(p.width) > 0 && Number(p.height) > 0 ? [{ url: p.url as string, width: Number(p.width), height: Number(p.height) }] : [],
  );
  return pages.length ? pages : undefined;
}

function toHymn(id: string, d: DocumentData, hymnals: Hymnal[]): Hymn {
  const hymnal = hymnals.find((h) => h.id === d.hymnalId);
  return {
    id,
    title: d.title ?? '',
    artist: d.author || hymnal?.name || '',
    hymnNumber: typeof d.number === 'number' ? d.number : undefined,
    label: hymnNumberText({ number: d.number, label: d.label }) ?? undefined,
    hymnalId: d.hymnalId,
    artworkColor: hymnal?.color,
    audioUri: d.audioUri || undefined,
    acapellaUri: d.acapellaUri || undefined,
    lyrics: d.lyrics ?? [],
    ownerUid: typeof d.ownerUid === 'string' && d.ownerUid ? d.ownerUid : undefined,
    practice: typeof d.practiceData?.url === 'string' ? { url: d.practiceData.url, version: Number(d.practiceData.version) || 1 } : undefined,
    sheetPages: toSheetPages(d.sheetPages),
  };
}

function sortHymns(list: Hymn[], hymnals: Hymnal[]) {
  const hymnalOrder = (id?: string) => {
    const i = hymnals.findIndex((h) => h.id === id);
    return i === -1 ? hymnals.length : i;
  };
  return [...list].sort(
    (a, b) =>
      hymnalOrder(a.hymnalId) - hymnalOrder(b.hymnalId) ||
      (a.hymnNumber ?? Infinity) - (b.hymnNumber ?? Infinity) ||
      (a.label ?? '').localeCompare(b.label ?? '') ||
      a.title.localeCompare(b.title),
  );
}

export function HymnsProvider({ children }: { children: React.ReactNode }) {
  // Published hymn docs as the server sent them; display fields (color, order) come from the live hymnal list.
  const [docs, setDocs] = useState<{ id: string; data: DocumentData }[]>([]);
  const [cached, setCached] = useState<Hymn[]>([]);
  const hymnals = useAllHymnals();
  const { communityHymns } = useFeatures();
  const [loading, setLoading] = useState(true);
  const [stale, setStale] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = false;
    watchHymnals();

    // Show the last downloaded hymnal right away (and offline).
    AsyncStorage.getItem(CACHE_KEY)
      .then((raw) => {
        if (!live && raw) {
          setCached(JSON.parse(raw) as Hymn[]);
          setLoading(false);
        }
      })
      .catch(() => {});

    if (!firebaseConfigured) {
      setError('Firebase is not configured. Add exalto/.env.local.');
      setLoading(false);
      return;
    }

    const goLive = (list: { id: string; data: DocumentData }[]) => {
      live = true;
      setDocs(list);
      setLoading(false);
      setStale(false);
      setError(null);
    };

    // Before the catalog exists (functions not deployed or not rebuilt yet): the old way, one read per published hymn.
    // Rules only allow the app to read published hymns, so the query must filter on status.
    let stopFallback: (() => void) | null = null;
    const startFallback = () => {
      stopFallback ??= onSnapshot(
        query(collection(db, 'hymns'), where('status', '==', 'published')),
        (snap) => goLive(snap.docs.map((d) => ({ id: d.id, data: d.data() }))),
        (e) => {
          setError(e.message);
          setLoading(false);
        },
      );
    };

    // The catalog: `catalog/meta` (1 read a launch) says each chunk's version; only chunks that changed since the
    // copy on the phone are fetched (1 read each, ~16 for a fresh install).
    const stored = loadCatalog();
    let wanted: Record<string, number> | null = null;
    let syncing = false;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    const sync = async () => {
      if (syncing || stopped || !wanted) return;
      syncing = true;
      const target = wanted;
      const store = await stored;
      const changed = Object.keys(target).filter((id) => store[id]?.version !== target[id]);
      const removed = Object.keys(store).filter((id) => !(id in target));
      let failed = false;
      await Promise.all(
        changed.map(async (id) => {
          try {
            const snap = await getDoc(doc(db, 'catalog', id));
            store[id] = { version: target[id], hymns: (snap.get('hymns') as Record<string, DocumentData> | undefined) ?? {} };
          } catch {
            failed = true;
          }
        }),
      );
      removed.forEach((id) => delete store[id]);
      const fetched = changed.filter((id) => store[id]?.version === target[id]);
      if (fetched.length || removed.length) saveCatalog(store, fetched, removed);
      syncing = false;
      if (stopped) return;
      if (failed) {
        // Offline part-way: keep what we have and try again shortly.
        retry ??= setTimeout(() => {
          retry = null;
          sync();
        }, 30_000);
        return;
      }
      stopFallback?.();
      stopFallback = null;
      goLive(catalogDocs(store));
      if (wanted !== target) sync();
    };

    const stopMeta = onSnapshot(
      doc(db, 'catalog', 'meta'),
      (snap) => {
        // Offline the SDK reports "not found" from its empty cache; only the server's answer counts.
        if (snap.metadata.fromCache) return;
        const chunks = snap.get('chunks') as Record<string, number> | undefined;
        if (!snap.exists() || !chunks || !Object.keys(chunks).length) return startFallback();
        wanted = chunks;
        sync();
      },
      // Refused (rules not deployed yet) or unavailable: fall back to reading the hymns.
      () => startFallback(),
    );

    return () => {
      stopped = true;
      stopMeta();
      stopFallback?.();
      if (retry) clearTimeout(retry);
    };
  }, []);

  // Hymns in hidden hymnals don't show; the offline copy keeps only hymnals marked "available offline".
  // While the "Community hymns" feature is off, neither do hymns in community hymnals or uploaded by a composer.
  const hymns = useMemo(() => {
    const shown = new Set(hymnals.filter((h) => h.visible).map((h) => h.id));
    const community = new Set(hymnals.filter((h) => h.kind === 'community').map((h) => h.id));
    const list = stale ? cached : docs.map((d) => toHymn(d.id, d.data, hymnals));
    return sortHymns(
      list.filter(
        (h) =>
          (!h.hymnalId || shown.has(h.hymnalId) || !hymnals.some((x) => x.id === h.hymnalId)) &&
          (communityHymns || (!h.ownerUid && !(h.hymnalId && community.has(h.hymnalId)))),
      ),
      hymnals,
    );
  }, [docs, cached, stale, hymnals, communityHymns]);

  useEffect(() => {
    if (stale) return;
    const offline = new Set(hymnals.filter((h) => h.offline).map((h) => h.id));
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(hymns.filter((h) => h.hymnalId && offline.has(h.hymnalId)))).catch(() => {});
  }, [hymns, hymnals, stale]);

  const value = useMemo<HymnsState>(
    () => ({
      hymns,
      loading,
      stale,
      error,
      byHymnal: (id) => hymns.filter((h) => h.hymnalId === id),
    }),
    [hymns, loading, stale, error],
  );

  return <HymnsContext.Provider value={value}>{children}</HymnsContext.Provider>;
}

export function useHymns() {
  const ctx = useContext(HymnsContext);
  if (!ctx) throw new Error('useHymns must be used inside HymnsProvider');
  return ctx;
}

/** A stable pick for "Hymn of the Day": same hymn all day, changes daily. */
export function pickHymnOfTheDay(list: Hymn[], date = new Date()) {
  if (!list.length) return null;
  const day = Math.floor(date.getTime() / 86_400_000);
  return list[(day * 2654435761) % list.length];
}
