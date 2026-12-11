/** Tests for the spelling correction "Read words again" makes from the lyrics (lib/lyric-spelling.ts). */
import assert from "node:assert/strict"
import { test } from "node:test"
import type { LyricSection, Note, Page } from "./studio"
import { likeness, spellFromLyrics } from "./lyric-spelling.ts"

/** "Can-ta-d al Se-ñor" → one page of soprano notes; "_" joins two words on one note ("te_ho"). */
function page(text: string, perMeasure = 4): Page {
  const notes: Note[] = text.split(/\s+/).flatMap((word) => {
    const syls = word.split("-")
    return syls.map((s, k) => ({ pitch: "C4", dur: 1, syllable: s.replaceAll("_", " "), syllabic: syls.length === 1 ? "single" : k === 0 ? "begin" : k === syls.length - 1 ? "end" : "middle" }) as Note)
  })
  // (a note shared by two words joins to the next note when the second word goes on: "te_ho-gar")
  const measures = []
  for (let i = 0; i < notes.length; i += perMeasure) measures.push({ soprano: notes.slice(i, i + perMeasure), alto: [], tenor: [], bass: [] })
  return { measures }
}
const sung = (pages: Page[]) => pages.flatMap((p) => p.measures.flatMap((m) => m.soprano.map((n) => n.syllable + (n.syllabic === "begin" || n.syllabic === "middle" ? "-" : " ")))).join("").trim()
const verse = (number: number, ...lines: string[]): LyricSection => ({ type: "verse", number, lines })
const chorus = (...lines: string[]): LyricSection => ({ type: "chorus", lines })

test("likeness: accents, capitals and punctuation are the same word; a misread letter is close only in longer words", () => {
  assert.equal(likeness("senor", "¡Señor,"), "same")
  assert.equal(likeness("MI", "mi"), "same")
  assert.equal(likeness("volarc", "volaré"), "close")
  assert.equal(likeness("la", "lo"), "other")
  assert.equal(likeness("gloria", "cielo"), "other")
})

test("accents, ñ and capitals come from the lyrics, on the same notes; end punctuation stays as read", () => {
  const r = spellFromLyrics([page("Que fe-liz el di-a se-ra; ¡YO vo-la-re")], [], [verse(1, "Que feliz el día será,", "¡Yo volaré!")])
  assert.equal(sung(r.pages), "Que fe-liz el dí-a se-rá; ¡Yo vo-la-ré")
  assert.deepEqual(r.fixes.map((f) => [f.was, f.now]), [["dia", "día"], ["sera;", "será;"], ["¡YO", "¡Yo"], ["volare", "volaré"]])
  assert.equal(r.flags.length, 0)
  // (highlighted: dí, a / se, rá / Yo / vo, la, ré)
  assert.equal(r.fixed.size, 8)
  assert.ok(r.fixed.has("0:0:1:0"))
})

test("a misread letter is fixed; a word of another length is split by the language's rules", () => {
  const r = spellFromLyrics([page("Cuan-do mue-ra a-le-lu-ya par-ti-rc can-ta-re")], [], [verse(1, "Cuando muera aleluya partiré cantaré")])
  assert.equal(sung(r.pages), "Cuan-do mue-ra a-le-lu-ya par-ti-ré can-ta-ré")
  const en = spellFromLyrics([page("A-maz-ing grase how sweet the sound")], [], [verse(1, "Amazing grace! How sweet the sound")], "en")
  assert.equal(sung(en.pages), "A-maz-ing grace How sweet the sound")
})

test("a really different word is left as read and reported, and the words after it still line up", () => {
  const r = spellFromLyrics([page("Es-ta vi-da lue-go pa-sa-ra yo vo-la-re")], [], [verse(1, "Esta vida pronto pasará, yo volaré")])
  assert.equal(sung(r.pages), "Es-ta vi-da lue-go pa-sa-rá yo vo-la-ré")
  assert.deepEqual(r.flags.map((f) => [f.line, f.sung, f.lyrics]), [[0, "luego", "pronto"]])
  // (ready to use: the lyrics' word on the same two notes)
  assert.deepEqual(r.flags[0].fix, [{ key: "0:0:1:0", piece: 0, text: "pron" }, { key: "0:0:1:1", piece: 0, text: "to" }])
  assert.deepEqual([...r.flagged], ["0:0:1:0", "0:0:1:1"])
})

test("a word missing from the notes or from the lyrics doesn't shift the rest", () => {
  // The notes lack "el"; the lyrics lack "oh".
  const r = spellFromLyrics([page("Que fe-liz di-a oh a-quel se-ra")], [], [verse(1, "Que feliz el día aquel será")])
  assert.equal(sung(r.pages), "Que fe-liz dí-a oh a-quel se-rá")
  assert.deepEqual(r.flags.map((f) => [f.sung, f.lyrics, f.fix]), [["oh", null, undefined]])
})

