/**
 * Run with `npm test` in studio/ (Node's own test runner; these files import nothing from the app's
 * "@/…" paths at run time, so they need no bundler).
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { groupBars } from "../notes.ts"
import type { Note, Page } from "../studio"
import { align, type AlignNote } from "./align.ts"
import { analyse, estimateLag, onsetAt, sungBetween } from "./onsets.ts"
import { syllabifyEn, syllables } from "./syllables.ts"
import { applyProposal, place, sungNotes, wordNote } from "./timeline.ts"

const texts = (s: string, lang: "es" | "en" = "es") => syllables(s, lang).map((x) => x.text + (x.joins ? "-" : ""))

// ---- splitting
test("Spanish words split by syllable, punctuation kept on the ends", () => {
  assert.deepEqual(texts("¡Cantad al Señor,"), ["¡Can-", "tad", "al", "Se-", "ñor,"])
  assert.deepEqual(texts("alegría cielo guerra"), ["a-", "le-", "grí-", "a", "cie-", "lo", "gue-", "rra"])
  assert.deepEqual(texts("Jehová reina"), ["Je-", "ho-", "vá", "rei-", "na"])
})

test("a word typed with hyphens is split exactly there", () => {
  assert.deepEqual(texts("Can-ta-d glo-ria"), ["Can-", "ta-", "d", "glo-", "ria"])
})

test("sinalefa is marked between a final and an initial vowel, not otherwise", () => {
  const s = syllables("de amor que el mi alma canta hoy y es", "es")
  const elides = s.filter((x) => x.elides).map((x) => x.text)
  assert.deepEqual(elides, ["de", "que", "mi", "ta", "hoy", "y"])
  // a silent h still joins; "hie-" does not; a consonant never does
  assert.equal(syllables("la hora", "es")[0].elides, true)
  assert.equal(syllables("la hierba", "es")[0].elides, false)
  assert.equal(syllables("al amor", "es")[0].elides, false)
  // across a comma it is less likely than inside a phrase
  assert.ok(syllables("canto, alma", "es")[1].elideWeight < syllables("canto alma", "es")[1].elideWeight)
})

test("two vowels of one word may share a note when there is a note too few (sea), but stay apart otherwise", () => {
  assert.deepEqual(texts("sea"), ["se-", "a"])
  const fits = align([{ dur: 1 }, { dur: 1 }, { dur: 1 }], syllables("sea mi", "es"))
  assert.deepEqual(fits.notes.map((n) => n.text), ["se", "a", "mi"])
  const tight = align([{ dur: 1 }, { dur: 1 }], syllables("sea mi", "es"))
  assert.deepEqual(tight.notes.map((n) => n.text), ["sea", "mi"])
})

test("English has no sinalefa and splits common hymn words", () => {
  assert.ok(syllables("the earth to every", "en").every((x) => !x.elides))
  const en = (w: string) => syllabifyEn(w).join("-")
  assert.equal(en("Amazing"), "A-maz-ing")
  assert.equal(en("grace"), "grace")
  assert.equal(en("Jesus"), "Je-sus")
  assert.equal(en("heavenly"), "heav-en-ly")
  assert.equal(en("salvation"), "sal-va-tion")
  assert.equal(en("wonderful"), "won-der-ful")
  assert.equal(en("saved"), "saved")
  assert.equal(en("wanted"), "want-ed")
  assert.equal(en("praises"), "prais-es")
  assert.equal(en("table"), "ta-ble")
  assert.equal(en("glorious"), "glo-ri-ous")
  assert.equal(en("morning"), "morn-ing")
  assert.equal(en("beyond"), "be-yond")
  assert.deepEqual(texts("How sweet the sound,", "en"), ["How", "sweet", "the", "sound,"])
})

// ---- aligning
const quarters = (n: number): AlignNote[] => Array.from({ length: n }, () => ({ dur: 1 }))
const shown = (a: ReturnType<typeof align>) => a.notes.map((n) => (n.held ? "_" : n.text === null ? "" : n.text + (n.joins ? "-" : "")))

test("as many syllables as notes: one for one", () => {
  const a = align(quarters(5), syllables("Cantad al Señor", "es"))
  assert.deepEqual(shown(a), ["Can-", "tad", "al", "Se-", "ñor"])
  assert.deepEqual(a.left, [])
  assert.equal(a.empty, 0)
})

test("one for one even when a sinalefa would be possible", () => {
  const a = align(quarters(3), syllables("de amor", "es"))
  assert.deepEqual(shown(a), ["de", "a-", "mor"])
})

test("one syllable too many: the sinalefa shares a note", () => {
  const a = align(quarters(4), syllables("canto de amor", "es"))
  assert.deepEqual(shown(a), ["can-", "to", "de a-", "mor"])
  assert.equal(a.notes[2].merged, true)
  // the most likely pair is taken when there are several: "que el" before "vida, amor"
  const b = align(quarters(5), syllables("vida, amor que el", "es"))
  assert.deepEqual(shown(b), ["vi-", "da,", "a-", "mor", "que el"])
})

test("more syllables than notes and no sinalefa: the rest is reported, nothing is squeezed in", () => {
  const a = align(quarters(2), syllables("Cantad al Señor", "es"))
  assert.deepEqual(shown(a), ["Can-", "tad"])
  assert.deepEqual(a.left, ["al", "Se", "ñor"])
})

test("one note too many, no take: the melisma goes on the short notes, not across a rest or a repeated pitch", () => {
  const notes: AlignNote[] = [{ dur: 1 }, { dur: 0.5 }, { dur: 0.5 }, { dur: 2 }]
  assert.deepEqual(shown(align(notes, syllables("Santo es", "es"))), ["San-", "to", "_", "es"])
  const rest: AlignNote[] = [{ dur: 1 }, { dur: 0.5 }, { dur: 0.5, restBefore: true }, { dur: 1 }, { dur: 2 }]
  assert.notEqual(shown(align(rest, syllables("Santo es él", "es")))[2], "_")
  const repeat: AlignNote[] = [{ dur: 1 }, { dur: 0.5 }, { dur: 0.5, samePitch: true }, { dur: 1 }, { dur: 1 }]
  assert.notEqual(shown(align(repeat, syllables("Santo es él", "es")))[2], "_")
})

test("with a take, the note sung straight through is the held one", () => {
  const syl = syllables("Santo es él", "es")
  const take = (flat: number): AlignNote[] => [0, 1, 2, 3, 4].map((i) => ({ dur: 1, sung: true, onset: i === flat ? 0.02 : 0.9 }))
  assert.deepEqual(shown(align(take(1), syl)), ["San-", "_", "to", "es", "él"])
  assert.deepEqual(shown(align(take(3), syl)), ["San-", "to", "es", "_", "él"])
})

test("with a take, notes the singer left out stay empty and are counted", () => {
  const notes: AlignNote[] = [0, 1, 2, 3, 4, 5].map((i) => ({ dur: 1, sung: i < 3, onset: i < 3 ? 0.9 : 0 }))
  const a = align(notes, syllables("Cantad al", "es"))
  assert.deepEqual(shown(a), ["Can-", "tad", "al", "", "", ""])
  assert.equal(a.empty, 3)
})

test("far fewer words than notes, no take: they go at the start, one each", () => {
  const a = align(quarters(12), syllables("Cantad al", "es"))
  assert.deepEqual(shown(a).slice(0, 4), ["Can-", "tad", "al", ""])
  assert.equal(a.empty, 9)
})

// ---- the take
const RATE = 48000
/** A sung-like take: per syllable a short noisy consonant then a voiced tone; `legato` notes change pitch with no break. */
function sing(events: { at: number; dur: number; hz: number; legato?: boolean }[], total: number, delay = 0): Float32Array {
  const pcm = new Float32Array(Math.round(total * RATE))
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  let phase = 0
  for (const [k, e] of events.entries()) {
    // (a note slurred into the next one is not let go of)
    const slurs = !!events[k + 1]?.legato
    const a = Math.round((e.at + delay) * RATE)
    const n = Math.round(e.dur * RATE)
    for (let i = 0; i < n && a + i < pcm.length; i++) {
      const t = i / RATE
      phase += (2 * Math.PI * e.hz) / RATE
      const voiced = 0.5 * Math.sin(phase) + 0.25 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase)
      if (e.legato) pcm[a + i] = voiced
      else if (t < 0.04) pcm[a + i] = 0.25 * noise() * (t / 0.04)
      else pcm[a + i] = voiced * Math.min(1, (t - 0.04) / 0.03) * (slurs ? 1 : Math.min(1, (e.dur - t) / 0.05 + 0.2))
    }
  }
  for (let i = 0; i < pcm.length; i++) pcm[i] += 0.002 * noise()
  return pcm
}

