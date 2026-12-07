/**
 * Which converted hymns are already in Exalto, for the "In Exalto" badge on My hymns.
 *
 * A hymn in Exalto that came from Studio says so: `studioSlug` (the converted hymn's folder name), set
 * by both "Upload to Exalto" and "Attach to existing hymn". Older uploads only have `source:
 * "hymn-studio"` and the id `{hymnalId}-{slug}`. Two small queries find them (only matching hymns are
 * read); an upload made in this window is added straight away.
 */
import { collection, getDocs, orderBy, query, where } from "firebase/firestore"
import { useEffect, useSyncExternalStore } from "react"
import { auth, db, firebaseConfigured, usingEmulators } from "@/lib/firebase"
import { getOwnerScope } from "@/lib/library"

export type Uploaded = { id: string; status?: string }

let bySlug = new Map<string, Uploaded>()
/** Ids of older uploads without `studioSlug`: matched to a hymn by `{hymnalId}-{slug}`. */
let legacy = new Map<string, Uploaded>()
let loadedFor: string | null = null
const listeners = new Set<() => void>()
const emit = () => {
  bySlug = new Map(bySlug)
  listeners.forEach((l) => l())
}

/** Record an upload made just now. */
export function noteUploaded(slug: string, id: string, status?: string) {
  bySlug.set(slug, { id, status })
  emit()
}

async function load(uid: string) {
  const hymns = collection(db, "hymns")
  const scope = getOwnerScope()
  // A composer may only read their own hymns, so ask for those and pick the Studio ones here.
  const snaps = scope
    ? [await getDocs(query(hymns, where("ownerUid", "==", scope)))]
    : await Promise.all([getDocs(query(hymns, orderBy("studioSlug"))), getDocs(query(hymns, where("source", "==", "hymn-studio")))])
  if (auth.currentUser?.uid !== uid) return
  const next = new Map<string, Uploaded>()
  const old = new Map<string, Uploaded>()
  for (const snap of snaps) {
    for (const d of snap.docs) {
      const x = d.data()
      const up = { id: d.id, status: typeof x.status === "string" ? x.status : undefined }
      if (typeof x.studioSlug === "string" && x.studioSlug) next.set(x.studioSlug, up)
      else if (x.source === "hymn-studio") old.set(d.id, up)
    }
  }
  for (const [slug, up] of bySlug) if (!next.has(slug)) next.set(slug, up) // (uploads made in this window)
  bySlug = next
  legacy = old
  listeners.forEach((l) => l())
}

/** The hymn in Exalto a converted hymn was uploaded to, if any. */
export function uploadedOf(map: Map<string, Uploaded>, slug: string): Uploaded | undefined {
  const hit = map.get(slug)
  if (hit) return hit
  for (const [id, up] of legacy) if (id.endsWith(`-${slug}`)) return up
  return undefined
}

/** slug → the hymn in Exalto, loaded once per signed-in user (and again when `refreshKey` changes). */
export function useUploaded(uid: string | null | undefined, refreshKey?: unknown) {
  useEffect(() => {
    if (!uid || (!firebaseConfigured && !usingEmulators)) return
    const key = `${uid}:${String(refreshKey ?? "")}`
    if (loadedFor === key) return
    loadedFor = key
    load(uid).catch(() => {
      loadedFor = null // (offline, or not allowed: no badges, try again next time)
    })
  }, [uid, refreshKey])
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => bySlug,
  )
}
