/**
 * Words → the syllables to put under notes, for "Sing the words" (components/sing-along.tsx).
 *
 * Spanish follows the same rules as the rest of Studio (lib/ai-spellcheck.ts `syllabify`), and marks
 * sinalefa: a word ending in a vowel followed by one starting with a vowel ("de amor", "que el") is
 * usually sung on one note, so those two syllables may share a note. English is split by spelling rules
 * and a short list of hymn words; it is a best guess, shown for review before anything is applied.
 * A word typed with hyphens ("Can-ta-d") is split exactly there.
 */
import { syllabify as syllabifyEs } from "../ai-spellcheck.ts"

export type Lang = "es" | "en"

export type Syllable = {
  /** As it goes under the note, punctuation included */
  text: string
  /** The word continues on the next syllable */
  joins: boolean
  /** Sinalefa: this syllable may share a note with the next one */
  elides: boolean
  /** How likely that sharing is, 0..1 (same vowel and short unstressed words most; across a comma least) */
  elideWeight: number
}

const PRE = /^[¡¿"“‘'(\[—–-]*/u
const POST = /[.,;:!?"”’')\]…—–-]*$/u
const LETTER = /\p{L}/u

/** "¡Señor," → ["¡", "Señor", ","] */
export function parts(token: string): [pre: string, core: string, post: string] {
  const pre = PRE.exec(token)?.[0] ?? ""
  const rest = token.slice(pre.length)
  const post = POST.exec(rest)?.[0] ?? ""
  return [pre, rest.slice(0, rest.length - post.length), post]
}

// ---- English
const EN_WORDS: Record<string, string> = Object.fromEntries(
  [
    "ev-ery", "ev-ery-thing", "ev-ery-one", "heav-en", "heav-ens", "heav-en-ly", "je-sus", "a-maz-ing", "sav-ior", "sav-iour",
    "glo-ry", "glo-ri-ous", "ho-ly", "spir-it", "be-ing", "peo-ple", "beau-ty", "beau-ti-ful", "al-le-lu-ia", "hal-le-lu-jah",
    "ho-san-na", "a-men", "prayer", "prayers", "pow-er", "flow-er", "tow-er", "our", "hour", "fire", "de-sire", "en-tire",
    "cre-ate", "cre-a-tion", "cre-a-tor", "re-deem-er", "fa-ther", "moth-er", "broth-er", "oth-er", "an-oth-er", "nev-er",
    "ev-er", "for-ev-er", "riv-er", "cov-er", "o-ver", "giv-en", "ris-en", "driv-en", "sev-en", "o-pen", "bro-ken", "cho-sen",
    "wor-ship", "prais-es", "voic-es", "bless-ed", "wretch-ed", "cru-ci-fied", "vic-to-ry", "mer-cy", "wor-thy", "might-y",
    "al-might-y", "eye", "eyes", "one", "once", "done", "gone", "come", "some", "love", "loved", "a-bove", "give", "live",
    "have", "are", "were", "there", "where", "here", "through", "though", "thou", "thee", "thine", "the", "be", "he", "she", "me", "we",
    "qui-et", "li-on", "zi-on", "si-on", "is-ra-el", "em-man-u-el", "im-man-u-el", "je-ru-sa-lem", "beth-le-hem", "gal-i-lee",
    "cal-va-ry", "trin-i-ty", "mag-ni-fy", "glo-ri-fy", "pu-ri-fy", "re-joice", "a-rise", "a-wake", "a-dore", "a-lone", "a-bide",
    "a-way", "a-gain", "a-round", "be-fore", "be-hold", "be-lieve", "be-cause", "be-yond", "to-day", "to-geth-er", "with-in",
    "with-out", "un-to", "in-to", "up-on", "sal-va-tion", "foun-da-tion", "na-tion", "na-tions", "gen-er-a-tion", "pre-cious",
    "gra-cious", "right-eous", "king-dom", "free-dom", "wis-dom", "wa-ter", "wa-ters", "an-gel", "an-gels", "gos-pel", "peo-ples",
    "lit-tle", "hum-ble", "tem-ple", "trou-ble", "trou-bles", "bi-ble", "a-ble", "ta-ble", "sim-ple", "ho-li-ness", "hap-pi-ness",
  ].map((w) => [w.replaceAll("-", ""), w]),
)
const EN_DIGRAPHS = new Set(["ch", "sh", "th", "ph", "wh", "gh", "ck", "ng", "qu"])
const EN_BLENDS = new Set(["bl", "br", "cl", "cr", "dr", "fl", "fr", "gl", "gr", "pl", "pr", "sc", "sk", "sl", "sm", "sn", "sp", "st", "sw", "tr", "tw"])

/** Cut `word` at the same letter positions as the hyphenated `shape` ("heav-en"). */
function cutLike(word: string, shape: string): string[] {
  let at = 0
  return shape.split("-").map((p) => word.slice(at, (at += p.length)))
}

export function syllabifyEn(word: string): string[] {
  const low = word.toLowerCase().replace(/[’']/g, "'")
  const known = EN_WORDS[low] ?? (low.endsWith("s") && EN_WORDS[low.slice(0, -1)] ? EN_WORDS[low.slice(0, -1)] + "s" : undefined)
  if (known) return cutLike(word, known)
  const n = low.length
  const isV = (i: number) => {
    const c = low[i]
    if ("aeiou".includes(c)) return true
    // y is a vowel unless it starts the word or a syllable before a vowel ("yes", "be-yond")
    return c === "y" && i > 0 && !("aeiou".includes(low[i + 1] ?? "") && "aeiou".includes(low[i - 1] ?? "x"))
  }
  const vowel = Array.from({ length: n }, (_, i) => isV(i))
  const count = () => vowel.filter((v, i) => v && !vowel[i - 1]).length
  // Silent endings: "-e" (but "-le" after a consonant sounds: ta-ble), "-ed" (but want-ed), "-es" (but prais-es).
  if (count() > 1) {
    if (low.endsWith("e") && !vowel[n - 2] && !(low.endsWith("le") && n > 2 && !vowel[n - 3])) vowel[n - 1] = false
    else if (low.endsWith("ed") && !vowel[n - 3] && !"td".includes(low[n - 3])) vowel[n - 2] = false
    else if (low.endsWith("es") && !vowel[n - 3] && !/(s|x|z|ch|sh|c|g)$/.test(low.slice(0, -2))) vowel[n - 2] = false
  }
  // Vowel groups, breaking the pairs that are two sounds ("li-on", "glo-ri-a"; not "na-tion").
  const groups: [number, number][] = []
  for (let i = 0; i < n; ) {
    if (!vowel[i]) {
      i++
      continue
    }
    let j = i + 1
    while (j < n && vowel[j]) {
      const pair = low[j - 1] + low[j]
      const soft = "tcsx".includes(low[j - 2] ?? "") && pair === "io"
      if (["ia", "io", "ua", "uo", "eo", "iu", "ya"].includes(pair) && !soft && low[j - 2] !== "q" && !(pair === "ua" && low[j - 2] === "g")) break
      j++
    }
    groups.push([i, j])
    i = j
  }
  if (groups.length <= 1) return [word]
  const cuts: number[] = []
  for (let g = 0; g + 1 < groups.length; g++) {
    const e1 = groups[g][1]
    const s2 = groups[g + 1][0]
    const cons = low.slice(e1, s2)
    const k = cons.length
    // An ending that is its own syllable keeps the consonants before it: want-ed, bless-ing (but run-ning).
    const suffix = g === groups.length - 2 && /^(ed|ing|est|eth)$/.test(low.slice(s2))
    if (k <= 1) cuts.push(e1)
    else if (suffix && cons[k - 1] !== cons[k - 2]) cuts.push(s2)
    else if (k === 2) cuts.push(EN_DIGRAPHS.has(cons) ? (cons === "ck" || cons === "ng" ? s2 : e1) : EN_BLENDS.has(cons) && g === 0 && e1 === 1 ? e1 : e1 + 1)
    else cuts.push(EN_DIGRAPHS.has(cons.slice(0, 2)) ? e1 + 2 : EN_DIGRAPHS.has(cons.slice(-2)) || EN_BLENDS.has(cons.slice(-2)) ? s2 - 2 : e1 + 1)
  }
  const out: string[] = []
  let last = 0
  for (const c of cuts) (out.push(word.slice(last, c)), (last = c))
  out.push(word.slice(last))
  return out.filter(Boolean)
}

// ---- Spanish sinalefa
const ES_VOWEL = /[aeiouáéíóúü]/i
const WEAK_WORDS = new Set(["de", "que", "la", "le", "lo", "me", "mi", "se", "te", "tu", "su", "y", "a", "e", "o", "u", "no", "ni", "si"])
const endsInVowel = (core: string) => {
  const c = core.slice(-1).toLowerCase()
  return ES_VOWEL.test(c) || (c === "y" && (core.length === 1 || ES_VOWEL.test(core.slice(-2, -1))))
}
const startsWithVowel = (core: string) => {
  const low = core.toLowerCase()
  if (low === "y") return true
  // (a silent h; "hie-" and "hue-" start with a consonant sound)
  const s = low.startsWith("h") ? (/^h[iu]e/.test(low) ? "" : low.slice(1)) : low
  return !!s && ES_VOWEL.test(s[0])
}

/** One word's syllables: at its own hyphens when it has them, else by the language's rules. */
export function splitWord(core: string, lang: Lang): string[] {
  if (/[-‐‑]/.test(core)) return core.split(/[-‐‑]+/).filter(Boolean)
  return lang === "en" ? syllabifyEn(core) : syllabifyEs(core)
}

/** The syllables of a text, in order, each knowing whether its word continues and whether it may share a note with the next. */
export function syllables(text: string, lang: Lang): Syllable[] {
  const out: Syllable[] = []
  /** For each word: its bare text, where its last syllable is, and the punctuation after it. */
  const words: { core: string; last: number; post: string }[] = []
  for (const token of text.split(/\s+/).filter(Boolean)) {
    if (!LETTER.test(token)) {
      // A dash or other mark standing alone stays with the word before it.
      if (out.length) out[out.length - 1].text += ` ${token}`
      continue
    }
    const [pre, core, post] = parts(token)
    const cut = splitWord(core, lang)
    cut[0] = pre + cut[0]
    cut[cut.length - 1] += post
    cut.forEach((s, k) => out.push({ text: s, joins: k < cut.length - 1, elides: false, elideWeight: 0 }))
    words.push({ core: core.replace(/[-‐‑]/g, ""), last: out.length - 1, post })
  }
  if (lang === "es") {
    // Inside a word, two vowels the rules keep apart are sometimes printed on one note ("sea", "Jeho-vá"): possible, less likely.
    for (let k = 0; k + 1 < out.length; k++) {
      if (out[k].joins && ES_VOWEL.test(out[k].text.slice(-1)) && /^h?[aeiouáéíóúü]/i.test(out[k + 1].text)) (out[k].elides = true), (out[k].elideWeight = 0.3)
    }
    for (let w = 0; w + 1 < words.length; w++) {
      const a = words[w]
      const b = words[w + 1]
      if (!endsInVowel(a.core) || !startsWithVowel(b.core)) continue
      const s = out[a.last]
      s.elides = true
      const bare = (c: string) => c.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
      const same = bare(a.core.slice(-1)) === bare(b.core.replace(/^h/i, "")[0] ?? "")
      const stressed = /[áéíóú]$/i.test(a.core) || /^h?[áéíóú]/i.test(b.core)
      s.elideWeight = Math.max(0.05, Math.min(1, 0.5 + (same ? 0.25 : 0) + (WEAK_WORDS.has(a.core.toLowerCase()) || WEAK_WORDS.has(b.core.toLowerCase()) ? 0.2 : 0) - (a.post ? 0.3 : 0) - (stressed ? 0.2 : 0)))
    }
  }
  return out
}
