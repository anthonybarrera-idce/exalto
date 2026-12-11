/** Tests for My hymns' filter settings (lib/hymn-filters.ts). */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { FILTER_KEYS, FILTER_OPTIONS, NO_FILTERS, SORTS, activeFilters, matchesFilters, sortHymns } from "./hymn-filters.ts"
type H = Parameters<typeof matchesFilters>[0]

const DAY = 86_400_000
const NOW = new Date(2026, 11, 10, 15).getTime()
const hymn = (slug: string, p: Partial<H> = {}): H => ({
  slug, title: slug, bpm: 90, measures: 16, key_fifths: 0, time_signature: "4/4", corrections: [], flagged: [], warnings: [], files: {}, updatedAt: NOW, workflow: null, ...p,
})
const list = [
  hymn("Bendito", { measures: 32, updatedAt: NOW - 40 * DAY }),
  hymn("amor", { flagged: [{ page: 1, x: 0, y: 0, pitch: "C4" }], updatedAt: NOW - 3 * DAY }),
  hymn("Cristo", { kind: "lyrics", corrections: [{ from: "a", to: "b" }] }),
  hymn("Dios", { corrections: [{ from: "a", to: "b" }], lyricsReviewed: true, updatedAt: NOW - 10 * DAY }),
]
const up: Record<string, { status?: string }> = { Bendito: { status: "published" }, Dios: {} }
const ctx = { uploadStatus: (s: string) => up[s], isShared: (s: string) => s === "amor", now: NOW }
const pick = (f: Partial<typeof NO_FILTERS>) => list.filter((h) => matchesFilters(h, { ...NO_FILTERS, ...f }, ctx)).map((h) => h.slug)

test("no filters keep everything", () => {
  assert.deepEqual(pick({}), ["Bendito", "amor", "Cristo", "Dios"])
  assert.deepEqual(activeFilters(NO_FILTERS), [])
})

test("review: done, not done, flagged notes, lyrics to check", () => {
  assert.deepEqual(pick({ review: "done" }), ["Bendito", "Dios"])
  assert.deepEqual(pick({ review: "todo" }), ["amor", "Cristo"])
  assert.deepEqual(pick({ review: "flags" }), ["amor"])
  assert.deepEqual(pick({ review: "lyrics" }), ["Cristo"])
})

test("type, Exalto (with status; no status counts as draft), sharing, last changed", () => {
  assert.deepEqual(pick({ kind: "lyrics" }), ["Cristo"])
  assert.deepEqual(pick({ kind: "score" }), ["Bendito", "amor", "Dios"])
  assert.deepEqual(pick({ exalto: "in" }), ["Bendito", "Dios"])
  assert.deepEqual(pick({ exalto: "out" }), ["amor", "Cristo"])
  assert.deepEqual(pick({ exalto: "published" }), ["Bendito"])
  assert.deepEqual(pick({ exalto: "draft" }), ["Dios"])
  assert.deepEqual(pick({ shared: "shared" }), ["amor"])
  assert.deepEqual(pick({ changed: "today" }), ["Cristo"])
  assert.deepEqual(pick({ changed: "7" }), ["amor", "Cristo"])
  assert.deepEqual(pick({ changed: "30", review: "done" }), ["Dios"])
})

test("sort: recent, title (accents and case ignored), most to review, longest", () => {
  assert.deepEqual(sortHymns(list, "recent").map((h) => h.slug), ["Cristo", "amor", "Dios", "Bendito"])
  assert.deepEqual(sortHymns(list, "title").map((h) => h.slug), ["amor", "Bendito", "Cristo", "Dios"])
  assert.deepEqual(sortHymns(list, "review").map((h) => h.slug)[2], "Dios")
  assert.equal(sortHymns(list, "measures")[0].slug, "Bendito")
  assert.equal(sortHymns(list, "measures")[3].slug, "Cristo")
})

test("every filter and sort option has English and Spanish text", () => {
  const src = readFileSync(new URL("./i18n.ts", import.meta.url), "utf8")
  const keys = ["filters.button", "filters.clear", "filters.remove", "filters.any", "filters.sort", ...SORTS.map((s) => `filters.sort.${s}`)]
  for (const k of FILTER_KEYS) keys.push(`filters.${k}`, ...FILTER_OPTIONS[k].filter((v) => v !== "any").map((v) => `filters.${k}.${v}`))
  for (const k of keys) assert.equal(src.split(`"${k}":`).length - 1, 2, k)
})
