/**
 * Fix the spelling of the syllables under the notes from the hymn's lyrics, after "Read words again".
 *
 * The slides are read by OCR, which drops accents and ñ, misreads a letter, or gets a capital wrong.
 * The lyrics were corrected by a person. Each line of notes (verse 1 with the chorus on the score's own
 * notes, each later verse on its own pages) is lined up word by word with its part of the lyrics, in
 * order and allowing for words missing on either side, so one bad word doesn't shift the rest.
 *
 * - A word that differs from the lyrics only in spelling takes the lyrics' spelling, on the same notes.
 *   The punctuation on its ends stays as the slide has it: the slide often prints a repeated phrase once
 *   where the lyrics write it out, so which comma belongs to which word isn't known.
 * - A word the slide's reading broke in two ("a leluya") is joined when the two halves spell the lyrics' word.
 * - A word that is really different is left as it was read and reported, never guessed.
 * - A line of notes that mostly doesn't match its lyrics is left alone altogether.
 */
import type { LyricSection, Note, Page } from "./studio"
import { parts, splitWord, type Lang } from "./sing/syllables.ts"

/** One word under the notes: the pieces of syllables that spell it. A note holds two pieces when two words share it ("te ho"). */
type Sung = { at: { note: Note; key: string; piece: number }[]; text: string; /** How it read when the slide's reading had it in two halves */ joined?: string }

const LETTERS = /[^\p{L}\p{N}]/gu
/** For comparing: no accents, no capitals, letters only ("¡Señor," → "senor"). */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(LETTERS, "")

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/**
 * How two words compare: "same" apart from accents, capitals and punctuation; "close" when a letter or
 * two were misread (only in words long enough for that to be told from a different word); else "other".
 */
export function likeness(a: string, b: string): "same" | "close" | "other" {
  const x = fold(a)
  const y = fold(b)
  if (x === y) return "same"
  const len = Math.max(x.length, y.length)
  const d = distance(x, y)
  return (d === 1 && len >= 4) || (d === 2 && len >= 7) ? "close" : "other"
}

/** The words under a line of notes, with the notes that carry them. `line`: 0 = the score's own notes, k = verse k+1. */
function sungWords(pages: Page[], line: number): Sung[] {
  const out: Sung[] = []
  let open: Sung | null = null
  pages.forEach((p, pi) =>
    p.measures.forEach((m, mi) =>
      m.soprano.forEach((note, ni) => {
        if (!note.syllable) return
        const key = `${line}:${pi}:${mi}:${ni}`
        note.syllable.split(" ").forEach((text, piece) => {
          if (!text) return
          if (!open || piece > 0) out.push((open = { at: [], text: "" }))
          open.at.push({ note, key, piece })
          open.text += text
        })
        if (note.syllabic !== "begin" && note.syllabic !== "middle") open = null
      }),
    ),
  )
  return out.filter((w) => fold(w.text))
}

/** Pair up two word lists in order. A pair is [sung index, lyrics index]; either is -1 where the other side has no word. */
function pair(sung: string[], lyrics: string[]): [number, number][] {
  const GAP = 1
  const cost = (i: number, j: number) => ({ same: 0, close: 0.5, other: 1.8 })[likeness(sung[i], lyrics[j])]
  const n = sung.length
  const m = lyrics.length
  const best = Array.from({ length: n + 1 }, () => new Float32Array(m + 1))
  for (let i = n; i >= 0; i--)
    for (let j = m; j >= 0; j--) {
      if (i === n && j === m) continue
      best[i][j] = Math.min(i < n && j < m ? cost(i, j) + best[i + 1][j + 1] : Infinity, i < n ? GAP + best[i + 1][j] : Infinity, j < m ? GAP + best[i][j + 1] : Infinity)
    }
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < n || j < m; ) {
    const here = best[i][j]
    if (i < n && j < m && Math.abs(cost(i, j) + best[i + 1][j + 1] - here) < 1e-4) out.push([i++, j++])
    else if (i < n && Math.abs(GAP + best[i + 1][j] - here) < 1e-4) out.push([i++, -1])
    else out.push([-1, j++])
  }
  return out
}

