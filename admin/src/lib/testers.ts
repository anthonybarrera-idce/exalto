import { collection, deleteField, doc, onSnapshot, orderBy, query, serverTimestamp, type Timestamp } from "firebase/firestore"
import { useEffect, useState } from "react"

import { auth, db } from "@/lib/firebase"
import { TESTER_FEATURE_INFO as FEATURE_INFO, type TesterFeatureKey as FeatureKey } from "@/lib/features"
import { batchWithAudit } from "@/lib/hymns"
import { isEmail, normalizeEmail } from "@/lib/studio-access"

/**
 * Testers: people who may use features that are still switched off for everyone else (`config/features`).
 * One document per person in `testers`, keyed by the lower-case email of their account, so someone can be added
 * before they first sign in. Each app shows a feature when the global switch is on OR the person's entry allows it:
 * the mobile app (exalto/src/lib/features.ts) and Hymn Studio (studio/src/renderer/src/lib/features.ts). exalto.app
 * has no sign-in, so it follows the global switches only. Enforced by firestore.rules (testers): a person reads
 * only their own entry, owners and admins manage the list.
 */
export type Tester = {
  email: string
  note?: string
  features: Partial<Record<FeatureKey, boolean>>
  addedByName?: string
  addedAt?: Timestamp
}

const col = collection(db, "testers")
const KEYS = FEATURE_INFO.map((f) => f.key)

/** Only the known switches, as booleans (what the rules accept). */
function cleanFeatures(features: Partial<Record<FeatureKey, boolean>>) {
  return Object.fromEntries(KEYS.map((k) => [k, features[k] === true])) as Record<FeatureKey, boolean>
}
const titles = (features: Partial<Record<FeatureKey, boolean>>) =>
  FEATURE_INFO.filter((f) => features[f.key]).map((f) => f.title).join(", ") || "no features"

export function useTesters(enabled: boolean) {
  const [state, setState] = useState<{ data: Tester[]; loading: boolean; error: Error | null }>({ data: [], loading: true, error: null })
  useEffect(() => {
    if (!enabled) return
    return onSnapshot(
      query(col, orderBy("addedAt", "desc")),
      (snap) => setState({ data: snap.docs.map((d) => ({ features: {}, ...d.data() }) as Tester), loading: false, error: null }),
      (error) => setState((s) => ({ ...s, loading: false, error })),
    )
  }, [enabled])
  return state
}

export async function addTester(rawEmail: string, note: string, features: Partial<Record<FeatureKey, boolean>>) {
  const email = normalizeEmail(rawEmail)
  if (!isEmail(email)) throw new Error("Enter a valid email address.")
  const me = auth.currentUser
  const { batch, uid } = batchWithAudit("Added tester", `${email} (${titles(features)})`)
  batch.set(doc(col, email), {
    email,
    ...(note.trim() ? { note: note.trim() } : {}),
    features: cleanFeatures(features),
    addedBy: uid,
    addedByName: (me?.displayName ?? me?.email ?? uid).slice(0, 80),
    addedAt: serverTimestamp(),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
}

/** Allows or stops one feature for a tester. */
export async function setTesterFeature(tester: Tester, key: FeatureKey, value: boolean) {
  const title = FEATURE_INFO.find((f) => f.key === key)!.title
  const { batch, uid } = batchWithAudit(value ? "Allowed feature for tester" : "Stopped feature for tester", `${title}: ${tester.email}`)
  batch.update(doc(col, tester.email), {
    features: cleanFeatures({ ...tester.features, [key]: value }),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
}

export async function setTesterNote(tester: Tester, note: string) {
  const { batch, uid } = batchWithAudit("Changed tester note", tester.email)
  batch.update(doc(col, tester.email), {
    note: note.trim() ? note.trim() : deleteField(),
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
}

export async function removeTester(tester: Tester) {
  const { batch } = batchWithAudit("Removed tester", tester.email)
  batch.delete(doc(col, tester.email))
  await batch.commit()
}