test("a take: onsets are found on the notes that start a syllable, silence is told from singing, and the lag is measured", () => {
  const spb = 0.6
  const events = [
    { at: 0, dur: spb * 0.92, hz: 220 },
    { at: spb, dur: spb, hz: 247 },
    { at: 2 * spb, dur: spb * 0.92, hz: 262, legato: true },
    { at: 3 * spb, dur: spb * 0.92, hz: 247 },
    { at: 4 * spb, dur: spb * 0.92, hz: 220 },
  ]
  const env = analyse(sing(events, 6 * spb + 0.5, 0.12), RATE)
  const lag = estimateLag(env, events.map((e) => e.at))
  assert.ok(Math.abs(lag - 0.12) <= 0.05, `lag ${lag}`)
  const strength = events.map((e) => onsetAt(env, e.at + lag))
  assert.ok(strength[0] > 0.5 && strength[1] > 0.5 && strength[3] > 0.5 && strength[4] > 0.5, strength.join(" "))
  assert.ok(strength[2] < 0.35, `legato note ${strength[2]}`)
  assert.equal(sungBetween(env, 0.2 + lag, 0.5 + lag), true)
  assert.equal(sungBetween(env, 5 * spb + 0.2 + lag, 6 * spb + lag), false)
})

// ---- on a score
const note = (pitch: string, dur = 1, extra: Partial<Note> = {}): Note => ({ pitch, dur, tie: null, syllable: null, syllabic: null, ...extra })
const measure = (soprano: Note[]) => ({ soprano, alto: [], tenor: [], bass: [] })
function score(): Page[] {
  return [
    {
      time_signature: "4/4",
      measures: [
        measure([note("G4"), note("A4", 0.5), note("B4", 0.5), note("C5", 2)]),
        measure([note("C5", 2, { tie: "start" }), note("C5", 1, { tie: "stop" }), note("REST")]),
        measure([note("E4"), note("E4"), note("F4", 2)]),
      ],
    },
  ]
}