/** `core` over the same notes as before: cut at the same letters when the length is unchanged, else by the language's rules. */
function cut(core: string, old: string[], lang: Lang): string[] | null {
  if (old.length === 1) return [core]
  if (core.length === old.reduce((a, s) => a + s.length, 0)) {
    let at = 0
    return old.map((s) => core.slice(at, (at += s.length)))
  }
  const fresh = splitWord(core, lang)
  return fresh.length === old.length ? fresh : null
}

export type SpellFix = { /** 0 = verse 1 and the chorus, k = verse k+1 */ line: number; was: string; now: string }
export type SpellFlag = {
  line: number
  sung: string
  /** What the lyrics have there (two words when the reading ran them together); null when they have nothing */
  lyrics: string | null
  /** The notes the word is on */
  keys: string[]
  /** The lyrics' words on those same notes, ready to use: for each note, which word on it (`piece`) becomes `text`. Absent when they don't fit the notes. */
  fix?: { key: string; piece: number; text: string }[]
}
export type Spelling = {
  pages: Page[]
  /** The pages of verses 2+ */
  extra: Page[][]
  fixes: SpellFix[]
  flags: SpellFlag[]
  /** Notes whose syllable was corrected / left as read though the lyrics differ: `line:page:measure:note` (soprano) */
  fixed: Set<string>
  flagged: Set<string>
  /** Lines of notes left alone because they didn't match their lyrics */
  unmatched: number[]
}

const ENDS_IN_VOWEL = /[aeiouáéíóúü]$/i
const STARTS_WITH_VOWEL = /^h?[aeiouáéíóúü]/i
/**
 * The syllables of `cores` over `count` notes, or null when they don't fit. In Spanish, one syllable too
 * many still fits when exactly one pair of the words meets vowel to vowel: those share a note ("ve en").
 */
function place(cores: string[], count: number, lang: Lang): string[] | null {
  const syl = cores.map((c) => splitWord(c, lang))
  const flat = syl.flat()
  if (flat.length === count) return flat
  if (flat.length !== count + 1 || lang !== "es") return null
  const meets: number[] = []
  for (let w = 0, k = 0; w + 1 < syl.length; w++) {
    k += syl[w].length
    if (ENDS_IN_VOWEL.test(cores[w]) && STARTS_WITH_VOWEL.test(cores[w + 1])) meets.push(k)
  }
  if (meets.length !== 1) return null
  const b = meets[0]
  return [...flat.slice(0, b - 1), `${flat[b - 1]} ${flat[b]}`, ...flat.slice(b + 1)]
}

/** The key `Spelling.fixed` / `.flagged` use for a soprano note. */
export const noteKey = (line: number, page: number, measure: number, note: number) => `${line}:${page}:${measure}:${note}`

/** The lyrics sung on each line of notes: verse 1 with the chorus and bridge, then each later verse alone. */
function lyricsByLine(lyrics: LyricSection[], lines: number): string[][] {
  const words = (secs: LyricSection[]) => secs.flatMap((s) => s.lines.flatMap((l) => l.split(/\s+/))).filter((w) => fold(w))
  const verses = lyrics.filter((s) => s.type === "verse")
  const first = verses[0]
  return Array.from({ length: lines }, (_, k) => (k === 0 ? words(lyrics.filter((s) => s.type !== "verse" || s === first)) : verses[k] ? words([verses[k]]) : []))
}

