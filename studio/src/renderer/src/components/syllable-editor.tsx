import { ArrowLeft, ArrowRight, Loader2, Save, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { ScoreView } from "@/components/score-view"
import { withSopranoLyrics } from "@/lib/musicxml"
import { pretty } from "@/lib/notes"
import { startTone } from "@/lib/tone"
import { useSound } from "@/hooks/use-sound"
import { useT } from "@/hooks/use-locale"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { studio, type HymnDetail, type Measure, type Note, type Page } from "@/lib/studio"

type Slot = { page: number; measure: number; index: number; beat: number; note: Note }

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const len = (m: Measure) => m.soprano.reduce((a, n) => a + n.dur, 0)

/** Every sung soprano note, in order, with the beat it starts on (same timeline as the score). */
function slots(pages: Page[]): Slot[] {
  const out: Slot[] = []
  const flat = pages.flatMap((p, pi) => p.measures.map((m, mi) => ({ m, pi, mi })))
  let beat = 0
  for (let k = 0; k < flat.length; k++) {
    const { m, pi, mi } = flat[k]
    let t = beat
    m.soprano.forEach((n, i) => {
      if (n.pitch !== "REST") out.push({ page: pi, measure: mi, index: i, beat: t, note: n })
      t += n.dur
    })
    beat += len(m)
  }
  return out
}

const joinsOn = (n: Note) => n.syllabic === "begin" || n.syllabic === "middle"

/**
 * Make each syllable's place in its word follow from "the word continues" alone: begin / middle / end /
 * single. A note without a syllable (a held note) has none, and a word may carry on past it.
 */
function tidy(list: Slot[]) {
  let prev = false
  for (const { note } of list) {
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

/**
 * The sung notes in a row, one box each: type a syllable, Space for the next note, a hyphen when the
 * word continues. Or click a note on the score. Shift moves every syllable from here one note left or
 * right (for when everything after a mistake is off by one).
 */
export function SyllableEditor({ detail, onSaved }: { detail: HymnDetail; onSaved: () => void }) {
  const [pages, setPages] = useState<Page[]>(() => clone(detail.transcription.pages))
  const [sel, setSel] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [hear, setHear] = useState(true)
  const [sound] = useSound()
  const t = useT()
  const [baseXml, setBaseXml] = useState<string | null>(null)
  useEffect(() => {
    setPages(clone(detail.transcription.pages))
    setDirty(false)
    setSel(0)
    studio.readText(detail.slug, `${detail.slug}.musicxml`).then(setBaseXml)
  }, [detail.slug, detail.transcription])

  const list = useMemo(() => slots(pages), [pages])
  // Live preview: put the edited syllables into the score as you type (debounced redraw).
  const [liveXml, setLiveXml] = useState<string | null>(null)
  useEffect(() => {
    if (!baseXml) return
    const t = setTimeout(
      () => setLiveXml(withSopranoLyrics(baseXml, list.map((s) => ({ text: s.note.syllable, syllabic: s.note.syllabic })))),
      dirty ? 250 : 0,
    )
    return () => clearTimeout(t)
  }, [baseXml, list, dirty])
  const cur = list[sel]

  const update = (fn: (list: Slot[]) => void) => {
    const next = clone(pages)
    const l = slots(next)
    fn(l)
    tidy(l)
    setPages(next)
    setDirty(true)
  }
  const setText = (text: string) => update((l) => (l[sel].note.syllable = text || null))
  const setJoins = (joins: boolean) => update((l) => (l[sel].note.syllabic = joins ? "begin" : "single"))
  const go = (d: number) => setSel((i) => Math.max(0, Math.min(list.length - 1, i + d)))
  // Pasted words go one syllable per note from the selected note on.
  const spread = (text: string) => {
    const parts = syllablesOf(text)
    update((l) =>
      parts.forEach((part, k) => {
        const slot = l[sel + k]
        if (!slot) return
        slot.note.syllable = part.text
        slot.note.syllabic = part.joins ? "begin" : "single"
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
    const text = cur?.note.syllable ?? ""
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
      const vals = l.map((s) => [s.note.syllable ?? null, s.note.syllabic ?? null] as const)
      for (let i = start; i < l.length; i++) {
        const [syl, kind] = vals[i - dir] !== undefined && i - dir >= sel ? vals[i - dir] : [null, null]
        l[i].note.syllable = syl
        l[i].note.syllabic = kind
      }
    })

  const save = async () => {
    setSaving(true)
    try {
      await studio.saveSyllables(detail.slug, pages)
      toast.success(t("syl.saved"))
      setDirty(false)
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
        <Button variant="outline" disabled={!dirty || saving} onClick={() => (setPages(clone(detail.transcription.pages)), setDirty(false))}>
          {t("common.discard")}
        </Button>
        <Button disabled={!dirty || saving} onClick={save}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />}{t("syl.save")}
        </Button>
      </div>

      {cur && (
        <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-muted/40 p-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">
              {t("syl.noteOf", { n: sel + 1, total: list.length, pitch: pretty(cur.note.pitch) })}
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
          const text = s.note.syllable ?? ""
          const newBar = i > 0 && (list[i - 1].measure !== s.measure || list[i - 1].page !== s.page)
          return (
            <div key={i} className={cn("flex flex-col items-start", newBar && "ml-1.5 border-l-2 border-border pl-2")}>
              <span className="px-1.5 text-[10px] leading-4 text-muted-foreground">{pretty(s.note.pitch)}</span>
              {i === sel ? (
                <div className="flex items-center">
                  <input
                    ref={field}
                    value={text}
                    placeholder="·"
                    aria-label={t("syl.noteOf", { n: i + 1, total: list.length, pitch: pretty(s.note.pitch) })}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={onKey}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text").trim()
                      if (!/[\s-]/.test(pasted)) return
                      e.preventDefault()
                      spread(pasted)
                    }}
                    style={{ width: `${Math.max(3, text.length + 2)}ch` }}
                    className="h-8 rounded border border-sky-500 bg-background px-1.5 text-sm ring-2 ring-sky-500/30 outline-none"
                  />
                  {joinsOn(s.note) && <span className="px-0.5 text-sm text-sky-600">-</span>}
                </div>
              ) : (
                <button onClick={() => setSel(i)} className="h-8 rounded px-1.5 text-sm hover:bg-background">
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
      <p className="text-xs text-muted-foreground">
        {t("syl.tip")}
      </p>
    </Card>
  )
}
