import { ArrowLeft, ArrowRight, Check, Loader2, Save, ScanText, Undo2, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { ScoreView } from "@/components/score-view"
import { withSopranoLyrics, type SungSyllable } from "@/lib/musicxml"
import { barLength, groupBars, isRest, pretty, type Bar } from "@/lib/notes"
import { startTone } from "@/lib/tone"
import { useSound } from "@/hooks/use-sound"
import { useLocale } from "@/hooks/use-locale"
import { noteKey, spellFromLyrics, type Spelling } from "@/lib/lyric-spelling"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { studio, type HymnDetail, type Note, type Page } from "@/lib/studio"

/**
 * One sung soprano note and the syllable on it for the verse being edited.
 * Verse 1 (and the chorus) keeps its syllables on the score's own notes. A later verse has its own
 * pages, read from its slides: its syllable for a note is on the same measure and place there, which
 * may be missing (`note` null) until `ensure()` makes it. `tied`: the score's note is tied to the next.
 */
type Slot = { bar: number; tied: boolean; beat: number; pitch: string; note: Note | null; ensure: () => Note }

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const sopranoOf = (pages: Page[], bar: Bar) => bar.pieces.flatMap(({ pi, mi }) => pages[pi].measures[mi].soprano)

/**
 * Every sung soprano note, in order, with the beat it starts on (same timeline as the score).
 * `verse`: a later verse's pages; it only covers the measures its slides have (not the chorus).
 */
function slots(pages: Page[], verse: Page[] | null, barLen: number): Slot[] {
  const out: Slot[] = []
  const bars = groupBars(pages, barLen)
  const own = verse ? groupBars(verse, barLen) : null
  let beat = 0
  for (let i = 0; i < bars.length && (!own || i < own.length); i++) {
    const main = sopranoOf(pages, bars[i])
    let t = beat
    main.forEach((n, j) => {
      if (!isRest(n.pitch)) {
        const slot: Slot = { bar: i, tied: n.tie === "start" || n.tie === "continue", beat: t, pitch: n.pitch, note: n, ensure: () => n }
        if (verse && own) {
          slot.note = sopranoOf(verse, own[i])[j] ?? null
          slot.ensure = () => {
            // (the verse's slide had fewer notes read here: fill up to this one, copying the score's)
            const last = own[i].pieces[own[i].pieces.length - 1]
            const row = verse[last.pi].measures[last.mi].soprano
            for (let have = sopranoOf(verse, own[i]).length; have <= j; have++) row.push({ pitch: main[have].pitch, dur: main[have].dur, tie: null, syllable: null, syllabic: null })
            return (slot.note = sopranoOf(verse, own[i])[j])
          }
        }
        out.push(slot)
      }
      t += n.dur
    })
    beat = t
  }
  return out
}

const joinsOn = (n: Note | null) => n?.syllabic === "begin" || n?.syllabic === "middle"

/**
 * Make each syllable's place in its word follow from "the word continues" alone: begin / middle / end /
 * single. A note without a syllable (a held note) has none, and a word may carry on past it.
 */
function tidy(list: Slot[]) {
  let prev = false
  for (const { note } of list) {
    if (!note) continue
    if (!note.syllable) {
      note.syllabic = null
      continue
    }
    const joins = joinsOn(note)
    note.syllabic = prev ? (joins ? "middle" : "end") : joins ? "begin" : "single"
    prev = joins
  }
}

/** "Can-ta-d al Se-ñor" → syllables, each knowing whether its word continues. */
function syllablesOf(text: string): { text: string; joins: boolean }[] {
  return text.split(/\s+/).filter(Boolean).flatMap((word) => {
    const parts = word.split(/[-‐‑–]+/).filter(Boolean)
    return parts.map((part, i) => ({ text: part, joins: i < parts.length - 1 }))
  })
}

/** The keys of the row, shown as key caps under it. */
const KEYS = [
  [["syl.keySpace"], "syl.doSpace"],
  [["-"], "syl.doHyphen"],
  [["Tab", "⇧ Tab"], "syl.doTab"],
  [["⌫"], "syl.doBack"],
  [["⌥ ←", "⌥ →"], "syl.doShift"],
  [["⌘ V"], "syl.doPaste"],
] as const

/**
 * The sung notes in a row, one box each: type a syllable, Space for the next note, a hyphen when the
 * word continues. Or click a note on the score. Shift moves every syllable from here one note left or
 * right (for when everything after a mistake is off by one).
 */
export function SyllableEditor({ detail, onSaved }: { detail: HymnDetail; onSaved: () => void }) {
  const [pages, setPages] = useState<Page[]>(() => clone(detail.transcription.pages))
  // Later verses (their own pages, read from their slides) and which verse is being edited (0 = the first).
  const [extra, setExtra] = useState<Page[][]>(() => clone(detail.transcription.extra_verses ?? []))
  const [verse, setVerse] = useState(0)
  const barLen = barLength(pages[0]?.time_signature ?? "4/4")
  const [sel, setSel] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(false)
  const [hear, setHear] = useState(true)
  const [sound] = useSound()
  const { t, plural } = useLocale()
  // What the last "Read words again" corrected from the lyrics, and the syllables as they were before it (for Undo).
  const [spell, setSpell] = useState<(Pick<Spelling, "fixes" | "flags" | "fixed" | "flagged" | "unmatched"> & { checked: boolean; before: { pages: Page[]; extra: Page[][] } }) | null>(null)
  useEffect(() => setSpell(null), [detail.slug])
  const [baseXml, setBaseXml] = useState<string | null>(null)
  useEffect(() => {
    setPages(clone(detail.transcription.pages))
    setExtra(clone(detail.transcription.extra_verses ?? []))
    setVerse(0)
    setDirty(false)
    setSel(0)
    studio.readText(detail.slug, `${detail.slug}.musicxml`).then(setBaseXml)
  }, [detail.slug, detail.transcription])

  const list = useMemo(() => slots(pages, verse ? extra[verse - 1] ?? null : null, barLen), [pages, extra, verse, barLen])
  // Each soprano note's key in `spell` (line of notes : page : measure : note), to mark the corrected ones.
  const keyOf = useMemo(() => {
    const keys = new Map<Note, string>()
    ;[pages, ...extra].forEach((line, li) => line.forEach((p, pi) => p.measures.forEach((m, mi) => m.soprano.forEach((n, ni) => keys.set(n, noteKey(li, pi, mi, ni))))))
    return keys
  }, [pages, extra])
  const markOf = (n: Note | null) => {
    const key = spell && n ? keyOf.get(n) : undefined
    return !key || !spell ? null : spell.fixed.has(key) ? "fixed" : spell.flagged.has(key) ? "flagged" : null
  }
  const noteAt = (p: Page[], x: Page[][], key: string): Note | undefined => {
    const [line, pi, mi, ni] = key.split(":").map(Number)
    return (line ? x[line - 1] : p)?.[pi]?.measures[mi]?.soprano[ni]
  }
  // Show a result's word: its verse, with its first note selected.
  const jumpTo = (key: string, p = pages, x = extra) => {
    const line = Number(key.split(":")[0])
    const note = noteAt(p, x, key)
    setVerse(line)
    setSel(Math.max(0, slots(p, line ? x[line - 1] ?? null : null, barLen).findIndex((s) => s.note === note)))
  }
  // Use the lyrics' word for the words "Read words again" left as read (those that fit the notes). Saved with Save, like any edit.
  const applyLyrics = (which: number[]) => {
    if (!spell) return
    const picked = which.map((k) => spell.flags[k]).filter((f) => f?.fix)
    if (!picked.length) return
    const next = clone(pages)
    const nextExtra = clone(extra)
    const fixed = new Set(spell.fixed)
    const flagged = new Set(spell.flagged)
    for (const f of picked) {
      for (const part of f.fix!) {
        const n = noteAt(next, nextExtra, part.key)
        if (!n) continue
        const all = (n.syllable ?? "").split(" ")
        all[part.piece] = part.text
        n.syllable = all.join(" ")
      }
      f.keys.forEach((key) => (flagged.delete(key), fixed.add(key)))
    }
    setPages(next)
    setExtra(nextExtra)
    setDirty(true)
    setSpell({ ...spell, fixed, flagged, flags: spell.flags.filter((f) => !picked.includes(f)), fixes: [...spell.fixes, ...picked.map((f) => ({ line: f.line, was: f.sung, now: f.lyrics ?? "" }))] })
    jumpTo(picked[0].keys[0], next, nextExtra)
  }
  const lineName = (line: number) => (line ? t("syl.verseN", { n: line + 1 }) : t("syl.verseFirst"))
  // Live preview: put the edited syllables into the score as you type (debounced redraw).
  const [liveXml, setLiveXml] = useState<string | null>(null)
  useEffect(() => {
    if (!baseXml) return
    const t = setTimeout(
      () => {
        // Every verse's line, so the score shows all the edits (a later verse is lyric line 2, 3, …).
        const sung = (v: Page[] | null): SungSyllable[] => slots(pages, v, barLen).map((s) => ({ text: s.note?.syllable, syllabic: s.note?.syllabic, tied: s.tied }))
        let xml = withSopranoLyrics(baseXml, sung(null))
        extra.forEach((v, k) => (xml = withSopranoLyrics(xml, sung(v), k + 2)))
        setLiveXml(xml)
      },
      dirty ? 250 : 0,
    )
    return () => clearTimeout(t)
  }, [baseXml, pages, extra, barLen, dirty])
  const cur = list[sel]

  const update = (fn: (list: Slot[]) => void) => {
    const next = clone(pages)
    const nextExtra = clone(extra)
    const l = slots(next, verse ? nextExtra[verse - 1] ?? null : null, barLen)
    fn(l)
    tidy(l)
    setPages(next)
    setExtra(nextExtra)
    setDirty(true)
  }
  const setText = (text: string) => update((l) => (l[sel].ensure().syllable = text || null))
  const setJoins = (joins: boolean) => update((l) => (l[sel].ensure().syllabic = joins ? "begin" : "single"))
  const go = (d: number) => setSel((i) => Math.max(0, Math.min(list.length - 1, i + d)))
  // Pasted words go one syllable per note from the selected note on.
  const spread = (text: string) => {
    const parts = syllablesOf(text)
    update((l) =>
      parts.forEach((part, k) => {
        const slot = l[sel + k]
        if (!slot) return
        const n = slot.ensure()
        n.syllable = part.text
        n.syllabic = part.joins ? "begin" : "single"
      }),
    )
    go(parts.length)
  }

  // Keep the selected note's box focused and in view inside the row (without scrolling the page).
  const strip = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const el = field.current
    const box = strip.current
    if (!el || !box) return
    el.focus({ preventScroll: true })
    const top = el.offsetTop
    const bottom = top + el.offsetHeight
    if (top < box.scrollTop + 16) box.scrollTop = top - 24
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 8
  }, [sel, detail.slug])

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget
    const text = cur?.note?.syllable ?? ""
    const arrow = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0
    if (e.altKey && arrow) {
      // ⌥← / ⌥→: everything from this note on, one note earlier / later
      if (arrow === 1 || sel > 0) shift(arrow as -1 | 1)
    } else if (e.key === "Tab" || e.key === "Enter") go(e.shiftKey ? -1 : 1)
    else if (e.key === " " || e.key === "-") {
      // Space ends the word, a hyphen continues it; either way on to the next note.
      if (text) setJoins(e.key === "-")
      go(1)
    } else if (e.key === "Backspace" && !text && sel > 0) go(-1)
    else if (arrow === -1 && el.selectionStart === 0 && el.selectionEnd === 0) go(-1)
    else if (arrow === 1 && el.selectionStart === text.length) go(1)
    else return
    e.preventDefault()
  }
  // Move every syllable from the selected note onward one note later (+1) or earlier (-1).
  // Later: the selected note becomes empty. Earlier: it replaces the syllable on the note before.
  const shift = (dir: -1 | 1) =>
    update((l) => {
      const start = dir === 1 ? sel : sel - 1
      const vals = l.map((s) => [s.note?.syllable ?? null, s.note?.syllabic ?? null] as const)
      for (let i = start; i < l.length; i++) {
        const [syl, kind] = vals[i - dir] !== undefined && i - dir >= sel ? vals[i - dir] : [null, null]
        if (!syl && !l[i].note) continue
        const n = l[i].ensure()
        n.syllable = syl
        n.syllabic = kind
      }
    })

  const save = async () => {
    setSaving(true)
    try {
      await studio.saveSyllables(detail.slug, pages, extra)
      toast.success(t("syl.saved"))
      setDirty(false)
      onSaved()
    } catch (e) {
      toast.error(t("common.couldNotSave"), { description: String(e).slice(0, 300) })
    } finally {
      setSaving(false)
    }
  }

  // Read the words again from the slides, onto the notes as they are now (for words that landed on the wrong notes).
  const reread = async () => {
    if (!window.confirm(t("syl.rereadConfirm"))) return
    setSaving(true)
    setReading(true)
    const note = toast.loading(t("syl.rereading"), { description: t("syl.rereadingSub") })
    const before = { pages: clone(detail.transcription.pages), extra: clone(detail.transcription.extra_verses ?? []) }
    try {
      await studio.rereadWords(detail.slug)
      const fresh: HymnDetail | null = await studio.getHymn(detail.slug)
      let summary: string | undefined
      if (fresh) {
        let nextPages = clone(fresh.transcription.pages)
        let nextExtra = clone(fresh.transcription.extra_verses ?? [])
        // The slide's reading drops accents and misreads letters: take the spelling from the lyrics where a word is the same word.
        const lyrics = fresh.hymn.lyrics ?? []
        const checked = lyrics.some((s) => s.lines.some((l) => l.trim()))
        const fix = spellFromLyrics(nextPages, nextExtra, lyrics, fresh.hymn.language === "en" ? "en" : "es")
        if (fix.fixes.length) {
          toast.loading(t("syl.spell.checking"), { id: note, description: undefined })
          await studio.saveSyllables(detail.slug, fix.pages, fix.extra)
          nextPages = fix.pages
          nextExtra = fix.extra
        }
        setPages(nextPages)
        setExtra(nextExtra)
        setSpell({ ...fix, checked, before })
        if (checked) summary = [fix.fixes.length ? plural("syl.spell.fixed", fix.fixes.length) : t("syl.spell.none"), ...(fix.flags.length ? [plural("syl.spell.flagged", fix.flags.length)] : [])].join(" · ")
      }
      setDirty(false)
      toast.success(t("syl.rereadDone"), { id: note, description: summary })
      onSaved()
    } catch (e) {
      toast.error(t("syl.rereadFailed"), { id: note, description: String(e).slice(0, 300) })
    } finally {
      setSaving(false)
      setReading(false)
    }
  }

  // Put the syllables back as they were before "Read words again" (its reading and the corrections both).
  const undoReread = async () => {
    if (!spell) return
    setSaving(true)
    try {
      await studio.saveSyllables(detail.slug, spell.before.pages, spell.before.extra)
      setPages(clone(spell.before.pages))
      setExtra(clone(spell.before.extra))
      setSpell(null)
      setDirty(false)
      toast.success(t("syl.spell.undone"))
      onSaved()
    } catch (e) {
      toast.error(t("common.couldNotSave"), { description: String(e).slice(0, 300) })
    } finally {
      setSaving(false)
    }
  }

  const joins = !!cur && joinsOn(cur.note)
  return (
    <Card className="gap-4 p-5">
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <div className="text-sm font-semibold">{t("syl.title")}</div>
          <div className="text-xs text-muted-foreground">{t("syl.sub")}</div>
        </div>
        <Button variant="outline" disabled={saving} title={t("syl.rereadHint")} onClick={reread}>
          {reading ? <Loader2 className="animate-spin" /> : <ScanText />}{t(reading ? "syl.rereading" : "syl.reread")}
        </Button>
        <Button variant="outline" disabled={!dirty || saving} onClick={() => (setPages(clone(detail.transcription.pages)), setExtra(clone(detail.transcription.extra_verses ?? [])), setDirty(false))}>
          {t("common.discard")}
        </Button>
        <Button disabled={!dirty || saving} onClick={save}>
          {saving && !reading ? <Loader2 className="animate-spin" /> : <Save />}{t("syl.save")}
        </Button>
      </div>

      {spell && (
        <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm" role="status">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <div className="font-medium">{!spell.checked ? t("syl.spell.noLyrics") : spell.fixes.length ? plural("syl.spell.fixed", spell.fixes.length) : t("syl.spell.none")}</div>
              {spell.flags.length > 0 && <div className="text-muted-foreground">{plural("syl.spell.flagged", spell.flags.length)}</div>}
              {spell.unmatched.map((line) => (
                <div key={line} className="text-muted-foreground">{t("syl.spell.unmatched", { verse: lineName(line) })}</div>
              ))}
            </div>
            {spell.flags.filter((f) => f.fix).length > 1 && (
              <Button variant="outline" size="sm" disabled={saving} title={t("syl.spell.useAllHint")} onClick={() => applyLyrics(spell.flags.map((_, k) => k))}><Check />{t("syl.spell.useAll")}</Button>
            )}
            <Button variant="outline" size="sm" disabled={saving} title={t("syl.spell.undoHint")} onClick={undoReread}><Undo2 />{t("syl.spell.undo")}</Button>
            <Button variant="ghost" size="icon" aria-label={t("shell.close")} title={t("shell.close")} onClick={() => setSpell(null)}><X /></Button>
          </div>
          {(spell.fixes.length > 0 || spell.flags.length > 0) && (
            <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
              {spell.fixes.map((f, k) => (
                <span key={`f${k}`} title={lineName(f.line)} className="rounded-md bg-green-500/15 px-2 py-0.5 text-xs ring-1 ring-green-500/40">
                  <span className="text-muted-foreground line-through">{f.was}</span> → <span className="font-medium">{f.now}</span>
                </span>
              ))}
              {spell.flags.map((f, k) => (
                <span key={`w${k}`} className="flex items-center overflow-hidden rounded-md bg-amber-500/20 text-xs ring-1 ring-amber-500/50">
                  <button onClick={() => jumpTo(f.keys[0])} title={`${lineName(f.line)} · ${t("syl.spell.show")}`} className="px-2 py-0.5 hover:bg-amber-500/20">
                    <span className="font-medium">{f.sung}</span> ≠ {f.lyrics ?? t("syl.spell.notInLyrics")}
                  </button>
                  {f.fix && (
                    <button onClick={() => applyLyrics([k])} title={t("syl.spell.useHint")} className="flex items-center gap-1 border-l border-amber-500/50 px-2 py-0.5 font-medium hover:bg-amber-500/30">
                      <Check className="size-3" />{t("syl.spell.use", { word: f.lyrics ?? "" })}
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {extra.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t("syl.verse")}>
          <span className="mr-1 text-xs text-muted-foreground">{t("syl.verse")}</span>
          {[0, ...extra.map((_, k) => k + 1)].map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={v === verse}
              title={v ? t("syl.verseHint") : undefined}
              onClick={() => (setVerse(v), setSel(0))}
              className={cn("h-8 rounded-md border px-3 text-sm", v === verse ? "border-sky-500 bg-sky-500/10 font-semibold" : "hover:bg-muted")}
            >
              {v ? t("syl.verseN", { n: v + 1 }) : t("syl.verseFirst")}
            </button>
          ))}
        </div>
      )}

      {cur && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/40 p-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">
              {t("syl.noteOf", { n: sel + 1, total: list.length, pitch: pretty(cur.pitch) })}
            </span>
            <div className="flex gap-1.5">
              <Button variant="outline" size="icon" aria-label={t("syl.prev")} disabled={sel === 0} onClick={() => setSel(sel - 1)}><ArrowLeft /></Button>
              <Button variant="outline" size="icon" aria-label={t("syl.clear")} onClick={() => setText("")}><X /></Button>
              <Button variant="outline" size="icon" aria-label={t("syl.next")} disabled={sel >= list.length - 1} onClick={() => setSel(sel + 1)}><ArrowRight /></Button>
            </div>
          </div>
          <label className="flex h-9 items-center gap-2 text-sm">
            <Switch checked={joins} onCheckedChange={setJoins} />
            {t("syl.joins")}
          </label>
          <label className="flex h-9 items-center gap-2 text-sm">
            <Switch checked={hear} onCheckedChange={setHear} />
            {t("syl.hear")}
          </label>
          <div className="flex-1" />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">{t("syl.fromHere")}</span>
            <div className="flex gap-1.5">
              <Button variant="outline" size="sm" disabled={sel === 0} onClick={() => shift(-1)}><ArrowLeft />{t("syl.earlier")}</Button>
              <Button variant="outline" size="sm" onClick={() => shift(1)}>{t("syl.later")}<ArrowRight /></Button>
            </div>
          </div>
        </div>
      )}

      {/* Every sung note in order, grouped by measure: the selected one is the box being typed in. */}
      <div ref={strip} className="relative flex max-h-44 flex-wrap items-end gap-x-0.5 gap-y-2 overflow-y-auto rounded-md border bg-muted/30 p-2" aria-label={t("syl.row")}>
        {list.map((s, i) => {
          const text = s.note?.syllable ?? ""
          const newBar = i > 0 && list[i - 1].bar !== s.bar
          const mark = markOf(s.note)
          const markTitle = mark ? t(mark === "fixed" ? "syl.spell.legendFixed" : "syl.spell.legendFlagged") : undefined
          return (
            <div key={i} className={cn("flex flex-col items-start", newBar && "ml-1.5 border-l-2 border-border pl-2")}>
              <span className="px-1.5 text-[10px] leading-4 text-muted-foreground">{pretty(s.pitch)}</span>
              {i === sel ? (
                <div className="flex items-center">
                  <input
                    ref={field}
                    value={text}
                    placeholder="·"
                    aria-label={t("syl.noteOf", { n: i + 1, total: list.length, pitch: pretty(s.pitch) })}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={onKey}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text").trim()
                      if (!/[\s-]/.test(pasted)) return
                      e.preventDefault()
                      spread(pasted)
                    }}
                    title={markTitle}
                    style={{ width: `${Math.max(3, text.length + 2)}ch` }}
                    className={cn("h-8 rounded border border-sky-500 bg-background px-1.5 text-sm ring-2 ring-sky-500/30 outline-none", mark === "fixed" && "bg-green-500/15", mark === "flagged" && "bg-amber-500/20")}
                  />
                  {joinsOn(s.note) && <span className="px-0.5 text-sm text-sky-600">-</span>}
                </div>
              ) : (
                <button
                  onClick={() => setSel(i)}
                  title={markTitle}
                  className={cn("h-8 rounded px-1.5 text-sm hover:bg-background", mark === "fixed" && "bg-green-500/15 ring-1 ring-green-500/40", mark === "flagged" && "bg-amber-500/20 ring-1 ring-amber-500/50")}
                >
                  {text ? <>{text}{joinsOn(s.note) && <span className="text-sky-600">-</span>}</> : <span className="text-muted-foreground">·</span>}
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div className="max-h-[440px] overflow-y-auto rounded-md border p-2">
        <ScoreView
          xml={liveXml}
          beat={cur?.beat ?? 0}
          hint={t("syl.hint")}
          onHit={(hit) => {
            const i = list.findIndex((s) => Math.abs(s.beat - hit.beat) < 1e-3)
            setSel(i >= 0 ? i : Math.max(0, list.filter((s) => s.beat <= hit.beat + 1e-3).length - 1))
            if (hear && hit.note) {
              const secs = Math.min(1.5, Math.max(0.35, hit.note.quarters * 0.6))
              return startTone([hit.note.frequency], secs, sound)
            }
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
        {KEYS.map(([keys, label]) => (
          <span key={label} className="flex items-center gap-1.5">
            {keys.map((k) => (
              <kbd key={k} className="rounded border border-b-2 bg-background px-1.5 py-0.5 font-sans text-[11px] font-medium text-foreground">{k.startsWith("syl.") ? t(k as "syl.keySpace") : k}</kbd>
            ))}
            {t(label)}
          </span>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{t("syl.tip")}</p>
    </Card>
  )
}
