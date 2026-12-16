import { doc, onSnapshot, serverTimestamp, type Timestamp } from "firebase/firestore"
import { httpsCallable } from "firebase/functions"
import { useEffect, useState } from "react"

import { auth, db } from "@/lib/firebase"
import { batchWithAudit } from "@/lib/hymns"
import { functions } from "@/lib/users"

/**
 * App versions, kept in `config/features` next to the switches (the mobile app already reads that document at
 * every launch, exalto/src/lib/features.ts). The app compares them with its own version:
 * - older than the latest for its store: a banner, "Exalto 3.4 is in the App Store · Update", dismissible per version;
 * - older than the minimum: a screen that only leads to the store, for a release the old app can't work with.
 * "" or a missing field means none. Versions are "3", "3.3" or "3.3.0".
 */
export type AppVersions = { latestIos: string; latestAndroid: string; minVersion: string; by?: string; at?: Timestamp }

export const VERSION_PATTERN = /^\d{1,3}(\.\d{1,3}){0,2}$/

/** Compares "3.3" and "3.3.0" as equal; -1, 0 or 1. */
export function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number)
  const pb = b.split(".").map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d < 0 ? -1 : 1
  }
  return 0
}

const str = (v: unknown) => (typeof v === "string" ? v : "")

export function useAppVersions() {
  const [state, setState] = useState<{ data: AppVersions; loading: boolean; error: Error | null }>({
    data: { latestIos: "", latestAndroid: "", minVersion: "" },
    loading: true,
    error: null,
  })
  useEffect(
    () =>
      onSnapshot(
        doc(db, "config", "features"),
        (snap) => {
          const d = snap.data() ?? {}
          setState({
            data: {
              latestIos: str(d.latestIos),
              latestAndroid: str(d.latestAndroid),
              minVersion: str(d.minVersion),
              by: str(d.appVersionBy) || undefined,
              at: (d.appVersionAt as Timestamp | null | undefined) ?? undefined,
            },
            loading: false,
            error: null,
          })
        },
        (error) => setState((s) => ({ ...s, loading: false, error })),
      ),
    [],
  )
  return state
}

/** Saves all three at once and records it in the audit log. Owners and admins (rules). */
export async function setAppVersions(v: { latestIos: string; latestAndroid: string; minVersion: string }) {
  const me = auth.currentUser
  const label = `iOS ${v.latestIos || "—"} · Android ${v.latestAndroid || "—"} · minimum ${v.minVersion || "none"}`
  const { batch, uid } = batchWithAudit("Set app versions", label)
  batch.set(
    doc(db, "config", "features"),
    {
      latestIos: v.latestIos,
      latestAndroid: v.latestAndroid,
      minVersion: v.minVersion,
      appVersionBy: (me?.displayName ?? me?.email ?? uid).slice(0, 80),
      appVersionAt: serverTimestamp(),
      updatedBy: uid,
    },
    { merge: true },
  )
  await batch.commit()
}

/** What the hourly store check found for one store (`config/storeSync`, written by syncStoreVersions). */
export type StoreCheck = { ok: boolean; version?: string; error?: string }
export type StoreSync = { ios?: StoreCheck; android?: StoreCheck; checkedAt?: Timestamp }

/** The last automatic store check (admins only). Null until the first one has run. */
export function useStoreSync() {
  const [state, setState] = useState<{ data: StoreSync | null; loading: boolean }>({ data: null, loading: true })
  useEffect(
    () =>
      onSnapshot(
        doc(db, "config", "storeSync"),
        (snap) => setState({ data: snap.exists() ? (snap.data() as StoreSync) : null, loading: false }),
        () => setState({ data: null, loading: false }),
      ),
    [],
  )
  return state
}

/** Runs the store check now instead of waiting for the hour. Owners and admins. */
export async function checkStoresNow() {
  const res = await httpsCallable<void, { raised: string[] }>(functions, "checkStoreVersions")()
  return res.data
}