test("two words sharing a note are each corrected in their own part of it", () => {
  // "día aquel": dí | "a a" | quel, and "celeste hogar": ce | les | "te ho" | gar
  const p = page("di-a_a-quel CE-LES-TE_HO-GAR")
  const r = spellFromLyrics([p], [], [verse(1, "día aquel celeste hogar")])
  assert.deepEqual(r.pages[0].measures.flatMap((m) => m.soprano.map((n) => n.syllable)), ["dí", "a a", "quel", "ce", "les", "te ho", "gar"])
})

test("a word read in two halves is joined when together they spell the lyrics' word", () => {
  // "muera aleluya" read as mue | "ra a" | le | lu | ya, with the "a" ending a word.
  const p = page("mue-ra_a le-lu-ya par-ti-re")
  const r = spellFromLyrics([p], [], [verse(1, "muera aleluya partiré")])
  assert.equal(sung(r.pages), "mue-ra a-le-lu-ya par-ti-ré")
  assert.deepEqual(r.fixes.map((f) => [f.was, f.now]), [["a leluya", "aleluya"], ["partire", "partiré"]])
  assert.equal(r.flags.length, 0)
})

test("punctuation alone is not a correction", () => {
  const r = spellFromLyrics([page("Yo vo-la-ré; Cuan-do va-ya")], [], [verse(1, "Yo volaré, volaré, volaré,", "Cuando vaya")])
  assert.equal(r.fixes.length, 0)
  assert.equal(r.flags.length, 0)
})

test("a word that can't be put on the same notes is reported, not forced", () => {
  // Read on two notes, but the lyrics' spelling has three syllables.
  const r = spellFromLyrics([page("can-tad Se-nor a-le-lya")], [], [verse(1, "cantad Señor aleluya")])
  assert.equal(sung(r.pages), "can-tad Se-ñor a-le-lya")
  assert.deepEqual(r.flags.map((f) => [f.sung, f.lyrics, f.fix]), [["alelya", "aleluya", undefined]])
})

test("two words read as one are offered together, sharing a note where their vowels meet", () => {
  // "Como ave en plena": a | "ve en", read as a | wveen.
  const r = spellFromLyrics([page("Co-mo a-wveen ple-na li-ber-tad")], [], [verse(1, "Como ave en plena libertad")])
  assert.equal(r.fixes.length, 0)
  assert.deepEqual(r.flags.map((f) => [f.sung, f.lyrics]), [["awveen", "ave en"]])
  assert.deepEqual(r.flags[0].fix?.map((f) => f.text), ["a", "ve en"])
})

test("each later verse is checked against its own verse; the first line takes verse 1 and the chorus", () => {
  const lyrics = [verse(1, "Que feliz será"), chorus("Yo volaré"), verse(2, "Esta vida pasará"), verse(3, "Vida eterna prometió")]
  const r = spellFromLyrics([page("Que fe-liz se-ra yo vo-la-re")], [[page("Es-ta vi-da pa-sa-ra")], [page("Vi-da e-ter-na pro-me-tio")]], lyrics)
  assert.equal(sung(r.pages), "Que fe-liz se-rá Yo vo-la-ré")
  assert.equal(sung(r.extra[0]), "Es-ta vi-da pa-sa-rá")
  assert.equal(sung(r.extra[1]), "Vi-da e-ter-na pro-me-tió")
  assert.deepEqual(r.fixes.map((f) => f.line), [0, 0, 0, 1, 2])
})

test("words read past the end of the lyrics, and a line that doesn't match its lyrics, are left alone", () => {
  // The lyrics have no chorus: its words are not reported.
  const tail = spellFromLyrics([page("Que fe-liz se-ra glo-ria a-le-lu-ya")], [], [verse(1, "Que feliz será")])
  assert.equal(sung(tail.pages), "Que fe-liz se-rá glo-ria a-le-lu-ya")
  assert.equal(tail.flags.length, 0)
  const other = spellFromLyrics([page("Cuan gran-de es El")], [], [verse(1, "Santo, santo, santo, Señor")])
  assert.equal(sung(other.pages), "Cuan gran-de es El")
  assert.deepEqual(other.unmatched, [0])
  assert.equal(other.flags.length, 0)
})

test("no lyrics: nothing changes; the given pages are never modified", () => {
  const p = [page("Que fe-liz se-ra")]
  const before = JSON.stringify(p)
  assert.equal(spellFromLyrics(p, [], []).fixes.length, 0)
  spellFromLyrics(p, [], [verse(1, "Que feliz será")])
  assert.equal(JSON.stringify(p), before)
})