test("the sung notes of a stretch: ties count once, rests are skipped, measures can be picked", () => {
  const pages = score()
  const bars = groupBars(pages, 4)
  const all = sungNotes(pages, bars, "soprano", 0, 2, 4)
  assert.deepEqual(all.notes.map((n) => [n.pitch, n.beat, n.dur]), [["G4", 0, 1], ["A4", 1, 0.5], ["B4", 1.5, 0.5], ["C5", 2, 2], ["C5", 4, 3], ["E4", 8, 1], ["E4", 9, 1], ["F4", 10, 2]])
  assert.equal(all.len, 12)
  assert.equal(all.notes[5].restBefore, true)
  assert.equal(all.notes[6].samePitch, true)
  const last = sungNotes(pages, bars, "soprano", 2, 2, 4)
  assert.deepEqual(last.notes.map((n) => n.beat), [0, 1, 2])
})

test("a take over a stretch puts the words on its notes, and applying writes them with each syllable's place in its word", () => {
  const pages = score()
  const bars = groupBars(pages, 4)
  const stretch = sungNotes(pages, bars, "soprano", 0, 1, 4).notes
  const bpm = 100
  const spb = 60 / bpm
  // "San-to, san-to" on five notes: the singer slurs A4–B4 on "to,"
  const pcm = sing(stretch.map((n, k) => ({ at: n.beat * spb, dur: n.dur * spb * 0.95, hz: 200 + 20 * k, legato: k === 2 })), 9 * spb, 0.08)
  const got = place(stretch, syllables("Santo, santo", "es"), bpm, { pcm, rate: RATE })
  assert.deepEqual(got.notes.map((n) => (n.held ? "_" : n.text)), ["San", "to,", "_", "san", "to"])
  assert.ok(Math.abs(got.lag - 0.08) <= 0.05, `lag ${got.lag}`)
  applyProposal(pages, bars, null, "soprano", stretch, { text: got.notes.map((n) => n.text), joins: got.notes.map((n) => n.joins) }, 4)
  const m = pages[0].measures
  assert.deepEqual(m[0].soprano.map((n) => [n.syllable, n.syllabic]), [["San", "begin"], ["to,", "end"], [null, null], ["san", "begin"]])
  assert.deepEqual([m[1].soprano[0].syllable, m[1].soprano[0].syllabic, m[1].soprano[1].syllable], ["to", "end", null])
  // the measure outside the stretch is untouched
  assert.deepEqual(m[2].soprano.map((n) => n.syllable), [null, null, null])
})

test("a later verse's words go on that verse's own pages, which get the missing notes", () => {
  const pages = score()
  const bars = groupBars(pages, 4)
  const verse: Page[] = [{ measures: [measure([note("G4"), note("A4", 0.5)]), measure([note("C5", 3), note("REST")])] }]
  const stretch = sungNotes(pages, bars, "soprano", 0, 0, 4).notes
  applyProposal(pages, bars, verse, "soprano", stretch, { text: ["Glo", "ria", null, "ya"], joins: [true, false, false, false] }, 4)
  assert.deepEqual(verse[0].measures[0].soprano.map((n) => [n.pitch, n.syllable, n.syllabic]), [["G4", "Glo", "begin"], ["A4", "ria", "end"], ["B4", null, null], ["C5", "ya", "single"]])
  assert.equal(pages[0].measures[0].soprano[0].syllable, null)
  assert.equal(wordNote(pages, bars, verse, "soprano", stretch[0], 4)?.syllable, "Glo")
})
