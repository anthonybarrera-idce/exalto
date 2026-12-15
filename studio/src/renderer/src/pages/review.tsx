import { Check, ClipboardPaste, Copy, Loader2, Play, RotateCcw, SkipForward, Sparkles, Square, SquarePlus, Trash2, TriangleAlert, Undo2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import type { PageId } from "@/App"
import { AiChatPanel } from "@/components/ai-chat-panel"
import { NoteEditor, type Sel } from "@/components/note-editor"
import { ScanView } from "@/components/scan-view"
import { SingAlong, type SingWord } from "@/components/sing-along"
import { Empty, PageHeader } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useSound } from "@/hooks/use-sound"
import { useStudio } from "@/hooks/use-studio"
import { addedNotes, headBox, moveNote, placeNote } from "@/lib/add-note"
import { beside, joinMeasures, moveBarLine, splitMeasure, type BarEdit } from "@/lib/measures"
import { loadPageReader, type Guess, type PageReader } from "@/lib/note-guess"
import { barLength, barLengths, barMeters, barStatus, frequency, groupBars, measureTs, setBarMeter, VOICES, type Voice } from "@/lib/notes"
import { startTone, type HeldTone } from "@/lib/tone"
import { barCues, barNotes, onsetOf, pieceStarts } from "@/lib/playback"
import { editedNotes, noteSpot } from "@/lib/note-spot"
import { dismissFlag, displayHeads, dropLooseHeads, openFlags, removeHead, type OpenFlag } from "@/lib/flags"
import type { HymnState, Plan } from "@/lib/ai-chat"
import { cleanLyrics, lyricsToPlainText, parseLyricText } from "@/lib/lyric-blocks"
import { rebaseMarks } from "@/lib/lyric-format"
import { useLocale } from "@/hooks/use-locale"
import { asset, studio, type Box, type HymnDetail, type LyricSection, type Note, type Page } from "@/lib/studio"
import { cn } from "@/lib/utils"

const TIMES = ["2/4", "3/4", "4/4", "6/8", "9/8", "12/8", "2/2", "3/2"]
const KEYS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]

/** What Undo restores: the notes, plus key and tempo (the assistant's transpose and tempo edits change those too). */
// `extra`: the pages of verses 2+ ("Sing the words" puts a later verse's syllables there).
type Snap = { pages: Page[]; extra: Page[][]; fifths: number; bpm: number; respell: boolean }
type Draft = { pages: Page[]; extra: Page[][]; fifths: number; ts: string; bpm: number; respell: boolean; history: Snap[]; dirty: boolean }
const snap = (d: Draft): Snap => ({ pages: d.pages, extra: d.extra, fifths: d.fifths, bpm: d.bpm, respell: d.respell })

// Unsaved edits survive moving to another screen and back (until the hymn is saved or re-converted).
const drafts = new Map<string, { stamp: string; draft: Draft }>()
/** The copied measure: each voice's notes (kept while the app is open, so it can go to another hymn too). */
let clipboard: Record<Voice, Note[]> | null = null
const stampOf = (d: HymnDetail) => JSON.stringify([d.review.bpm, d.review.key_fifths, d.review.time_signature, d.transcription.pages.length, d.files.find((f) => f.name === "transcription.json")?.size])

function fresh(d: HymnDetail): Draft {
  const pages = structuredClone(d.transcription.pages)
  // Older conversions keep flags only in review.json: give each page its list so they can be fixed here too.
  if (!pages.some((p) => p.review)) {
    pages.forEach((p, i) => (p.review = d.review.flagged.filter((f) => f.page === i + 1).map(({ x, y, pitch }) => ({ x, y, pitch }))))
  }
  return {
    pages,
    extra: structuredClone(d.transcription.extra_verses ?? []),
    fifths: d.review.key_fifths ?? 0,
    ts: d.review.time_signature || "4/4",
    bpm: d.review.bpm || 80,
    respell: true,
    history: [],
    dirty: false,
  }
}

export function ReviewPage({ go }: { go: (p: PageId) => void }) {
  const { detail } = useStudio()
  const { t } = useLocale()
  if (!detail) return <Empty>{t("common.convertFirst")}</Empty>
  if (detail.review.kind === "lyrics") return <Empty>{t("review.lyricsOnly")}</Empty>
  return <Review key={detail.slug + stampOf(detail)} detail={detail} go={go} />
}

