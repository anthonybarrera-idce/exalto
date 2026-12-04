import {
  collection,
  count,
  getAggregateFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  sum,
  Timestamp,
  where,
  type Query,
} from "firebase/firestore"
import { useCallback, useEffect, useState } from "react"

import { db } from "@/lib/firebase"
import type { HymnStatus } from "@/lib/types"

/**
 * Dashboard numbers, counted on the server with Firestore aggregation queries (count / sum), so the admin never
 * downloads whole collections. Each aggregation is billed as 1 read per 1,000 matching index entries (minimum 1),
 * so a full dashboard load costs roughly 50 reads at Exalto's size. Nothing here is real-time: Refresh re-runs it.
 *
 * Only counts: no names or emails. People are listed on the Users page.
 */

const hymns = collection(db, "hymns")
const users = collection(db, "users")

const DAY = 24 * 60 * 60 * 1000
const ago = (days: number) => Timestamp.fromMillis(Date.now() - days * DAY)
const n = async (q: Query) => (await getAggregateFromServer(q, { n: count() })).data().n

export const WEEKS = 12

/** Monday 00:00 (local time) of each of the last WEEKS weeks, oldest first, plus the start of next week as the end. */
export function weekStarts(now = new Date()): Date[] {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7))
  return Array.from({ length: WEEKS + 1 }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7 * (WEEKS - 1 - i)))
}

/** New docs per week by `createdAt` (docs without it, like the first legacy import, aren't in any week). */
async function perWeek(col: Query, starts: Date[]) {
  return Promise.all(
    starts.slice(0, -1).map(async (start, i) => ({
      start,
      value: await n(query(col, where("createdAt", ">=", Timestamp.fromDate(start)), where("createdAt", "<", Timestamp.fromDate(starts[i + 1])))),
    })),
  )
}

export type WeekCount = { start: Date; value: number }

/** One row of `stats/{YYYY-MM-DD}`, written each night by the dailyStats Cloud Function. */
export type DailyStat = { date: string; users: number; active7: number; active30: number; hymns: number; published: number }

export type DashboardStats = {
  hymnsTotal: number
  byStatus: Record<HymnStatus, number>
  recordings: number
  hymnsWithRecordings: number
  usersTotal: number
  active7: number
  active30: number
  new30: number
  composers: number
  team: number
  pendingComposerRequests: number
  studioAccess: number
  adminChanges30: number
  newUsersPerWeek: WeekCount[]
  newHymnsPerWeek: WeekCount[]
  /** Oldest first. null when the stats collection can't be read yet (rules or function not deployed). */
  daily: DailyStat[] | null
  reviewQueue: { id: string; title: string }[]
}

const STATUSES: HymnStatus[] = ["published", "draft", "review", "hidden"]

async function loadDaily(): Promise<DailyStat[] | null> {
  try {
    const snap = await getDocs(query(collection(db, "stats"), orderBy("date", "desc"), limit(90)))
    return snap.docs.map((d) => d.data() as DailyStat).reverse()
  } catch {
    return null
  }
}

export async function loadDashboardStats(): Promise<DashboardStats> {
  const starts = weekStarts()
  const [hymnAgg, statusCounts, hymnsWithRecordings, usersTotal, active7, active30, new30, composers, team, pending, studio, changes30, newUsersPerWeek, newHymnsPerWeek, daily, review] =
    await Promise.all([
      getAggregateFromServer(hymns, { total: count(), recordings: sum("recordingCount") }),
      Promise.all(STATUSES.map((s) => n(query(hymns, where("status", "==", s))))),
      n(query(hymns, where("recordingCount", ">", 0))),
      n(users),
      n(query(users, where("lastActiveAt", ">=", ago(7)))),
      n(query(users, where("lastActiveAt", ">=", ago(30)))),
      n(query(users, where("createdAt", ">=", ago(30)))),
      n(query(users, where("role", "==", "composer"))),
      n(query(users, where("role", "in", ["owner", "admin", "editor", "moderator"]))),
      n(query(collection(db, "composerRequests"), where("status", "==", "pending"))),
      n(collection(db, "studioAccess")),
      n(query(collection(db, "auditLog"), where("at", ">=", ago(30)))),
      perWeek(users, starts),
      perWeek(hymns, starts),
      loadDaily(),
      getDocs(query(hymns, where("status", "==", "review"), limit(6))),
    ])
  return {
    hymnsTotal: hymnAgg.data().total,
    recordings: hymnAgg.data().recordings ?? 0,
    byStatus: Object.fromEntries(STATUSES.map((s, i) => [s, statusCounts[i]])) as Record<HymnStatus, number>,
    hymnsWithRecordings,
    usersTotal,
    active7,
    active30,
    new30,
    composers,
    team,
    pendingComposerRequests: pending,
    studioAccess: studio,
    adminChanges30: changes30,
    newUsersPerWeek,
    newHymnsPerWeek,
    daily,
    reviewQueue: review.docs.map((d) => ({ id: d.id, title: (d.get("title") as string) || "Untitled" })),
  }
}

type State = { data: DashboardStats | null; loading: boolean; error: Error | null; loadedAt: Date | null }

export function useDashboardStats() {
  const [state, setState] = useState<State>({ data: null, loading: true, error: null, loadedAt: null })
  const refresh = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }))
    loadDashboardStats()
      .then((data) => setState({ data, loading: false, error: null, loadedAt: new Date() }))
      .catch((error: Error) => setState((s) => ({ ...s, loading: false, error })))
  }, [])
  useEffect(refresh, [refresh])
  return { ...state, refresh }
}

/** Hymns per hymnal: one count each. Separate from the rest because the hymnal list arrives a moment later. */
export function useHymnalCounts(hymnalIds: string[], version: number) {
  const key = hymnalIds.join(",")
  const [counts, setCounts] = useState<Record<string, number> | null>(null)
  useEffect(() => {
    let live = true
    const ids = key ? key.split(",") : []
    Promise.all(ids.map((id) => n(query(hymns, where("hymnalId", "==", id)))))
      .then((c) => live && setCounts(Object.fromEntries(ids.map((id, i) => [id, c[i]]))))
      .catch(() => live && setCounts({}))
    return () => {
      live = false
    }
  }, [key, version])
  return counts
}