/** Correct the spelling of the syllables on the notes from the lyrics. Nothing given is changed; the result holds copies. */
export function spellFromLyrics(pages: Page[], extra: Page[][], lyrics: LyricSection[], lang: Lang = "es"): Spelling {
  const out: Spelling = { pages: structuredClone(pages), extra: structuredClone(extra), fixes: [], flags: [], fixed: new Set(), flagged: new Set(), unmatched: [] }
  const lines = [out.pages, ...out.extra]
  const texts = lyricsByLine(lyrics, lines.length)
  lines.forEach((linePages, line) => {
    const sung = sungWords(linePages, line)
    const words = texts[line]
    if (!sung.length || !words.length) return
    const pairs = pair(sung.map((s) => s.text), words)
    const matched = pairs.filter(([i, j]) => i >= 0 && j >= 0 && likeness(sung[i].text, words[j]) !== "other").length
    if (matched < sung.length / 2) return void out.unmatched.push(line)
    // Words read past either end of the lyrics (a part the lyrics don't have) are not reported.
    const firstHit = pairs.findIndex(([i, j]) => i >= 0 && j >= 0)
    const lastHit = pairs.findLastIndex(([i, j]) => i >= 0 && j >= 0)
    const flag = (s: Sung, at: number, j: number) => {
      const made: SpellFlag = { line, sung: s.text, lyrics: j < 0 ? null : words[j], keys: [...new Set(s.at.map((a) => a.key))] }
      if (j >= 0) {
        // What to offer instead: the lyrics' word, or it with a neighbour the notes have no word for
        // (two words read as one), whichever is nearest to what was read and fits the notes.
        const lone = (k: number) => pairs[k]?.[0] === -1
        const tries = [[j], ...(lone(at + 1) ? [[j, j + 1]] : []), ...(lone(at - 1) ? [[j - 1, j]] : [])]
          .map((js) => js.map((k) => parts(words[k])[1]))
          .map((cores) => ({ cores, far: distance(fold(s.text), fold(cores.join(""))) }))
          .sort((a, b) => a.far - b.far)
        const [pre, , post] = parts(s.text)
        for (const { cores } of tries) {
          const texts = place(cores, s.at.length, lang)
          if (!texts) continue
          texts[0] = pre + texts[0]
          texts[texts.length - 1] += post
          made.lyrics = cores.join(" ")
          made.fix = s.at.map((a, k) => ({ key: a.key, piece: a.piece, text: texts[k] }))
          break
        }
      }
      out.flags.push(made)
      s.at.forEach((a) => out.flagged.add(a.key))
    }
    pairs.forEach(([i, j], at) => {
      if (i < 0) return
      let s = sung[i]
      if (j < 0) {
        // A word read in two halves: this one has no word in the lyrics, and with the next it spells the next one's.
        const [i2, j2] = pairs[at + 1] ?? [-1, -1]
        if (i2 >= 0 && j2 >= 0 && likeness(sung[i2].text, words[j2]) !== "same" && likeness(s.text + sung[i2].text, words[j2]) === "same") {
          const half = sung[i2]
          const last = s.at[s.at.length - 1].note
          const first = half.at[0].note
          if (last !== first) {
            last.syllabic = last.syllabic === "end" ? "middle" : last.syllabic === "single" ? "begin" : last.syllabic
            first.syllabic = first.syllabic === "begin" ? "middle" : first.syllabic === "single" ? "end" : first.syllabic
          }
          sung[i2] = { at: [...s.at, ...half.at], text: s.text + half.text, joined: `${s.text} ${half.text}` }
          return
        }
        return void (at > firstHit && at < lastHit && flag(s, at, -1))
      }
      const want = words[j]
      const [, core] = parts(want)
      const [oldPre, oldCore, oldPost] = parts(s.text)
      const mended = () => s.joined && (out.fixes.push({ line, was: s.joined, now: s.text }), s.at.forEach((a) => out.fixed.add(a.key)))
      if (oldCore === core) return void mended()
      if (likeness(s.text, want) === "other") return void flag(s, at, j)
      // The pieces of syllables that spell the word, without the punctuation on its ends.
      const pieces = s.at.map((a) => a.note.syllable!.split(" ")[a.piece])
      const bare = pieces.map((p, k) => p.slice(k === 0 ? oldPre.length : 0, p.length - (k === pieces.length - 1 ? oldPost.length : 0)))
      const fresh = cut(core, bare, lang)
      if (!fresh) return void flag(s, at, j)
      fresh[0] = oldPre + fresh[0]
      fresh[fresh.length - 1] += oldPost
      s.at.forEach((a, k) => {
        const all = a.note.syllable!.split(" ")
        all[a.piece] = fresh[k]
        a.note.syllable = all.join(" ")
        out.fixed.add(a.key)
      })
      out.fixes.push({ line, was: s.joined ?? s.text, now: oldPre + core + oldPost })
    })
  })
  return out
}
