import { collection, limit, onSnapshot, orderBy, query, type Query, type Timestamp } from "firebase/firestore"
import { httpsCallable } from "firebase/functions"
import { useEffect, useState } from "react"

import { db } from "@/lib/firebase"
import { functions } from "@/lib/users"

/**
 * One announcement from Notifications (`pushSends/{id}`, written only by the sendPush / cancelPush / runPushQueue
 * Cloud Functions), or an automatic one about newly published hymns (`auto`). `status`: scheduled → sending → sent, or scheduled → cancelled.
 */
export type PushSend = {
  id: string
  status: "scheduled" | "sending" | "sent" | "cancelled"
  title: string
  body: string
  titleEn: string | null
  bodyEn: string | null
  hymnId: string | null
  /** Opens this hymnal when tapped (when there's no hymn). */
  hymnalId?: string | null
  onlyMe: boolean
  /** Sent by Exalto itself: "newHymns" when hymns were published (runPushQueue). */
  auto?: "newHymns"
  /** Who it went to; missing means everyone (or only the sender, with `onlyMe`). */
  audience?: "everyone" | "testers"
  /** Automatic, and an owner or admin turned on "Notify all app users" for at least one of its hymns. */
  requested?: boolean
  /** Devices it was sent to; `sent` reached Apple/Google, `failed` didn't, `removed` were uninstalled and dropped. */
  devices?: number
  sent?: number
  failed?: number
  removed?: number
  pendingReceipts?: boolean
  createdByName: string
  createdAt?: Timestamp
  scheduledFor?: Timestamp
  sentAt?: Timestamp
  cancelledBy?: string
}

export type PushInput = {
  title: string
  body: string
  titleEn?: string
  bodyEn?: string
  hymnId?: string | null
  hymnalId?: string | null
  onlyMe?: boolean
  /** Right away to everyone on the testers list (not with `onlyMe` or `sendAt`). */
  toTesters?: boolean
  /** Epoch ms; leave out to send now. */
  sendAt?: number
}
export type PushResult = { id: string; scheduled: boolean; devices: number; sent: number; failed: number; removed: number }

/** Owners and admins only (checked again by the function). */
export async function sendPush(input: PushInput): Promise<PushResult> {
  const res = await httpsCallable<PushInput, PushResult>(functions, "sendPush")(input)
  return res.data
}

/**
 * "Notify all app users" for hymns just saved (notifyHymnUsers function): published ones go out with the next automatic
 * hymn notification (within about 5 minutes) to everyone with notifications on; unpublished ones when they're
 * published. `isNew`: this save is the hymn's first publish, so it says "Nuevo himno" rather than "Himno actualizado".
 * Owners and admins only (checked again by the function). Studio has the same switch.
 */
export async function notifyHymnUsers(hymns: { id: string; isNew: boolean }[]): Promise<{ queued: number; waiting: number }> {
  const res = await httpsCallable<{ hymns: { id: string; isNew: boolean }[] }, { queued: number; waiting: number }>(functions, "notifyHymnUsers")({ hymns })
  return res.data
}

export async function cancelPush(id: string): Promise<void> {
  await httpsCallable<{ id: string }, { ok: boolean }>(functions, "cancelPush")({ id })
}

function useSends(q: Query) {
  const [state, setState] = useState<{ data: PushSend[]; loading: boolean; error: Error | null }>({ data: [], loading: true, error: null })
  useEffect(
    () =>
      onSnapshot(
        q,
        (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PushSend, "id">) })), loading: false, error: null }),
        (error) => setState((s) => ({ ...s, loading: false, error })),
      ),
    // The queries below are fixed, so subscribe once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  return state
}

const sends = collection(db, "pushSends")

/** Announcements waiting to go out, soonest first (only scheduled ones carry `dueAt`). */
export function useScheduledPushes() {
  return useSends(query(sends, orderBy("dueAt"), limit(50)))
}

/** Everything that isn't waiting, newest first. */
export function usePushHistory(max = 20) {
  const state = useSends(query(sends, orderBy("createdAt", "desc"), limit(max + 10)))
  return { ...state, data: state.data.filter((s) => s.status !== "scheduled").slice(0, max) }
}
