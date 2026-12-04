import { onIdTokenChanged } from "firebase/auth"
import { doc, onSnapshot } from "firebase/firestore"
import { useSyncExternalStore } from "react"
import { auth, db, firebaseConfigured, usingEmulators } from "@/lib/firebase"

/**
 * Feature switches, set in the admin (Features page) and kept in the public document `config/features`
 * (admin/src/lib/features.ts, firestore.rules). A missing document or key means the default (off).
 * Firestore keeps the last answer on disk, so the switches also work when Studio opens offline.
 * (Not lib/flags.ts: that one is the score's "Needs a look" flags.)
 *
 * Testers (admin → Features → Testers, `testers/{email}`) get switches early: for the signed-in person a feature is
 * on when the global switch is on OR their tester entry allows it. Signed out, or not a tester: the global switches.
 */
export type Features = {
  /** Community hymnals and composers' hymns in the mobile app. Studio doesn't hide anything for it. */
  communityHymns: boolean
  /** Composers. Off: a composer-only account can't use Studio yet and sees "coming soon". */
  composers: boolean
}
export type FeatureKey = keyof Features
type State = Features & {
  /** False until the first answer (from the server or the saved copy), for the switches and the tester entry. */
  loaded: boolean
  /** Features this person has only because they're a tester. */
  early: FeatureKey[]
}

const OFF: Features = { communityHymns: false, composers: false }
const KEYS = Object.keys(OFF) as FeatureKey[]
const read = (x: Record<string, unknown> | undefined): Features => ({ communityHymns: x?.communityHymns === true, composers: x?.composers === true })

let global = OFF
let globalLoaded = false
let tester = OFF
let testerLoaded = true // Nobody signed in yet: nothing to wait for.
let current: State = { ...OFF, loaded: false, early: [] }
const listeners = new Set<() => void>()
let started = false

function publish() {
  current = {
    communityHymns: global.communityHymns || tester.communityHymns,
    composers: global.composers || tester.composers,
    loaded: globalLoaded && testerLoaded,
    early: KEYS.filter((k) => tester[k] && !global[k]),
  }
  listeners.forEach((l) => l())
}

function start() {
  if (!(firebaseConfigured || usingEmulators)) {
    globalLoaded = true
    publish()
    return
  }
  onSnapshot(
    doc(db, "config", "features"),
    (snap) => {
      global = read(snap.data())
      globalLoaded = true
      publish()
    },
    // Couldn't read it: carry on with what we have (the defaults if nothing was saved).
    () => {
      globalLoaded = true
      publish()
    },
  )

  // The signed-in person's tester entry (only readable with a verified email); switching account drops the old one.
  let stop: (() => void) | null = null
  let watching: string | null = null
  onIdTokenChanged(auth, (user) => {
    const email = user?.emailVerified && user.email ? user.email.toLowerCase() : null
    const key = user && email ? `${user.uid}:${email}` : null
    if (key === watching) return
    watching = key
    stop?.()
    stop = null
    tester = OFF
    testerLoaded = !email
    publish()
    if (!email) return
    stop = onSnapshot(
      doc(db, "testers", email),
      (snap) => {
        tester = read(snap.data()?.features as Record<string, unknown> | undefined)
        testerLoaded = true
        publish()
      },
      // Offline with nothing saved, or refused: the global switches only.
      () => {
        testerLoaded = true
        publish()
      },
    )
  })
}

function subscribe(listener: () => void) {
  if (!started) {
    started = true
    start()
  }
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

/** The switches as they are for the signed-in person (global, plus what their tester entry allows). */
export const useFeatures = () => useSyncExternalStore(subscribe, () => current)