function Review({ detail, go }: { detail: HymnDetail; go: (p: PageId) => void }) {
  const { refresh } = useStudio()
  const { review, slug, hymn } = detail
  const { t, num, keyName, noteName, durName, voiceName } = useLocale()
  const [sound] = useSound()
  const [draft, setDraftState] = useState<Draft>(() => {
    const saved = drafts.get(slug)
    return saved && saved.stamp === stampOf(detail) ? saved.draft : fresh(detail)
  })
  const setDraft = useCallback(
    (fn: (d: Draft) => Draft) =>
      setDraftState((d) => {
        const next = fn(d)
        drafts.set(slug, { stamp: stampOf(detail), draft: next })
        return next
      }),
    [slug, detail],
  )
  const [page, setPage] = useState(0)
  const [showOk, setShowOk] = useState(true)
  const [selBar, setSelBar] = useState(0)
  const [sel, setSel] = useState<Sel | null>(null)
  // The selected note's settings show at the top of the right column, beside the page.
  const [toolsEl, setToolsEl] = useState<HTMLDivElement | null>(null)
  const [saving, setSaving] = useState(false)
  const [follow, setFollow] = useState(true)
  const [pulse, setPulse] = useState(0)
  // Add mode: clicks on the page mark noteheads the converter missed.
  const [adding, setAdding] = useState(false)
  // The voice new notes go to: worked out from where the square is put, or the one chosen.
  const [addVoice, setAddVoice] = useState<Voice | "auto">("auto")
  // Marking where the selected note is on the page (a note that is in the measure but has no square).
  const [placing, setPlacing] = useState(false)
  // A detected square with no note under it, picked on the page (it can be removed).
  const [headSel, setHeadSel] = useState<Box | null>(null)
  // Putting a bar line right: the next click on the page says where it goes (a new one, or the selected measure's left or right one).
  const [barTool, setBarTool] = useState<null | "split" | "before" | "after">(null)
  useEffect(() => {
    if (adding || placing) setBarTool(null)
  }, [adding, placing])

  const { pages, fifths, ts, bpm } = draft
  const barLen = barLength(ts)
  const bars = useMemo(() => groupBars(pages, barLen), [pages, barLen])
  const status = useMemo(() => barStatus(pages, bars, barLen), [pages, bars, barLen])
  // Each bar's own meter (a hymn may change it for a bar or two) and its length in beats.
  const meters = useMemo(() => barMeters(pages, bars, ts), [pages, bars, ts])
  const lens = useMemo(() => barLengths(pages, bars, barLen), [pages, bars, barLen])
  const meterChanges = meters.some((m) => m !== ts)
  const [meterOnlyThis, setMeterOnlyThis] = useState(true)
  const bad = status.filter((s) => !s).length
  const p = pages[Math.min(page, pages.length - 1)]
  const [W, H] = p.size ?? [2047, 1535]
  const barIdx = Math.min(selBar, bars.length - 1)
  const current = bars[barIdx]
  // Still-open flags, live from the draft: fixing the note (or "Looks right") takes one off the list.
  const flagged = useMemo(() => openFlags(pages), [pages])

  // What to show on the page: the selected note (and its measure piece), else the measure's piece on this page.
  const selPiece = sel && current ? current.pieces[sel.piece] : undefined
  const selNote = selPiece ? pages[selPiece.pi]?.measures[selPiece.mi]?.[sel!.voice][sel!.i] : undefined
  const shownPiece = selPiece?.pi === page ? selPiece : current?.pieces.find((x) => x.pi === page)
  // The note is ringed where its pitch sits on the staff now: an edit that changes the pitch moves the ring.
  const spot = selPiece?.pi === page ? noteSpot(pages[selPiece.pi], selNote) : null
  // Notes changed by hand on this page (marked on the page image).
  const edited = useMemo(
    () => editedNotes(pages[page], detail.transcription.pages[page]).map((e) => ({ ...e, label: noteName(e.pitch) })),
    [pages, page, detail, noteName],
  )
  const selEdited = !!spot && edited.some((e) => e.box.every((v, i) => v === spot[i]))
  // Notes added by hand on this page (their squares are drawn like the detected ones, in violet).
  const added = useMemo(() => addedNotes(pages[page]).map((a) => ({ box: a.box, label: noteName(a.pitch) })), [pages, page, noteName])
  const selAdded = !!selNote?.added && selPiece?.pi === page
  // Any note with a square can be dragged to where its notehead really is.
  const selMovable = !!selNote?.box && selPiece?.pi === page
  // The selected note has no square on the page: it can be given one.
  const selLoose = !!selNote && !selNote.box && selPiece?.pi === page
  const headIdx = headSel && !sel ? (p.heads ?? []).findIndex((h) => h.x0 === headSel[0] && h.y0 === headSel[1] && h.x1 === headSel[2] && h.y1 === headSel[3]) : -1
  const selHead = headIdx >= 0 ? headSel : null
  useEffect(() => setHeadSel(null), [page])
  useEffect(() => {
    if (sel) setHeadSel(null)
  }, [sel])
  const removeSquare = () => {
    if (headIdx < 0) return
    change((ps) => removeHead(ps[page], headIdx))
    setHeadSel(null)
  }
  const selKey = sel ? `${barIdx}.${sel.piece}.${sel.voice}.${sel.i}` : ""
  // More notes of the measure selected with the first (⇧ or ⌘ click): changes go to all of them.
  const [more, setMore] = useState<Sel[]>([])
  useEffect(() => setMore([]), [selKey])
  const moreBoxes = more.flatMap((m) => {
    const pc = current?.pieces[m.piece]
    const b = pc && pc.pi === page ? noteSpot(pages[pc.pi], pages[pc.pi]?.measures[pc.mi]?.[m.voice][m.i]) : null
    return b ? [b] : []
  })
  useEffect(() => setPlacing(false), [selKey, page])
  const focus = {
    measure: shownPiece ? pages[shownPiece.pi].measures[shownPiece.mi]?.box ?? null : null,
    note: spot ?? selHead,
    label: selHead ? t("review.looseSquare") : selNote ? `${noteName(selNote.pitch)} · ${durName(selNote.dur)}${selEdited ? ` · ${t("review.edited")}` : ""}${selAdded ? ` · ${t("review.added")}` : ""}` : undefined,
  }
  // Selecting a note on the other page of a split measure turns to that page.
  useEffect(() => {
    if (selPiece && selPiece.pi !== page) setPage(selPiece.pi)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selPiece?.pi])
  const keyChanged = fifths !== review.key_fifths

  const change = (mutate: (ps: Page[]) => void) =>
    setDraft((d) => {
      const next = structuredClone(d.pages)
      mutate(next)
      return { ...d, pages: next, history: [...d.history.slice(-99), snap(d)], dirty: true }
    })
  // Words sung onto the notes: verse 1 on the score's own notes, a later verse on its own pages. One step for Undo.
  const changeWords = (mutate: (ps: Page[], extra: Page[][]) => void) =>
    setDraft((d) => {
      const next = structuredClone(d.pages)
      const extra = structuredClone(d.extra)
      mutate(next, extra)
      return { ...d, pages: next, extra, history: [...d.history.slice(-99), snap(d)], dirty: true }
    })
  // The words "Sing the words" proposes, shown on the page until they are applied or discarded.
  const [singWords, setSingWords] = useState<SingWord[] | null>(null)
  const undo = () =>
    setDraft((d) => (d.history.length ? { ...d, ...d.history[d.history.length - 1], history: d.history.slice(0, -1), dirty: true } : d))
  // An edit accepted from the assistant: same draft and Undo as a manual edit. A transpose already
  // moves the notes, so the key change must not re-read them (respell off).
  const applyAssistant = (plan: Extract<Plan, { kind: "score" }>) =>
    setDraft((d) => {
      const next = structuredClone(d.pages)
      plan.apply(next)
      const s = plan.settings ?? {}
      return {
        ...d,
        pages: next,
        ...(s.fifths != null ? { fifths: s.fifths, respell: false } : {}),
        ...(s.bpm != null ? { bpm: s.bpm } : {}),
        history: [...d.history.slice(-99), snap(d)],
        dirty: true,
      }
    })
  const [side, setSide] = useState<"score" | "assistant">("score")
  const sections: LyricSection[] = hymn.lyrics?.length ? hymn.lyrics : parseLyricText(detail.lyricsText ?? "")
  const selIndex = sel && current ? current.pieces.slice(0, sel.piece).reduce((a, x) => a + (pages[x.pi]?.measures[x.mi]?.[sel.voice].length ?? 0), 0) + sel.i : undefined
  const hymnState: HymnState = { title: review.title, pages, fifths, ts, bpm, sections, selection: { bar: barIdx, voice: sel?.voice, index: selIndex } }
  const saveAssistantLyrics = async (next: LyricSection[]) => {
    // The assistant edits plain lines; bold / italic / underline follow the words it changed.
    const clean = cleanLyrics(rebaseMarks(sections, next))
    await studio.saveLyrics(slug, lyricsToPlainText(clean), clean)
    await refresh()
  }
  const discard = () => {
    drafts.delete(slug)
    setDraftState(fresh(detail))
    setSel(null)
  }
  const setting = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch, dirty: true }))

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = !!(e.target as HTMLElement).closest("input, textarea, [role=combobox], [contenteditable]")
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !typing) {
        e.preventDefault()
        undo()
      } else if (e.key.toLowerCase() === "a" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        setAdding((on) => !on)
      } else if (e.key === " " && !typing) {
        e.preventDefault()
        if (playing) stopPlay()
        else playFrom(barIdx, e.shiftKey)
      } else if (e.key.toLowerCase() === "n" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault()
        nextProblem(e.shiftKey ? -1 : 1)
      } else if (e.key === "Tab" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // Tab / Shift+Tab: the next / previous measure, staying on the selected note's voice.
        const to = barIdx + (e.shiftKey ? -1 : 1)
        if (!bars[to]) return
        e.preventDefault()
        const voice = sel?.voice
        pickBar(to)
        const first = bars[to].pieces[0]
        if (voice && pages[first.pi]?.measures[first.mi]?.[voice].length) setSel({ piece: 0, voice, i: 0 })
      } else if ((e.key === "Backspace" || e.key === "Delete") && selHead && !typing) {
        e.preventDefault()
        removeSquare()
      } else if (e.key === "Escape" && (adding || placing || selHead)) (setAdding(false), setPlacing(false), setHeadSel(null))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const save = async () => {
    setSaving(true)
    try {
      const out = structuredClone(pages)
      out[0] = { ...out[0], key_fifths: fifths, time_signature: ts, tempo_bpm: bpm }
      // (the later verses' pages go along only when their words were changed here)
      const versesChanged = JSON.stringify(draft.extra) !== JSON.stringify(detail.transcription.extra_verses ?? [])
      await studio.saveEdits(slug, out, keyChanged && draft.respell ? review.key_fifths : null, versesChanged ? draft.extra : undefined)
      drafts.delete(slug)
      toast.success(t("review.saved"))
      await refresh()
    } catch (e) {
      toast.error(t("review.saveFailed", { error: String(e).slice(0, 300) }))
    } finally {
      setSaving(false)
    }
  }

  const pickBar = (i: number) => {
    setSelBar(i)
    setSel(null)
    setPage(bars[i].page)
  }
  // Jump to a flagged note: its page, its measure, and the note itself selected in the editor.
  const showFlag = (f: OpenFlag) => {
    setPage(f.pi)
    const n = f.notes[0]
    const bi = n ? bars.findIndex((b) => b.pieces.some((x) => x.pi === n.pi && x.mi === n.mi)) : -1
    if (bi < 0) return
    setSelBar(bi)
    setSel({ piece: bars[bi].pieces.findIndex((x) => x.pi === n.pi && x.mi === n.mi), voice: n.voice, i: n.i })
  }

  // ---- playback: hear the measure, or the hymn from here on, while the page follows along
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState<Voice[]>([])
  // The notes sounding right now (lit on the page and in the measure while it plays).
  const [sounding, setSounding] = useState<{ pi: number; note: Note }[]>([])
  const player = useRef<{ timers: number[]; tones: HeldTone[] }>({ timers: [], tones: [] })
  const stopPlay = useCallback(() => {
    player.current.timers.forEach((id) => window.clearTimeout(id))
    player.current.tones.forEach((tone) => tone.stop())
    player.current = { timers: [], tones: [] }
    setPlaying(false)
    setSounding([])
  }, [])
  useEffect(() => stopPlay, [stopPlay])
  /** Play measure `start` (from the selected note, when there is one) and, unless `only`, on to the end. */
  const playFrom = (start: number, only: boolean) => {
    stopPlay()
    if (!bars[start]) return
    const spb = 60 / bpm
    const { timers, tones } = player.current
    const later = (fn: () => void, beatsFromNow: number) => timers.push(window.setTimeout(fn, beatsFromNow * spb * 1000))
    // Start at the selected note; with none, at the part of the measure on the page showing (a measure cut by a
    // page break starts on the previous page, but "from here" on the next page means its notes there).
    const firstPieces = pieceStarts(pages, bars[start])
    const skip =
      start !== barIdx ? 0
      : sel ? onsetOf(barNotes(pages, bars[start], sel.voice), selIndex ?? 0)
      : firstPieces.find((x) => x.pi === page)?.at ?? 0
    const startPage = firstPieces.filter((x) => x.at <= skip + 1e-3).pop()?.pi
    if (startPage != null && startPage !== page) setPage(startPage)
    let at = -skip
    for (let i = start; i < (only ? start + 1 : bars.length); i++) {
      const { len, cues } = barCues(pages, bars[i], muted)
      if (i > start)
        later(() => {
          setSelBar(i)
          setSel(null)
          setPage(bars[i].page)
        }, at)
      // A measure cut by a page break: turn to the next page as its piece there starts sounding.
      for (const piece of pieceStarts(pages, bars[i]).slice(1))
        if (piece.pi !== bars[i].page && at + piece.at > 1e-3) later(() => setPage(piece.pi), at + piece.at)
      for (const c of cues) {
        const f = frequency(c.pitch)
        if (at + c.at < -1e-3) continue
        later(() => {
          // (a rest makes no sound, but lights up while it is counted)
          if (f != null) tones.push(startTone([f], c.dur * spb, sound))
          setSounding((s) => [...s, ...c.notes])
        }, at + c.at)
        later(() => setSounding((s) => s.filter((x) => !c.notes.includes(x))), at + c.at + c.dur)
      }
      at += len || lens[i] || barLen
    }
    later(stopPlay, at + 0.5)
    setPlaying(true)
  }

  const soundingBoxes = useMemo(
    () => sounding.flatMap((x) => (x.pi === page ? [noteSpot(pages[page], x.note)].filter((b): b is Box => !!b) : [])),
    [sounding, page, pages],
  )
  const soundingNotes = useMemo(() => new Set(sounding.map((x) => x.note)), [sounding])

  // ---- problems: measures whose beats don't add up, and measures holding a flagged note
  const flagBar = (f: OpenFlag) => {
    const n = f.notes[0]
    return n ? bars.findIndex((b) => b.pieces.some((x) => x.pi === n.pi && x.mi === n.mi)) : -1
  }
  const problems = [...new Set([...status.flatMap((ok, i) => (ok ? [] : [i])), ...flagged.map(flagBar).filter((i) => i >= 0)])].sort((a, b) => a - b)
  const nextProblem = (dir: 1 | -1 = 1) => {
    if (!problems.length) return
    const to = dir > 0 ? problems.find((i) => i > barIdx) ?? problems[0] : [...problems].reverse().find((i) => i < barIdx) ?? problems[problems.length - 1]
    const f = flagged.find((x) => flagBar(x) === to)
    if (f) showFlag(f)
    else pickBar(to)
  }

  // ---- copy a measure onto another; put a measure back as it was last saved
  const [hasClip, setHasClip] = useState(!!clipboard)
  const copyBar = () => {
    if (!current) return
    clipboard = Object.fromEntries(VOICES.map((v) => [v, structuredClone(barNotes(pages, current, v))])) as Record<Voice, Note[]>
    setHasClip(true)
    toast.success(t("review.copied", { n: barIdx + 1 }))
  }
  const pasteBar = () => {
    const clip = clipboard
    if (!clip || !current) return
    const same = VOICES.every((v) => barNotes(pages, current, v).length === clip[v].length)
    // A measure cut by a line break keeps its two halves: it only takes notes one for one.
    if (!same && current.pieces.length > 1) return toast.error(t("review.pasteSplit"))
    change((ps) => {
      for (const v of VOICES) {
        const old = barNotes(ps, current, v)
        if (same) old.forEach((n, k) => Object.assign(n, { pitch: clip[v][k].pitch, dur: clip[v][k].dur, tie: clip[v][k].tie ?? null }))
        else {
          const { pi, mi } = current.pieces[0]
          // Notes keep the squares and words that were there, in order; extra ones have none yet.
          ps[pi].measures[mi][v] = clip[v].map((n, k) => ({
            pitch: n.pitch,
            dur: n.dur,
            tie: n.tie ?? null,
            syllable: old[k]?.syllable ?? null,
            syllabic: old[k]?.syllabic ?? null,
            ...(old[k]?.box ? { box: old[k].box, added: old[k].added } : {}),
          }))
        }
      }
    })
    setSel(null)
  }
  const savedBar = current?.pieces.every(({ pi, mi }) => JSON.stringify(detail.transcription.pages[pi]?.measures[mi]) === JSON.stringify(pages[pi].measures[mi]))
  const revertBar = () => {
    if (!current) return
    change((ps) =>
      current.pieces.forEach(({ pi, mi }) => {
        const was = detail.transcription.pages[pi]?.measures[mi]
        if (was) ps[pi].measures[mi] = structuredClone(was)
      }),
    )
    setSel(null)
  }

  // What is printed under a square on this page, read from its image as the square moves (lib/note-guess.ts).
  const pageSrc = slug ? asset(slug, `pages/page${page + 1}.png`) : null
  const [reader, setReader] = useState<{ src: string; read: PageReader } | null>(null)
  const pageNow = useRef({ pg: p, fifths })
  pageNow.current = { pg: p, fifths }
  useEffect(() => {
    if (!pageSrc) return
    let live = true
    // (made once per page: the image doesn't change, and the page's notes are read through `pageNow`)
    loadPageReader(pageSrc, pageNow.current.pg, pageNow.current.fifths).then(
      (read) => live && setReader({ src: pageSrc, read }),
      () => {}, // no image to read: the square works as before, without a guess
    )
    return () => void (live = false)
  }, [pageSrc])
  const guessAt = useCallback((box: Box): Guess | null => (reader && reader.src === pageSrc ? reader.read(box, pageNow.current.pg, pageNow.current.fifths) : null), [reader, pageSrc])
  const probe = useCallback(
    (box: Box) => {
      const g = guessAt(box)
      if (!g) return null
      if (g.kind === "none") return { text: t("review.guess.none"), sure: false }
      const what = g.kind === "rest" ? [t("review.guess.rest", { dur: durName(g.dur ?? 1) })] : [durName(g.dur ?? 1), ...(g.pitch ? [noteName(g.pitch)] : []), ...(g.shape ? [t(`review.guess.shape.${g.shape}`)] : [])]
      return { text: `${g.sure ? "" : `${t("review.guess.unsure")} `}${what.join(" · ")}`, sure: g.sure }
    },
    [guessAt, t, durName, noteName],
  )

  // Add mode: a square placed on the page becomes a note in the measure under it (pitch from its
  // height on the staff, voice, place and length from the notes around it), selected for editing.
  const addOnPage = (drawn: Box | null, x: number, y: number) => {
    const pg = pages[page]
    // What is printed there: a click lands the square on the notehead found, and the note takes its pitch and (when clear) its length.
    const seen = placing ? null : guessAt(drawn ?? headBox(pg, x, y))
    const box =
      drawn ??
      (seen?.kind === "note" && seen.head
        ? headBox(pg, (seen.head[0] + seen.head[2]) / 2, (seen.head[1] + seen.head[3]) / 2)
        : seen?.kind === "rest" && seen.head
          ? (seen.head.map(Math.round) as Box) // (a rest's square is the rest itself, taller than a notehead)
          : headBox(pg, x, y))
    const hint = seen && seen.kind !== "none" && seen.pitch ? { pitch: seen.pitch, dur: seen.durSure && seen.dur ? seen.dur : undefined } : undefined
    // Marking the selected note: it keeps its pitch, length and place, and gets this square.
    if (placing && sel && selPiece && selLoose) {
      const { pi, mi } = selPiece
      change((ps) => {
        const n = ps[pi].measures[mi]?.[sel.voice][sel.i]
        if (n) (n.box = box), (n.added = true)
      })
      setPlacing(false)
      setPulse((n) => n + 1)
      return
    }
    const put = placeNote(pg, box, fifths, addVoice === "auto" ? undefined : addVoice, hint)
    if (!put) return void toast.error(t(pg.measures.some((m) => m.box) ? "review.addOutside" : "review.noBoxes"))
    const mutate = (ps: Page[]) => void ps[page].measures[put.mi][put.voice].splice(put.at, put.remove, ...put.notes)
    // (measures are grouped by their length, which the new note may change: find its measure afterwards)
    const next = structuredClone(pages)
    mutate(next)
    const nb = groupBars(next, barLen)
    const bi = nb.findIndex((b) => b.pieces.some((pc) => pc.pi === page && pc.mi === put.mi))
    change(mutate)
    if (bi >= 0) {
      setSelBar(bi)
      setSel({ piece: nb[bi].pieces.findIndex((pc) => pc.pi === page && pc.mi === put.mi), voice: put.voice, i: put.i })
    }
    const note = put.notes[put.i - put.at]
    const f = frequency(note.pitch)
    if (f) startTone([f], Math.min(2, (note.dur * 60) / bpm), sound)
    setPulse((n) => n + 1)
  }
  // The selected note's square was dragged or resized on the page.
  const moveOnPage = (box: Box, resized: boolean) => {
    if (!sel || !selPiece || !selNote?.box) return
    const { pi, mi } = selPiece
    // (it may land in another measure, and measures are grouped by their length: find it afterwards)
    const next = structuredClone(pages)
    const at = moveNote(next[pi], mi, sel.voice, sel.i, box, fifths, !resized)
    const from = selNote.box
    change((ps) => {
      moveNote(ps[pi], mi, sel.voice, sel.i, box, fifths, !resized)
      // The red square it was dragged away from goes, unless another voice sings that notehead.
      dropLooseHeads(ps[pi], from)
    })
    const nb = groupBars(next, barLen)
    const bi = nb.findIndex((b) => b.pieces.some((pc) => pc.pi === pi && pc.mi === at.mi))
    if (bi < 0) return
    setSelBar(bi)
    setSel({ piece: nb[bi].pieces.findIndex((pc) => pc.pi === pi && pc.mi === at.mi), voice: sel.voice, i: at.i })
    const moved = next[pi].measures[at.mi][sel.voice][at.i]
    const f = moved.pitch !== selNote.pitch ? frequency(moved.pitch) : null
    if (f) startTone([f], Math.min(2, (moved.dur * 60) / bpm), sound)
  }

  // ---- bar lines: the converter may miss one (two measures read as one) or see one that is not there
  const barPiece = shownPiece
  const barBox = barPiece ? pages[barPiece.pi]?.measures[barPiece.mi]?.box : undefined
  const lineBefore = barPiece ? beside(pages[barPiece.pi], barPiece.mi, -1) : null
  const lineAfter = barPiece ? beside(pages[barPiece.pi], barPiece.mi, 1) : null
  /** Make a change to the measures (lib/measures.ts) and stay on the measure stored at `keep`. */
  const editBars = (run: (ps: Page[], extra: Page[][]) => BarEdit | null, keep: { pi: number; mi: number }) => {
    const next = structuredClone(pages)
    const done = run(next, structuredClone(draft.extra))
    if (!done) return void toast.error(t("review.barOutside"))
    changeWords((ps, extra) => void run(ps, extra))
    const bi = groupBars(next, barLen).findIndex((b) => b.pieces.some((pc) => pc.pi === keep.pi && pc.mi === keep.mi))
    setSel(null)
    setMore([])
    if (bi >= 0) setSelBar(bi)
    setBarTool(null)
    if (done.uneven.length) toast.warning(t("review.barUneven", { verses: done.uneven.join(", ") }))
  }
  const barOnPage = (_drawn: Box | null, x: number) => {
    if (!barPiece || !barTool) return
    const { pi, mi } = barPiece
    if (barTool === "split") editBars((ps, ex) => splitMeasure(ps, ex, pi, mi, x), { pi, mi })
    else if (barTool === "before" && lineBefore !== null) editBars((ps, ex) => moveBarLine(ps, ex, pi, lineBefore, x), { pi, mi })
    else if (barTool === "after" && lineAfter !== null) editBars((ps, ex) => moveBarLine(ps, ex, pi, mi, x), { pi, mi })
  }
  const joinBar = (dir: -1 | 1) => {
    if (!barPiece) return
    const first = dir < 0 ? lineBefore : barPiece.mi
    if (first === null || (dir > 0 && lineAfter === null)) return
    editBars((ps, ex) => joinMeasures(ps, ex, barPiece.pi, first), { pi: barPiece.pi, mi: first })
  }
  const pickBarTool = (tool: NonNullable<typeof barTool>) => {
    setAdding(false)
    setPlacing(false)
    setBarTool(barTool === tool ? null : tool)
  }

  // A click on the page image: the note under the pointer (clicking it again moves to the next
  // voice sharing that notehead, e.g. a unison), else the measure there.
  const pickOnPage = (x: number, y: number, extend = false) => {
    const same = (a: Sel, b: Sel | null) => !!b && a.piece === b.piece && a.voice === b.voice && a.i === b.i
    const pad = 6
    const inside = (b?: number[] | null, d = 0) => !!b && x >= b[0] - d && x <= b[2] + d && y >= b[1] - d && y <= b[3] + d
    const hits: { bar: number; sel: Sel; area: number }[] = []
    let measureHit: number | null = null
    bars.forEach((b, bi) =>
      b.pieces.forEach((pc, piece) => {
        if (pc.pi !== page) return
        const m = pages[pc.pi].measures[pc.mi]
        if (!m) return
        if (inside(m.box)) measureHit ??= bi
        for (const voice of ["soprano", "alto", "tenor", "bass"] as const) {
          m[voice].forEach((n, i) => {
            // (where the head was found, or where the note shows now: a changed pitch moves its green square;
            //  a note made a rest keeps its square, so it can be picked and changed back)
            if (inside(n.box, pad) || inside(noteSpot(pages[pc.pi], n), pad)) hits.push({ bar: bi, sel: { piece, voice, i }, area: (n.box![2] - n.box![0]) * (n.box![3] - n.box![1]) })
          })
        }
      }),
    )
    if (hits.length) {
      hits.sort((a, b) => a.area - b.area)
      if (extend && sel) {
        // ⇧/⌘ click: add every voice's note at this notehead to the selection (again takes them out).
        const here = hits.filter((h) => h.bar === barIdx && !same(h.sel, sel)).map((h) => h.sel)
        const has = (s: Sel) => more.some((m) => same(s, m))
        if (here.length) setMore(here.every(has) ? more.filter((m) => !here.some((h) => same(h, m))) : [...more, ...here.filter((h) => !has(h))])
        return
      }
      setMore([])
      const at = hits.findIndex((h) => h.bar === barIdx && same(h.sel, sel))
      const next = hits[at >= 0 ? (at + 1) % hits.length : 0]
      setSelBar(next.bar)
      setSel(next.sel)
      return
    }
    // A detected square with no note under it: pick the square itself.
    const loose = displayHeads(p, flagged, page).find((h) => (showOk || !h.ok) && inside([h.x0, h.y0, h.x1, h.y1], pad))
    if (measureHit !== null || loose) setSel(null)
    if (measureHit !== null) setSelBar(measureHit)
    setHeadSel(loose ? [loose.x0, loose.y0, loose.x1, loose.y1] : null)
  }

  return (
    <>
      <PageHeader
        title={review.title}
        sub={t("review.sub", { author: hymn.author || t("review.unknownAuthor"), key: keyName(fifths) ?? t("review.unknownKey"), time: ts, bpm, measures: bars.length })}
        badge={
          draft.dirty ? (
            <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">{t("review.unsaved")}</Badge>
          ) : flagged.length ? (
            <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{t("review.toCheck", { count: flagged.length })}</Badge>
          ) : (
            <Badge className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">{t("review.allMatch")}</Badge>
          )
        }
      >
        {draft.dirty ? (
          <>
            <Button variant="ghost" onClick={undo} disabled={!draft.history.length || saving}><Undo2 /> {t("review.undo")}</Button>
            <Button variant="outline" onClick={discard} disabled={saving}><RotateCcw /> {t("common.discard")}</Button>
            <Button onClick={save} disabled={saving}>
              {saving ? <><Loader2 className="animate-spin" /> {t("review.rebuilding")}</> : t("review.save")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" onClick={() => studio.reveal(slug)}>{t("review.showFiles")}</Button>
            {review.notesReviewed ? (
              <Button variant="outline" title={t("review.notesCheckedHint")} onClick={() => go("lyrics")}><Check /> {t("review.notesChecked")}</Button>
            ) : (
              <Button onClick={async () => { await studio.markNotesReviewed(slug); await refresh(); go("lyrics") }}>{t("review.looksRight")}</Button>
            )}
          </>
        )}
      </PageHeader>

      <div className="grid grid-cols-[1fr_320px] gap-5">
        <div className="flex min-w-0 flex-col gap-5">
          <Card className="gap-3 p-4">
            <div className="flex items-center gap-3">
              <Tabs value={String(page)} onValueChange={(v) => setPage(Number(v))}>
                <TabsList>
                  {pages.map((_, i) => (
                    <TabsTrigger key={i} value={String(i)}>{t("review.page", { n: i + 1 })}</TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <Button size="sm" variant={adding ? "default" : "outline"} aria-pressed={adding} title={t("review.addNoteTitle")} onClick={() => setAdding(!adding)}>
                <SquarePlus /> {adding ? t("review.addNoteDone") : t("review.addNote")}
              </Button>
              {adding && (
                <div className="flex items-center gap-1" role="group" aria-label={t("review.addVoice")}>
                  <span className="mr-1 text-xs text-muted-foreground">{t("review.addVoice")}</span>
                  {(["auto", ...VOICES] as const).map((v) => (
                    <button
                      key={v}
                      aria-pressed={addVoice === v}
                      title={v === "auto" ? t("review.addVoiceAutoHint") : undefined}
                      onClick={() => setAddVoice(v)}
                      className={cn("h-8 rounded-md border px-2.5 text-xs", addVoice === v && "border-violet-600 bg-violet-600/10 font-semibold")}
                    >
                      {v === "auto" ? t("review.addVoiceAuto") : voiceName(v)}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex-1" />
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch size="sm" checked={follow} onCheckedChange={setFollow} /> {t("review.zoomToSelection")}
              </label>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <input type="checkbox" checked={showOk} onChange={(e) => setShowOk(e.target.checked)} /> {t("review.showAll")}
              </label>
            </div>
            <ScanView
              src={asset(slug, `pages/page${page + 1}.png`)}
              alt={t("review.page", { n: page + 1 })}
              size={[W, H]}
              heads={displayHeads(p, flagged, page)}
              showOk={showOk}
              edited={edited}
              sounding={soundingBoxes}
              measure={focus.measure}
              note={focus.note}
              label={focus.label}
              pulse={pulse}
              follow={follow}
              focusKey={`${page}:${barIdx}:${sel ? `${sel.piece}.${sel.voice}.${sel.i}` : "-"}:${focus.note && !selAdded ? Math.round(focus.note[1]) : "-"}:${selHead ? selHead.join(",") : ""}`}
              onPick={pickOnPage}
              also={moreBoxes}
              added={added}
              words={singWords?.filter((w) => w.pi === page)}
              adding={adding || (placing && selLoose) || (!!barTool && !!barBox)}
              onAdd={barTool ? barOnPage : addOnPage}
              ghost={barTool && barBox ? (x) => [x - 1, barBox[1], x + 1, barBox[3]] : (x, y) => headBox(p, x, y)}
              probe={barTool ? undefined : probe}
              editable={selMovable}
              onEdit={moveOnPage}
            />
            <div className={cn("text-xs", adding || placing || barTool ? "font-medium text-violet-700 dark:text-violet-400" : "text-muted-foreground")}>
              {t(barTool ? (barTool === "split" ? "review.barClickSplit" : "review.barClickMove") : placing && selLoose ? "review.placeHint" : adding ? "review.addHint" : selMovable ? "review.addedHint" : "review.clickToSelect")}
            </div>
            {selHead && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{t("review.looseHint")}</span>
                <Button size="sm" variant="outline" className="text-destructive" onClick={removeSquare}>
                  <Trash2 /> {t("review.removeSquare")}
                </Button>
              </div>
            )}
            {selLoose && selNote && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{t("review.noSquare", { note: noteName(selNote.pitch) })}</span>
                <Button size="sm" variant={placing ? "default" : "outline"} aria-pressed={placing} onClick={() => setPlacing(!placing)}>
                  <SquarePlus /> {placing ? t("review.placeCancel") : t("review.placeSquare")}
                </Button>
              </div>
            )}
            {added.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="inline-block size-3 rounded-sm border-2 border-violet-600 bg-violet-600/15" /> {t("review.addedLegend", { count: added.length })}
              </div>
            )}
            {edited.length > 0 && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="inline-block size-3 rounded-sm border-2 border-emerald-600 bg-emerald-600/15" /> {t("review.editedLegend", { count: edited.length })}
              </div>
            )}
            {!focus.measure && current?.pieces.some((x) => x.pi === page) && (
              <div className="text-xs text-muted-foreground">{t("review.noBoxes")}</div>
            )}
          </Card>

          <Card className="gap-3 p-4">
            <div className="flex items-center gap-3">
              <div className="text-sm font-semibold">{t("review.measure", { n: barIdx + 1 })}</div>
              {barIdx === 0 && status[0] && current && current.pieces.length === 1 && bars.length > 1 && <span className="text-xs text-muted-foreground">{t("review.pickup")}</span>}
              {current && current.pieces.length > 1 && <span className="text-xs text-muted-foreground">{t("review.continues")}</span>}
              {current && meters[barIdx] !== (barIdx > 0 ? meters[barIdx - 1] : ts) && (
                <Badge variant="secondary">{t("meter.changesTo", { ts: meters[barIdx] })}</Badge>
              )}
              <div className="flex-1" />
              {problems.length > 0 && (
                <Button size="sm" variant="outline" title={t("review.nextProblemHint")} onClick={() => nextProblem()}>
                  <SkipForward /> {t("review.nextProblem", { count: problems.length })}
                </Button>
              )}
              <Button size="sm" variant="ghost" disabled={barIdx === 0} onClick={() => pickBar(barIdx - 1)}>{t("review.previous")}</Button>
              <Button size="sm" variant="ghost" disabled={barIdx >= bars.length - 1} onClick={() => pickBar(barIdx + 1)}>{t("review.next")}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {playing ? (
                <Button size="sm" onClick={stopPlay}><Square /> {t("review.stop")}</Button>
              ) : (
                <>
                  <Button size="sm" variant="outline" title={t("review.playMeasureHint")} onClick={() => playFrom(barIdx, true)}><Play /> {t("review.playMeasure")}</Button>
                  <Button size="sm" variant="outline" title={t("review.playFromHint")} onClick={() => playFrom(barIdx, false)}><Play /> {t("review.playFrom")}</Button>
                </>
              )}
              <div className="ml-1 flex items-center gap-1" title={t("review.voicesHint")}>
                {VOICES.map((v) => {
                  const on = !muted.includes(v)
                  return (
                    <button
                      key={v}
                      aria-pressed={on}
                      disabled={playing}
                      onClick={() => setMuted(on ? [...muted, v] : muted.filter((x) => x !== v))}
                      className={cn("h-8 rounded-md border px-2 text-xs disabled:opacity-60", on ? "border-sky-500 bg-sky-500/10 font-semibold" : "text-muted-foreground line-through")}
                    >
                      {voiceName(v)}
                    </button>
                  )
                })}
              </div>
              <div className="flex-1" />
              <Button size="sm" variant="ghost" onClick={copyBar}><Copy /> {t("review.copyMeasure")}</Button>
              <Button size="sm" variant="ghost" disabled={!hasClip} onClick={pasteBar}><ClipboardPaste /> {t("review.pasteMeasure")}</Button>
              <Button size="sm" variant="ghost" disabled={savedBar} title={t("review.revertMeasureHint")} onClick={revertBar}><RotateCcw /> {t("review.revertMeasure")}</Button>
            </div>
            {/* Bar lines the converter got wrong: cut this measure in two, move one of its lines, or join it with the one beside it. */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-muted-foreground" title={t("review.barLinesHint")}>{t("review.barLines")}</span>
              <Button size="sm" variant={barTool === "split" ? "default" : "outline"} disabled={!barBox} title={t("review.barSplitHint")} onClick={() => pickBarTool("split")}>{t("review.barSplit")}</Button>
              <Button size="sm" variant={barTool === "before" ? "default" : "outline"} disabled={lineBefore === null} title={t(lineBefore === null ? "review.barNoneBeside" : "review.barMoveHint")} onClick={() => pickBarTool("before")}>{t("review.barMoveBefore")}</Button>
              <Button size="sm" variant={barTool === "after" ? "default" : "outline"} disabled={lineAfter === null} title={t(lineAfter === null ? "review.barNoneBeside" : "review.barMoveHint")} onClick={() => pickBarTool("after")}>{t("review.barMoveAfter")}</Button>
              <Button size="sm" variant="outline" disabled={lineBefore === null} title={t(lineBefore === null ? "review.barNoneBeside" : "review.barJoinHint")} onClick={() => joinBar(-1)}>{t("review.barJoinBefore")}</Button>
              <Button size="sm" variant="outline" disabled={lineAfter === null} title={t(lineAfter === null ? "review.barNoneBeside" : "review.barJoinHint")} onClick={() => joinBar(1)}>{t("review.barJoinAfter")}</Button>
            </div>
            {/* This bar's own time signature (a meter change inside the hymn), held until the next change. */}
            {current && (() => {
              const before = barIdx > 0 ? meters[barIdx - 1] : ts
              const own = measureTs(pages[current.pieces[0].pi]?.measures[current.pieces[0].mi])
              const setMeter = (v: string) =>
                change((ps) => {
                  const next = setBarMeter(ps, bars, barIdx, v === "same" ? null : v, ts, meterOnlyThis)
                  ps.splice(0, ps.length, ...next)
                })
              return (
                <div className="flex flex-wrap items-center gap-2" title={t("meter.hint")}>
                  <span className="text-xs text-muted-foreground">{t("meter.label")}</span>
                  <Select value={own ?? "same"} onValueChange={setMeter}>
                    <SelectTrigger size="sm" className="w-44"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="same">{t("meter.same", { ts: before })}</SelectItem>
                      {[...new Set([...(own && !TIMES.includes(own) ? [own] : []), ...TIMES])]
                        .filter((x) => x !== before)
                        .map((x) => (
                          <SelectItem key={x} value={x}>{x}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {barIdx < bars.length - 1 && (
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Checkbox checked={meterOnlyThis} onCheckedChange={(v) => setMeterOnlyThis(v === true)} />
                      {t("meter.onlyThis", { ts: before })}
                    </label>
                  )}
                </div>
              )
            })()}
            {current && (
              <NoteEditor
                pages={pages}
                bar={current}
                number={barIdx}
                barLen={lens[barIdx] ?? barLen}
                barOk={status[barIdx]}
                fifths={fifths}
                bpm={bpm}
                sound={sound}
                sel={sel}
                onSelect={setSel}
                more={more}
                onMore={setMore}
                toolsSlot={toolsEl}
                sounding={soundingNotes}
                onChange={change}
                onPlayed={() => setPulse((n) => n + 1)}
              />
            )}
          </Card>

          <SingAlong
            pages={pages}
            extra={draft.extra}
            bars={bars}
            barLen={barLen}
            ts={ts}
            bpm={bpm}
            sections={sections}
            language={hymn.language === "en" ? "en" : "es"}
            title={review.title}
            selBar={barIdx}
            stopPlay={stopPlay}
            onFollow={(i, pg) => {
              if (!bars[i]) return
              setSelBar(i)
              setSel(null)
              setPage(pg >= 0 ? pg : bars[i].page)
            }}
            onPreview={setSingWords}
            onApply={changeWords}
            onUndo={undo}
          />
        </div>

        <div className="flex flex-col gap-4">
          <div ref={setToolsEl} className="sticky top-0 z-10 empty:hidden" />
          <Tabs value={side} onValueChange={(v) => setSide(v as "score" | "assistant")}>
            <TabsList className="w-full">
              <TabsTrigger value="score">{t("chat.settingsTab")}</TabsTrigger>
              <TabsTrigger value="assistant"><Sparkles /> {t("chat.tab")}</TabsTrigger>
            </TabsList>
          </Tabs>
          {side === "assistant" ? (
            <AiChatPanel
              slug={slug}
              state={hymnState}
              applyScore={applyAssistant}
              saveLyrics={saveAssistantLyrics}
              showBar={pickBar}
              openSettings={() => go("settings")}
            />
          ) : (
          <>
          <Card className="gap-3 p-5 text-sm">
            <div className="font-semibold">{t("review.scoreSettings")}</div>
            <Field label={t("review.key")}>
              <Select value={String(fifths)} onValueChange={(v) => setting({ fifths: Number(v) })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {KEYS.map((k) => (
                    <SelectItem key={k} value={String(k)}>
                      {keyName(k)} · {k === 0 ? t("review.noAccidentals") : `${Math.abs(k)} ${k < 0 ? "♭" : "♯"}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {keyChanged && (
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <Checkbox checked={draft.respell} onCheckedChange={(v) => setting({ respell: v === true })} className="mt-0.5" />
                <span>{t("review.respell")}</span>
              </label>
            )}
            <Field label={t("review.time")}>
              <Select value={ts} onValueChange={(v) => setting({ ts: v })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(TIMES.includes(ts) ? TIMES : [ts, ...TIMES]).map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("review.tempo")}>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={30}
                  max={240}
                  value={bpm}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    if (v > 0) setting({ bpm: v })
                  }}
                  className="h-8 w-20"
                />
                <span className="text-muted-foreground">BPM (♩)</span>
              </div>
            </Field>
            <div className="text-xs text-muted-foreground">
              {t("review.inScore", { key: keyName(review.key_fifths) ?? review.key_fifths, time: review.time_signature, bpm: review.bpm })}
            </div>
          </Card>

          <Card className="gap-3 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {t("review.measures")} {bad > 0 && <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{t("review.off", { count: bad })}</Badge>}
            </div>
            <div className="text-xs text-muted-foreground">{meterChanges ? t("meter.measuresHelp", { beats: num(barLen), ts }) : t("review.measuresHelp", { beats: num(barLen) })}</div>
            {/* One group per page, so it's clear which measures are on which page (a measure split over two pages is under the page it starts on). */}
            <div className="flex flex-col gap-2.5">
              {[...new Set(bars.map((b) => b.page))].map((pg) => (
                <div key={pg} className="flex flex-col gap-1.5">
                  <div className={cn("flex items-center gap-2 text-xs font-medium", pg === page ? "text-foreground" : "text-muted-foreground")}>
                    {t("review.page", { n: pg + 1 })}
                    <div className="h-px flex-1 bg-border" />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {bars.map((b, i) =>
                      b.page !== pg ? null : (
                        <button
                          key={i}
                          data-ts={meters[i]}
                          onClick={() => pickBar(i)}
                          title={meters[i] !== ts ? t("meter.barTitle", { n: i + 1, page: b.page + 1, ts: meters[i] }) : t("review.measureTitle", { n: i + 1, page: b.page + 1 })}
                          className={cn(
                            "relative flex size-7.5 items-center justify-center rounded-md text-xs font-medium",
                            // A bar where the meter changes shows the new time signature on its corner.
                            meters[i] !== (i > 0 ? meters[i - 1] : ts) && "after:absolute after:-top-1.5 after:-right-1.5 after:rounded after:bg-sky-600 after:px-0.5 after:text-[8px] after:leading-3 after:text-white after:content-[attr(data-ts)]",
                            status[i] ? "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
                            i === barIdx && "ring-2 ring-sky-500",
                          )}
                        >
                          {i + 1}
                        </button>
                      ),
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card className="gap-3 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {t("review.needsLook")} <Badge variant="secondary">{flagged.length}</Badge>
            </div>
            {flagged.length === 0 && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Check className="size-4" /> {t("review.everyMatches")}</div>
            )}
            {flagged.map((f, i) => (
              <div key={i} className="flex items-center gap-2.5 text-sm">
                <TriangleAlert className="size-4 text-fuchsia-600" />
                <div className="flex-1">
                  <div className="font-medium">{t("review.flagPage", { page: f.pi + 1, pitch: noteName(f.pitch) })}</div>
                  <div className="text-xs text-muted-foreground">{t("review.shapeMismatch")}</div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => showFlag(f)}>{t("review.show")}</Button>
                <Button variant="ghost" size="sm" title={t("review.looksRightHint")} onClick={() => change((ps) => dismissFlag(ps, f.pi, f.fi))}>
                  <Check /> {t("review.looksRightFlag")}
                </Button>
              </div>
            ))}
          </Card>
          </>
          )}
        </div>
      </div>
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <div className="flex-1">{children}</div>
    </div>
  )
}
