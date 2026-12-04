import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, increment, serverTimestamp, writeBatch } from 'firebase/firestore';
import { AppState } from 'react-native';

import { db, firebaseConfigured } from '@/lib/firebase';
import { getFeatures } from '@/lib/features';

/**
 * Anonymous hymn counters for the admin Dashboard's "Top hymns": how often each hymn is opened, played and
 * favorited. Nothing about the person or the device is sent, only "+1 for hymn X today".
 *
 * Only while the `usageCounters` switch is on (admin → Features; firestore.rules refuses the writes when it's off).
 * Counts wait on the phone and go up together every couple of minutes, or when the app goes to the background,
 * so a busy listener costs a few writes, not one per tap. They're kept while offline.
 *
 * Written to `hymnStats/{hymnId}` (all-time totals) and `usageDaily/{YYYY-MM-DD}` (per day, UTC, one map per kind).
 * Read only by the admin (admin/src/lib/usage.ts).
 */
type Kind = 'plays' | 'views' | 'favorites';
type Pending = Record<string, Partial<Record<Kind, number>>>;

const STORE_KEY = 'exalto.usage-pending.v1';
const FLUSH_AFTER_MS = 2 * 60 * 1000;
/** Matches the rules: at most this many hymns per write, and at most 100 of one kind per hymn per write. */
const MAX_HYMNS = 200;
const MAX_STEP = 100;
const ID = /^[A-Za-z0-9_-]{1,100}$/;

let pending: Pending = {};
let loaded = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let watchingAppState = false;

const today = () => new Date().toISOString().slice(0, 10);

function save() {
  AsyncStorage.setItem(STORE_KEY, JSON.stringify(pending)).catch(() => {});
}

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    const saved = raw ? (JSON.parse(raw) as Pending) : {};
    for (const [id, kinds] of Object.entries(saved)) {
      for (const [k, n] of Object.entries(kinds)) add(id, k as Kind, n ?? 0);
    }
  } catch {
    // A broken saved copy is dropped.
  }
}

function add(id: string, kind: Kind, n: number) {
  const row = (pending[id] ??= {});
  row[kind] = (row[kind] ?? 0) + n;
}

function schedule() {
  if (!watchingAppState) {
    watchingAppState = true;
    AppState.addEventListener('change', (s) => {
      if (s !== 'active') void flushUsage();
    });
  }
  timer ??= setTimeout(() => {
    timer = null;
    void flushUsage();
  }, FLUSH_AFTER_MS);
}

/** Counts one open, play or favorite (+1) / unfavorite (-1) of a hymn. Does nothing while the switch is off. */
export function countUsage(kind: Kind, hymnId: string | undefined, n = 1) {
  if (!firebaseConfigured || !hymnId || !ID.test(hymnId) || !getFeatures().usageCounters) return;
  void load().then(() => {
    add(hymnId, kind, n);
    save();
    schedule();
  });
}

/** Sends what's waiting. Counts that were refused because the switch is off are dropped; anything else is retried. */
export async function flushUsage() {
  if (flushing || !firebaseConfigured) return;
  await load();
  if (!getFeatures().usageCounters) {
    pending = {};
    save();
    return;
  }
  // Only whole steps the rules accept; the rest waits for the next write.
  const ids = Object.keys(pending).slice(0, MAX_HYMNS);
  if (!ids.length) return;
  flushing = true;
  const sent: Pending = {};
  const batch = writeBatch(db);
  const daily: Record<Kind, Record<string, ReturnType<typeof increment>>> = { plays: {}, views: {}, favorites: {} };
  for (const id of ids) {
    const row: Partial<Record<Kind, number>> = {};
    for (const kind of ['plays', 'views', 'favorites'] as Kind[]) {
      const n = Math.max(-MAX_STEP, Math.min(MAX_STEP, pending[id][kind] ?? 0));
      if (kind !== 'favorites' && n < 0) continue;
      if (n) {
        row[kind] = n;
        daily[kind][id] = increment(n);
      }
    }
    sent[id] = row;
    if (!Object.keys(row).length) continue;
    batch.set(
      doc(db, 'hymnStats', id),
      { ...Object.fromEntries(Object.entries(row).map(([k, n]) => [k, increment(n)])), updatedAt: serverTimestamp() },
      { merge: true },
    );
  }
  const take = () => {
    for (const [id, row] of Object.entries(sent)) {
      for (const [k, n] of Object.entries(row)) add(id, k as Kind, -(n ?? 0));
      if (Object.values(pending[id] ?? {}).every((n) => !n)) delete pending[id];
    }
    save();
  };
  const day = today();
  if (!Object.values(sent).some((row) => Object.keys(row).length)) {
    take();
    flushing = false;
    return;
  }
  batch.set(doc(db, 'usageDaily', day), { date: day, ...daily, updatedAt: serverTimestamp() }, { merge: true });
  try {
    await batch.commit();
    take();
  } catch (e) {
    // Switched off between the check and the write: these counts aren't wanted.
    if ((e as { code?: string }).code === 'permission-denied') take();
    else schedule();
  } finally {
    flushing = false;
  }
}
