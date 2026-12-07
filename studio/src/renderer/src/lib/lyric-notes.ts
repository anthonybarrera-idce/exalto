/**
 * Keep the syllables on the notes in step with the lyrics: when a word is changed in the lyrics, the
 * same word under the notes changes too, so a wording fix is made once.
 *
 * The lyrics hold whole words; the notes hold each word split over its notes (verse 1 and the chorus on
 * the score's own notes, each later verse on its own pages). An edited word is found on the notes by
 * where it sits in its section, not by its spelling alone, so only that occurrence changes.
 *
 * A word is left alone, and reported, when it can't be placed safely:
 * - it would need a different number of syllables than it has notes,
 * - words were added or removed around it (which note each syllable falls on is no longer known),
 * - its section couldn't be found on the notes.
 */
import { syllabify } from "@/lib/ai-spellcheck"
import type { LyricSection, Note, Page } from "@/lib/studio"

const PRE = /^[¡¿"“‘'(\[—–-]*/u
const POST = /[.,;:!?"”’')\]…—–-]*$/u

/** A word with its punctuation taken off the ends: "¡Señor," → ["¡", "Señor", ","]. */
function parts(token: string): [pre: string, core: string, post: string] {
  const pre = PRE.exec(token)?.[0] ?? ""
  const rest = token.slice(pre.length)
  const post = POST.exec(rest)?.[0] ?? ""
  return [pre, rest.slice(0, rest.length - post.length), post]
}
const norm = (token: string) => parts(token)[1].normalize("NFC").toLowerCase()
const wordsOf = (s: LyricSection) => s.lines.flatMap((l) => l.split(/\s+/)).filter((w) => norm(w))

/** Pairs of matching places in two lists, in order (longest common subsequence). */
function align<A, B>(a: A[], b: B[], same: (x: A, y: B) => boolean): [number, number][] {
  const n = a.length
  const m = b.length
  const len = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = same(a[i], b[j]) ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1])
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (same(a[i], b[j])) out.push([i++, j++])
    else if (len[i + 1][j] >= len[i][j + 1]) i++
    else j++
  }
  return out
}

/** A word as sung: the notes carrying its syllables, in order. */
type Sung = { notes: Note[]; word: string }

/** The words under a line of notes. A word with a syllable missing (a broken chain) is not offered. */
function sungWords(pages: Page[]): Sung[] {
  const notes = pages.flatMap((p) => p.measures.flatMap((m) => m.soprano.filter((n) => n.syllable)))
  const joins = (n: Note) => n.syllabic === "begin" || n.syllabic === "middle"
  const out: Sung[] = []
  for (let i = 0; i < notes.length; ) {
    let j = i
    while (joins(notes[j]) && j + 1 < notes.length) j++
    const group = notes.slice(i, j + 1)
    i = j + 1
    if (joins(group[group.length - 1])) continue
    out.push({ notes: group, word: norm(group.map((n) => n.syllable).join("")) })
  }
  return out
}

/** Split `core` over `count` notes: at the same letters as before when the length is unchanged, else by the rules of the language. */
function split(core: string, old: string[], count: number): string[] | null {
  if (count === 1) return [core]
  const oldLen = old.reduce((a, s) => a + s.length, 0)
  if (core.length === oldLen) {
    let at = 0
    return old.map((s) => core.slice(at, (at += s.length)))
  }
  const fresh = syllabify(core)
  return fresh.length === count ? fresh : null
}

export type LyricSync = {
  pages: Page[]
  /** The pages of verses 2+ (see HymnDetail.transcription) */
  extra: Page[][]
  /** Words changed on the notes */
  changed: number
  /** Edited words that were not put on the notes (as they now read in the lyrics) */
  skipped: string[]
}

/** Put the word edits made between `before` and `after` onto the notes' syllables. */
export function lyricsToNotes(pages: Page[], extra: Page[][], before: LyricSection[], after: LyricSection[]): LyricSync {
  const next: Page[] = structuredClone(pages)
  const nextExtra: Page[][] = structuredClone(extra)
  const lines = [next, ...nextExtra].map(sungWords)
  let changed = 0
  const skipped: string[] = []
  // (sections added, removed or reordered: nothing to compare word by word)
  if (before.length !== after.length || before.some((s, i) => s.type !== after[i].type)) return { pages: next, extra: nextExtra, changed, skipped }

  before.forEach((sec, si) => {
    const was = wordsOf(sec)
    const now = wordsOf(after[si])
    if (was.join(" ") === now.join(" ")) return
    // The edits: stretches between unchanged words. Same number of words on both sides = each was replaced.
    const kept = align(was, now, (x, y) => x === y)
    const edits: [from: number, to: string][] = []
    ;[...kept, [was.length, now.length] as [number, number]].reduce(
      ([a, b], [i, j]) => {
        if (i - a === j - b) for (let k = 0; k < i - a; k++) edits.push([a + k, now[b + k]])
        else skipped.push(...now.slice(b, j))
        return [i + 1, j + 1] as [number, number]
      },
      [0, 0] as [number, number],
    )
    if (!edits.length) return

    // Which line of notes sings this section: the one sharing the most words, in order.
    const old = was.map(norm)
    let best: { line: Sung[]; at: Map<number, number> } | null = null
    for (const line of lines) {
      const hits = align(old, line, (w, g) => w === g.word)
      if (hits.length > (best?.at.size ?? 0)) best = { line, at: new Map(hits) }
    }
    if (!best || best.at.size < old.length / 2) return void skipped.push(...edits.map((e) => e[1]))

    for (const [from, to] of edits) {
      let g = best.at.get(from)
      if (g === undefined) {
        // The notes spell this word differently (it was read wrong there, or fixed in the lyrics only):
        // it is still this word when the words on both sides match and exactly one sits between them.
        const left = from === 0 ? -1 : best.at.get(from - 1)
        const right = from === old.length - 1 ? best.line.length : best.at.get(from + 1)
        if (left !== undefined && right !== undefined && right - left === 2) g = left + 1
      }
      const sung = g === undefined ? null : best.line[g]
      const [pre, core, post] = parts(to)
      const texts = sung?.notes.map((n) => n.syllable ?? "") ?? []
      const [oldPre, , oldPost] = parts(texts.join(""))
      // (the old syllables without the punctuation on the word's ends)
      const bare = texts.map((s, k) => s.slice(k === 0 ? oldPre.length : 0, s.length - (k === texts.length - 1 ? oldPost.length : 0)))
      const cut = sung && core ? split(core, bare, sung.notes.length) : null
      if (!sung || !cut) {
        skipped.push(to)
        continue
      }
      // Punctuation follows the lyrics when it was edited there, else stays as it is on the notes.
      const [wasPre, , wasPost] = parts(was[from])
      cut[0] = (wasPre === pre ? oldPre : pre) + cut[0]
      cut[cut.length - 1] += wasPost === post ? oldPost : post
      sung.notes.forEach((n, k) => (n.syllable = cut[k]))
      sung.word = norm(to)
      changed++
    }
  })
  return { pages: next, extra: nextExtra, changed, skipped }
}
