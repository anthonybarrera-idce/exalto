import type { HymnSummary } from "./studio.ts"

/** What's still waiting for a look; the same count as `toReview` in lib/studio.ts (kept apart so this file loads in tests). */
const toReview = (h: Pick<HymnSummary, "flagged" | "corrections" | "lyricsReviewed">) => h.flagged.length + (h.lyricsReviewed ? 0 : h.corrections.length)

/**
 * Filters and sort for My hymns, remembered on this computer. Each value's label is `filters.<key>.<value>`
 * in lib/i18n.ts ("any" is `filters.any`).
 */
export const FILTER_OPTIONS = {
  /** done: nothing left to review; todo: something is; flags: notes flagged on the score; lyrics: lyric corrections not checked yet */
  review: ["any", "done", "todo", "flags", "lyrics"],
  kind: ["any", "score", "lyrics"],
  /** in / out: uploaded to Exalto or not; the rest: uploaded with that status */
  exalto: ["any", "in", "out", "published", "draft", "archived"],
  /** shared: shared with other Studio users (studio-collab); local: only on this computer */
  shared: ["any", "shared", "local"],
  /** changed today, or in the last 7 / 30 days */
  changed: ["any", "today", "7", "30"],
} as const
export const SORTS = ["recent", "title", "review", "measures"] as const

export type HymnFilters = { [K in keyof typeof FILTER_OPTIONS]: (typeof FILTER_OPTIONS)[K][number] } & { sort: (typeof SORTS)[number] }
export type FilterKey = keyof typeof FILTER_OPTIONS
export const FILTER_KEYS = Object.keys(FILTER_OPTIONS) as FilterKey[]
export const NO_FILTERS: HymnFilters = { review: "any", kind: "any", exalto: "any", shared: "any", changed: "any", sort: "recent" }

const KEY = "studio.hymnFilters.v1"
export function loadFilters(): HymnFilters {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Record<string, string>>
    const out = { ...NO_FILTERS }
    for (const k of FILTER_KEYS) if ((FILTER_OPTIONS[k] as readonly string[]).includes(saved[k] ?? "")) (out as Record<string, string>)[k] = saved[k]!
    if ((SORTS as readonly string[]).includes(saved.sort ?? "")) out.sort = saved.sort as HymnFilters["sort"]
    return out
  } catch {
    return { ...NO_FILTERS }
  }
}
export function saveFilters(f: HymnFilters) {
  try {
    localStorage.setItem(KEY, JSON.stringify(f))
  } catch {
    // Not remembered; the filters still work for now.
  }
}

/** The filters that narrow the list (not the sort). */
export const activeFilters = (f: HymnFilters) => FILTER_KEYS.filter((k) => f[k] !== "any")

/** What the filters need to know beyond the hymn itself. */
export type FilterContext = { uploadStatus: (slug: string) => { status?: string } | undefined; isShared: (slug: string) => boolean; now?: number }

export function matchesFilters(h: HymnSummary, f: HymnFilters, ctx: FilterContext): boolean {
  const open = toReview(h)
  if (f.review === "done" && open) return false
  if (f.review === "todo" && !open) return false
  if (f.review === "flags" && !h.flagged.length) return false
  if (f.review === "lyrics" && (h.lyricsReviewed || !h.corrections.length)) return false
  if (f.kind === "score" && h.kind === "lyrics") return false
  if (f.kind === "lyrics" && h.kind !== "lyrics") return false
  if (f.exalto !== "any") {
    const up = ctx.uploadStatus(h.slug)
    if (f.exalto === "out" ? up : !up) return false
    if (f.exalto !== "in" && f.exalto !== "out" && (up?.status ?? "draft") !== f.exalto) return false
  }
  if (f.shared !== "any" && ctx.isShared(h.slug) !== (f.shared === "shared")) return false
  if (f.changed !== "any") {
    const now = ctx.now ?? Date.now()
    const since = f.changed === "today" ? new Date(now).setHours(0, 0, 0, 0) : now - Number(f.changed) * 86_400_000
    if (h.updatedAt < since) return false
  }
  return true
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true })
export function sortHymns<T extends HymnSummary>(list: T[], sort: HymnFilters["sort"]): T[] {
  if (sort === "recent") return [...list].sort((a, b) => b.updatedAt - a.updatedAt)
  if (sort === "title") return [...list].sort((a, b) => collator.compare(a.title, b.title))
  if (sort === "review") return [...list].sort((a, b) => toReview(b) - toReview(a) || b.updatedAt - a.updatedAt)
  return [...list].sort((a, b) => (b.kind === "lyrics" ? -1 : b.measures) - (a.kind === "lyrics" ? -1 : a.measures))
}
