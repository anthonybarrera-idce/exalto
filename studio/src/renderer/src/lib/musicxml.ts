/** A sung soprano note's syllable. `tied`: the note is tied to the next one (its own tie, as written in the transcription). */
export type SungSyllable = { text?: string | null; syllabic?: string | null; tied?: boolean }

/**
 * Set the soprano syllables (voice 1 on the top staff, rests skipped) in a MusicXML document, one per
 * sung note in order. `line`: the lyric line (1 = the first verse).
 *
 * The score file sometimes writes one note as two tied ones (a length that doesn't fit one note, or a
 * note running past the end of its measure). The second half isn't a note of the transcription, so it
 * is passed over: otherwise every later syllable would land one note late.
 */
export function withSopranoLyrics(xml: string, syllables: SungSyllable[], line = 1): string {
  const doc = new DOMParser().parseFromString(xml, "application/xml")
  const notes = [...doc.getElementsByTagName("note")].filter(
    (n) =>
      n.getElementsByTagName("voice")[0]?.textContent === "1" &&
      (n.getElementsByTagName("staff")[0]?.textContent ?? "1") === "1" &&
      !n.getElementsByTagName("rest").length,
  )
  let i = 0
  for (const n of notes) {
    for (const l of [...n.getElementsByTagName("lyric")]) if ((l.getAttribute("number") ?? "1") === String(line)) l.remove()
    const ends = [...n.getElementsByTagName("tie")].some((t) => t.getAttribute("type") === "stop")
    if (ends && i > 0 && !syllables[i - 1]?.tied) continue // the second half of a note the file split
    const s = syllables[i++]
    if (!s?.text) continue
    const lyric = doc.createElement("lyric")
    lyric.setAttribute("number", String(line))
    const syl = doc.createElement("syllabic")
    syl.textContent = s.syllabic || "single"
    const text = doc.createElement("text")
    text.textContent = s.text
    lyric.append(syl, text)
    n.appendChild(lyric)
  }
  return new XMLSerializer().serializeToString(doc)
}
