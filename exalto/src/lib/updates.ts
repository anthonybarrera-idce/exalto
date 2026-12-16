import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, getDocs, limit, orderBy, query, Timestamp, where, type DocumentData } from 'firebase/firestore';

import { db } from '@/lib/firebase';

/**
 * The Updates inbox (the bell in the header). Entries are `updates/{id}` docs written only by Cloud Functions
 * (admin/functions: postAnnouncement, recordComposerUpdate), one per event and public, so nothing is fanned out per
 * person: the app asks for announcements, plus the composers it follows, newer than what it already has saved.
 * A refresh that finds nothing new costs one read per query.
 */
export type UpdateItem =
  | {
      id: string;
      type: 'announcement';
      at: number;
      title: string;
      body: string;
      titleEn: string | null;
      bodyEn: string | null;
      hymnId: string | null;
      hymnalId: string | null;
    }
  | {
      id: string;
      type: 'composerHymn';
      at: number;
      composerUid: string;
      composerName: string;
      hymnId: string;
      hymnTitle: string;
      hymnalId: string | null;
      change: 'new' | 'recording';
    };

/** Saved on the device: the entries, which composers they cover, and (for guests) when the inbox was last opened. */
export type UpdatesCache = { items: UpdateItem[]; composers: string[]; seenAt: number; checkedAt: number };

const KEY = 'exalto.updates.v1';
/** How far back the inbox goes. */
export const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const MAX_ITEMS = 100;
/** Composers per `in` query (Firestore's limit for `in` is 30). */
const IN_LIMIT = 30;
const PAGE = 30;

export async function loadUpdatesCache(): Promise<UpdatesCache | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as UpdatesCache;
    return Array.isArray(c.items) && Array.isArray(c.composers) ? c : null;
  } catch {
    return null;
  }
}

export function saveUpdatesCache(c: UpdatesCache) {
  AsyncStorage.setItem(KEY, JSON.stringify(c)).catch(() => {});
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const idOrNull = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : null);

function toItem(id: string, d: DocumentData): UpdateItem | null {
  const at = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : 0;
  if (!at) return null;
  if (d.type === 'announcement') {
    if (!str(d.title)) return null;
    return {
      id,
      type: 'announcement',
      at,
      title: str(d.title),
      body: str(d.body),
      titleEn: str(d.titleEn) || null,
      bodyEn: str(d.bodyEn) || null,
      hymnId: idOrNull(d.hymnId),
      hymnalId: idOrNull(d.hymnalId),
    };
  }
  if (d.type === 'composerHymn') {
    const hymnId = idOrNull(d.hymnId);
    if (!hymnId || !str(d.composerUid)) return null;
    return {
      id,
      type: 'composerHymn',
      at,
      composerUid: str(d.composerUid),
      composerName: str(d.composerName),
      hymnId,
      hymnTitle: str(d.hymnTitle),
      hymnalId: idOrNull(d.hymnalId),
      change: d.change === 'recording' ? 'recording' : 'new',
    };
  }
  return null;
}

async function fetchSince(filter: ReturnType<typeof where>, since: number) {
  const snap = await getDocs(
    query(collection(db, 'updates'), filter, where('createdAt', '>', Timestamp.fromMillis(since)), orderBy('createdAt', 'desc'), limit(PAGE)),
  );
  return snap.docs.map((d) => toItem(d.id, d.data())).filter((x): x is UpdateItem => x !== null);
}

/**
 * Brings the saved entries up to date for the composers in `following`: new announcements and new entries from
 * composers already covered since the newest saved one, the last 90 days for composers just followed, and drops
 * entries of composers no longer followed or older than 90 days.
 */
export async function refreshUpdates(cache: UpdatesCache, following: string[], now = Date.now()): Promise<UpdatesCache> {
  const floor = now - KEEP_MS;
  const follow = new Set(following);
  const kept = cache.items.filter((i) => i.at > floor && (i.type === 'announcement' || follow.has(i.composerUid)));
  const newest = (pred: (i: UpdateItem) => boolean) => Math.max(floor, ...kept.filter(pred).map((i) => i.at));

  const covered = following.filter((u) => cache.composers.includes(u));
  const added = following.filter((u) => !cache.composers.includes(u));
  const chunks = (list: string[]) => Array.from({ length: Math.ceil(list.length / IN_LIMIT) }, (_, i) => list.slice(i * IN_LIMIT, (i + 1) * IN_LIMIT));

  const sinceComposer = newest((i) => i.type === 'composerHymn');
  const found = await Promise.all([
    fetchSince(where('type', '==', 'announcement'), newest((i) => i.type === 'announcement')),
    ...chunks(covered).map((c) => fetchSince(where('composerUid', 'in', c), sinceComposer)),
    ...chunks(added).map((c) => fetchSince(where('composerUid', 'in', c), floor)),
  ]);

  const byId = new Map(kept.map((i) => [i.id, i]));
  for (const list of found) for (const i of list) byId.set(i.id, i);
  const items = [...byId.values()].sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS);
  return { ...cache, items, composers: [...following], checkedAt: now };
}
