import { doc, onSnapshot, serverTimestamp, type Timestamp } from "firebase/firestore"
import { useEffect, useState } from "react"

import { auth, db } from "@/lib/firebase"
import { batchWithAudit } from "@/lib/hymns"

/**
 * Feature switches, kept in one public document (`config/features`) that every app reads: the mobile app
 * (exalto/src/lib/features.ts), Hymn Studio (studio/src/renderer/src/lib/features.ts) and exalto.app
 * (website/src/features.tsx). A missing document or key means the default below. Adding a switch means adding
 * it here, in those three files and in firestore.rules (`config/features` and `testers`).
 * Testers (lib/testers.ts) get a switch early: the app and Studio treat it as on for them.
 * `newHymnPush` is read only by the Cloud Functions (runPushQueue), so the apps don't need it.
 */
export type FeatureKey = "communityHymns" | "composers" | "usageCounters" | "discover" | "newHymnPush"
/** Switches a tester can get early (the `testers` rule allows only these). */
export type TesterFeatureKey = Exclude<FeatureKey, "usageCounters">
export type Features = Record<FeatureKey, boolean>

/** What a switch is until someone changes it. Discover was live before it had a switch, so it starts on. */
export const FEATURE_DEFAULTS: Features = { communityHymns: false, composers: false, usageCounters: false, discover: true, newHymnPush: false }

export const FEATURE_INFO: { key: FeatureKey; title: string; on: string; off: string; testers?: false }[] = [
  {
    key: "communityHymns",
    title: "Community hymns",
    on: "The app and web app show community hymnals and the hymns composers uploaded, next to the official hymnals: in the hymnal picker, Home, Discover, search and composer pages.",
    off: "The app and web app show only the official hymnals and their hymns. Community hymnals and composers' hymns stay in the admin, hidden from everyone else.",
  },
  {
    key: "composers",
    title: "Composers",
    on: "People can ask to become a composer in the app. Composers get a profile and can create hymnals and upload hymns from the app and Hymn Studio. exalto.app shows the Composers and Hymn Studio pages in full. Their hymns only show in the app when Community hymns is also on.",
    off: "The app hides “Become a composer”, composer profiles and composers' editing tools. Hymn Studio opens only for owners, admins, editors and people on the Studio access list. exalto.app shows Composers and Hymn Studio as coming soon.",
  },
  {
    key: "usageCounters",
    title: "Hymn counters",
    on: "The app and web app count, without saying who, how often each hymn is opened, played and favorited, for Top hymns on the Dashboard. Each phone sends its counts together every couple of minutes (a few Firestore writes per listener per session).",
    off: "Nothing is counted and the counters' writes are refused. Top hymns keeps what was already counted. Turn this off if Firestore costs go up.",
    testers: false,
  },
  {
    key: "discover",
    title: "Discover tab",
    on: "The app and web app show the Discover tab: a hymn to practice, hymnals to browse, and hymns with practice notes and recordings.",
    off: "The app and web app hide the Discover tab. Links into Discover open the Hymns tab. Home, Hymns, Library and search stay as they are.",
  },
  {
    key: "newHymnPush",
    title: "New hymn notifications",
    on: "When an admin, editor or composer publishes a hymn, everyone with announcements on gets a \u201cNew hymn\u201d notification within 5 minutes; tapping it opens the hymn. Several hymns published together go out as one notification. A composer's hymn goes only to signed-in people who can see community hymns.",
    off: "Only testers with early access to New hymn notifications get them, to try them before everyone does. Newly published hymns aren't saved up for later: turning this on doesn't announce hymns published while it was off.",
  },
]

/** The switches a tester can be given early (all but the global-only ones). */
export const TESTER_FEATURE_INFO = FEATURE_INFO.filter((f) => f.testers !== false) as (typeof FEATURE_INFO[number] & { key: TesterFeatureKey })[]

export type FeatureState = { on: boolean; by?: string; at?: Timestamp }

/** Every switch's state from the `config/features` document (a missing key is the switch's default). */
function fromDoc(d: Record<string, unknown>) {
  const read = (key: FeatureKey): FeatureState => ({
    on: typeof d[key] === "boolean" ? (d[key] as boolean) : FEATURE_DEFAULTS[key],
    by: typeof d[`${key}By`] === "string" ? (d[`${key}By`] as string) : undefined,
    // Null for a moment after our own write, until the server sets the time.
    at: (d[`${key}At`] as Timestamp | null | undefined) ?? undefined,
  })
  return Object.fromEntries((Object.keys(FEATURE_DEFAULTS) as FeatureKey[]).map((k) => [k, read(k)])) as Record<FeatureKey, FeatureState>
}

export function useFeatures() {
  const [state, setState] = useState<{ data: Record<FeatureKey, FeatureState>; loading: boolean; error: Error | null }>({
    data: fromDoc({}),
    loading: true,
    error: null,
  })
  useEffect(
    () =>
      onSnapshot(
        doc(db, "config", "features"),
        (snap) => {
          setState({ data: fromDoc(snap.data() ?? {}), loading: false, error: null })
        },
        (error) => setState((s) => ({ ...s, loading: false, error })),
      ),
    [],
  )
  return state
}

/** Turns one switch on or off for every app, and records it in the audit log. */
export async function setFeature(key: FeatureKey, value: boolean) {
  const title = FEATURE_INFO.find((f) => f.key === key)!.title
  const me = auth.currentUser
  const { batch, uid } = batchWithAudit(value ? "Turned on feature" : "Turned off feature", title)
  batch.set(
    doc(db, "config", "features"),
    { [key]: value, [`${key}By`]: (me?.displayName ?? me?.email ?? uid).slice(0, 80), [`${key}At`]: serverTimestamp(), updatedBy: uid },
    { merge: true },
  )
  await batch.commit()
}
