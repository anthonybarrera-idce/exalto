import { collection, doc, documentId, getDoc, getDocs, limit, orderBy, query, where } from "firebase/firestore"
import { httpsCallable } from "firebase/functions"
import { useCallback, useEffect, useState } from "react"

import { db } from "@/lib/firebase"
import { functions } from "@/lib/users"

/**
 * Top hymns from the anonymous hymn counters the mobile and web app send while the "Hymn counters" switch is on
 * (exalto/src/lib/usage.ts; Features page). `hymnStats/{hymnId}` holds all-time totals and `usageDaily/{YYYY-MM-DD}`
 * (UTC) one map per kind for each day. A load reads up to 30 daily docs, 30 hymnStats docs and the titles of the
 * hymns that made a list: well under 150 reads.
 */
export type UsageKind = "plays" | "views" | "favorites"
export type UsageRange = "7" | "30" | "all"
export type TopRow = { id: string; count: number }
export type TopHymns = Record<UsageRange, Record<UsageKind, TopRow[]>>

const KINDS: UsageKind[] = ["plays", "views", "favorites"]
const TOP = 10

const top = (counts: Map<string, number>) =>
  [...counts]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP)
    .map(([id, count]) => ({ id, count }))

const isoDay = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)

async function loadTop(): Promise<{ top: TopHymns; titles: Record<string, string> }> {
  const [dailySnap, ...allTime] = await Promise.all([
    getDocs(query(collection(db, "usageDaily"), where("date", ">=", isoDay(29)), orderBy("date", "desc"))),
    ...KINDS.map((k) => getDocs(query(collection(db, "hymnStats"), orderBy(k, "desc"), limit(TOP)))),
  ])
  const sum = (days: number, kind: UsageKind) => {
    const from = isoDay(days - 1)
    const m = new Map<string, number>()
    for (const d of dailySnap.docs) {
      if ((d.get("date") as string) < from) continue
      for (const [id, n] of Object.entries((d.get(kind) as Record<string, number> | undefined) ?? {})) m.set(id, (m.get(id) ?? 0) + (Number(n) || 0))
    }
    return top(m)
  }
  const result: TopHymns = {
    "7": Object.fromEntries(KINDS.map((k) => [k, sum(7, k)])) as Record<UsageKind, TopRow[]>,
    "30": Object.fromEntries(KINDS.map((k) => [k, sum(30, k)])) as Record<UsageKind, TopRow[]>,
    all: Object.fromEntries(KINDS.map((k, i) => [k, top(new Map(allTime[i].docs.map((d) => [d.id, Number(d.get(k)) || 0])))])) as Record<UsageKind, TopRow[]>,
  }
  // Titles for the hymns in any list, 30 ids per query.
  const ids = [...new Set(Object.values(result).flatMap((r) => Object.values(r).flatMap((rows) => rows.map((x) => x.id))))]
  const titles: Record<string, string> = {}
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await getDocs(query(collection(db, "hymns"), where(documentId(), "in", ids.slice(i, i + 30))))
    snap.docs.forEach((d) => (titles[d.id] = (d.get("title") as string) || "Untitled"))
  }
  return { top: result, titles }
}

export function useTopHymns(version: number) {
  const [state, setState] = useState<{ data: Awaited<ReturnType<typeof loadTop>> | null; error: Error | null }>({ data: null, error: null })
  const run = useCallback(() => {
    loadTop()
      .then((data) => setState({ data, error: null }))
      .catch((error: Error) => setState({ data: null, error }))
  }, [])
  useEffect(run, [run, version])
  return state
}

/**
 * Most liked hymns right now: the likes saved on signed-in accounts (`users/{uid}.favorites`), tallied per hymn by
 * the syncLikeCounts Cloud Function into `likeCounts/summary`. Guests' likes stay on their phone and aren't
 * included. One read, plus the titles of the hymns that made the list. `null` until it has been counted once
 * (Recount on the card, owners and admins).
 */
export type LikedRow = { id: string; count: number }

async function loadMostLiked(): Promise<{ rows: LikedRow[]; titles: Record<string, string>; accounts: number } | null> {
  const summary = await getDoc(doc(db, "likeCounts", "summary"))
  if (!summary.exists()) return null
  const hymns = (summary.get("hymns") ?? {}) as Record<string, number>
  const rows = top(new Map(Object.entries(hymns).filter(([, n]) => typeof n === "number")))
  const titles: Record<string, string> = {}
  const ids = rows.map((r) => r.id)
  for (let i = 0; i < ids.length; i += 30) {
    const t = await getDocs(query(collection(db, "hymns"), where(documentId(), "in", ids.slice(i, i + 30))))
    t.docs.forEach((d) => (titles[d.id] = (d.get("title") as string) || "Untitled"))
  }
  return { rows, titles, accounts: Number(summary.get("accounts")) || 0 }
}

/** Counts every account's likes again from scratch (Cloud Function; owners and admins). */
export async function recountLikes() {
  const res = await httpsCallable<void, { accounts: number; hymns: number }>(functions, "recountLikes")()
  return res.data
}

export function useMostLiked(version: number) {
  // data: undefined while loading, null when likes haven't been counted yet.
  const [state, setState] = useState<{ data: Awaited<ReturnType<typeof loadMostLiked>> | undefined; error: Error | null }>({ data: undefined, error: null })
  useEffect(() => {
    let live = true
    loadMostLiked()
      .then((data) => live && setState({ data, error: null }))
      .catch((error: Error) => live && setState({ data: undefined, error }))
    return () => {
      live = false
    }
  }, [version])
  return state
}
