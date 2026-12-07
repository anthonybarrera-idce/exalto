import { ArrowDown, ArrowUp, ChevronsDown, ChevronsUp, ClipboardPaste, Copy, Link2, Plus, Trash2, Volume2, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { indexByX } from "@/lib/add-note"
import { dropLooseHeads } from "@/lib/flags"
import { chordMates, isDotted, isTriplet, toggleDot, toggleTriplet } from "@/lib/playback"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { usePressHold } from "@/hooks/use-press-hold"
import { useLocale } from "@/hooks/use-locale"
import {
  beats,
  DURATIONS,
  durShort,
  frequency,
  isRest,
  near,
  normalizePitch,
  octavePitch,
  parsePitch,
  setAccidental,
  stepPitch,
  VOICES,
  type Bar,
  type Voice,
} from "@/lib/notes"
import type { Note, Page } from "@/lib/studio"
import { startTone, type Sound } from "@/lib/tone"
import { cn } from "@/lib/utils"

/** Which note is selected: piece of the bar (0, or 1 when it continues on the next line), voice, index. */
export type Sel = { piece: number; voice: Voice; i: number }

type Props = {
  pages: Page[]
  bar: Bar
  number: number
  barLen: number
  /** The bar is fine as it is (e.g. a pickup), even if it doesn't fill the meter */
  barOk?: boolean
  fifths: number
  bpm: number
  sound: Sound
  sel: Sel | null
  onSelect: (s: Sel | null) => void
  /** Called whenever a note sounds (to show it on the page) */
  onPlayed?: () => void
  /** Apply a change to the draft (the caller records it for undo). */
  onChange: (mutate: (pages: Page[]) => void) => void
  /** Where the selected note's settings go (the panel beside the page); under the measure when not given. */
  toolsSlot?: HTMLElement | null
  /** Notes sounding right now during playback (lit in amber) */
  sounding?: ReadonlySet<Note>
  /** More notes of the measure selected with `sel` (⇧ or ⌘ click): changes go to all of them */
  more?: Sel[]
  onMore?: (more: Sel[]) => void
}

/** Number keys set the length: 1 whole, 2 half, 4 quarter, 8 eighth, 6 sixteenth. */
const KEY_LENGTH: Record<string, number> = { "1": 4, "2": 2, "4": 1, "8": 0.5, "6": 0.25 }
/** The copied notes (kept while the app is open, so it can go to another measure or hymn). */
let copied: { voice: Voice; pitch: string; dur: number }[] | null = null
/** How far the pointer travels before a press on a note becomes a drag. */
const DRAG_PX = 6
/** A place in the measure's rows: the note at `i` of that voice (or the end, when i is the row's length). */
type Spot = { piece: number; voice: Voice; i: number }
const sameSel = (a: Sel, b: Sel) => a.piece === b.piece && a.voice === b.voice && a.i === b.i
// Changes that switch something on or off go by the first selected note, so every selected note ends up the same.
const isTied = (n: Note) => n.tie === "start" || n.tie === "continue"
const dotAll = (ref?: Note) => (n: Note) => void (ref && isDotted(n.dur) === isDotted(ref.dur) && (n.dur = toggleDot(n.dur)))
const tripletAll = (ref?: Note) => (n: Note) => void (ref && isTriplet(n.dur) === isTriplet(ref.dur) && (n.dur = toggleTriplet(n.dur)))
const tieAll = (ref?: Note) => (n: Note) => void (ref && !isRest(n.pitch) && (n.tie = isTied(ref) ? null : "start"))
const DEFAULT: Record<Voice, string> = { soprano: "C5", alto: "G4", tenor: "E4", bass: "C3" }

/** Edit one measure: four voice rows of notes; select one to change pitch/length, add, rest, tie or delete it. */
export function NoteEditor({ pages, bar, number, barLen, barOk, fifths, bpm, sound, sel, onSelect, onChange, onPlayed, toolsSlot, sounding, more, onMore }: Props) {
  const { t, num, noteName, durName, voiceName } = useLocale()
  const measureOf = (piece: number) => pages[bar.pieces[piece].pi].measures[bar.pieces[piece].mi]
  const note = sel ? measureOf(sel.piece)?.[sel.voice][sel.i] : undefined
  // Every selected note: the first one (its settings show in the panel), then the ones added to it.
  const extra = sel ? (more ?? []).filter((m) => !sameSel(m, sel) && !!measureOf(m.piece)?.[m.voice][m.i]) : []
  const picked = sel ? [sel, ...extra] : []
  const solo = () => extra.length && onMore?.([])
  const play = (n?: Note) => {
    const f = n && !isRest(n.pitch) ? frequency(n.pitch) : null
    const tone = f ? startTone([f], Math.min(2, (n!.dur * 60) / bpm), sound) : null
    onPlayed?.()
    return tone
  }
  // Press and hold a note chip, or the P key, to keep the note sounding until release.
  const chipHold = usePressHold()
  const keyHold = usePressHold()

  // "Whole chord": a length change also goes to the notes the other voices start at the same moment.
  const [chord, setChord] = useState(false)
  // Change the selected note (and hear it). `wide` changes (lengths) follow the "whole chord" switch.
  // `only`: just the first selected note (its syllable), not the others selected with it.
  const edit = (fn: (n: Note) => void, audition = true, wide = false, only = false) => {
    if (!sel || !note) return
    onChange((ps) => {
      const p = bar.pieces[sel.piece]
      const m = ps[p.pi].measures[p.mi]
      const n = m[sel.voice][sel.i]
      if (!n) return
      // (found before the change: a new length moves what comes after it)
      const all = new Set<Note>([n])
      if (wide && chord) for (const x of chordMates(m, sel.voice, sel.i)) all.add(m[x.voice][x.i])
      if (!only)
        for (const s of extra) {
          const q = bar.pieces[s.piece]
          const x = ps[q.pi].measures[q.mi][s.voice][s.i]
          if (x) all.add(x)
        }
      all.forEach(fn)
    })
    // The draft updates on the next render; hear the result now from a copy.
    const after = { ...note }
    fn(after)
    if (audition) play(after)
  }
  const insert = (where: "before" | "after" | "end", voice: Voice = sel?.voice ?? "soprano", piece = sel?.piece ?? bar.pieces.length - 1) => {
    const src = where !== "end" && note ? note : undefined
    const fresh: Note = { pitch: src?.pitch ?? lastPitch(voice, piece), dur: src?.dur ?? 1, tie: null, syllable: null, syllabic: null }
    const notes = measureOf(piece)[voice]
    const i = where === "before" ? sel!.i : where === "after" ? sel!.i + 1 : notes.length
    onChange((ps) => {
      const p = bar.pieces[piece]
      ps[p.pi].measures[p.mi][voice].splice(i, 0, fresh)
    })
    solo()
    onSelect({ piece, voice, i })
    play(fresh)
  }
  const lastPitch = (voice: Voice, piece: number) => {
    const ns = measureOf(piece)[voice].filter((n) => !isRest(n.pitch))
    return ns[ns.length - 1]?.pitch ?? DEFAULT[voice]
  }
  const remove = () => {
    if (!sel) return
    // (every selected note; from the end of each row, so the places still hold)
    const gone = [...picked].sort((a, b) => b.i - a.i)
    onChange((ps) => {
      for (const s of gone) {
        const p = bar.pieces[s.piece]
        const [n] = ps[p.pi].measures[p.mi][s.voice].splice(s.i, 1)
        // Its red square goes too, unless another voice sings that notehead.
        dropLooseHeads(ps[p.pi], n?.box)
      }
    })
    solo()
    const left = measureOf(sel.piece)[sel.voice].length - gone.filter((s) => s.piece === sel.piece && s.voice === sel.voice).length
    onSelect(left > 0 ? { ...sel, i: Math.min(sel.i, left - 1) } : null)
  }
  // Give the selected note to another voice of the measure (e.g. a note read as alto that the tenor sings).
  const toVoice = (voice: Voice) => {
    if (!sel || !note || voice === sel.voice) return
    const to = measureOf(sel.piece)[voice]
    const i = note.box ? indexByX(to, (note.box[0] + note.box[2]) / 2) : Math.min(sel.i, to.length)
    onChange((ps) => {
      const p = bar.pieces[sel.piece]
      const m = ps[p.pi].measures[p.mi]
      m[voice].splice(i, 0, ...m[sel.voice].splice(sel.i, 1))
    })
    solo()
    onSelect({ piece: sel.piece, voice, i })
  }
  // Copy the selected notes; paste puts copies right after the selected one (any voice, any measure).
  const [canPaste, setCanPaste] = useState(!!copied)
  const copy = () => {
    if (!note) return
    const order = (s: Sel) => s.piece * 1e4 + VOICES.indexOf(s.voice) * 1e3 + s.i
    copied = [...picked].sort((a, b) => order(a) - order(b)).map((s) => {
      const n = measureOf(s.piece)[s.voice][s.i]
      return { voice: s.voice, pitch: n.pitch, dur: n.dur }
    })
    setCanPaste(true)
  }
  const paste = () => {
    const clip = copied
    if (!sel || !clip?.length) return
    const fresh = (c: { pitch: string; dur: number }): Note => ({ pitch: c.pitch, dur: c.dur, tie: null, syllable: null, syllabic: null })
    const m = measureOf(sel.piece)
    const voices = VOICES.filter((v) => clip.some((c) => c.voice === v))
    // Notes of one voice go after the selected note. Notes of several voices each go to their own voice,
    // at the moment the selected note ends.
    const end = beats(m[sel.voice].slice(0, sel.i + 1))
    const puts = (voices.length === 1 ? [sel.voice] : voices).map((voice) => {
      let i = sel.i + 1
      if (voice !== sel.voice) {
        let at = 0
        i = m[voice].findIndex((n) => {
          const starts = at
          at += n.dur
          return starts >= end - 1e-3
        })
        if (i < 0) i = m[voice].length
      }
      return { voice, i, notes: clip.filter((c) => voices.length === 1 || c.voice === voice).map(fresh) }
    })
    onChange((ps) => {
      const p = bar.pieces[sel.piece]
      for (const put of puts) ps[p.pi].measures[p.mi][put.voice].splice(put.i, 0, ...put.notes)
    })
    solo()
    const own = puts.find((x) => x.voice === sel.voice)
    onSelect({ ...sel, i: sel.i + (own?.notes.length ?? 0) })
    play(own?.notes[own.notes.length - 1])
  }

  // Drag a note to another place in its voice, or into another voice's row.
  const press = useRef<(Spot & { x: number; y: number }) | null>(null)
  const [drag, setDrag] = useState<{ from: Spot; to: Spot | null } | null>(null)
  /** Where a note dropped at this point would go: before the first note whose middle is right of it. */
  const spotAt = (x: number, y: number): Spot | null => {
    const el = document.elementFromPoint(x, y)
    const row = el?.closest<HTMLElement>("[data-row]")
    if (!row) return null
    const lanes = [...row.querySelectorAll<HTMLElement>("[data-lane]")]
    const lane = el?.closest<HTMLElement>("[data-lane]") ?? lanes.find((l) => x <= l.getBoundingClientRect().right) ?? lanes[lanes.length - 1]
    if (!lane) return null
    const chips = [...lane.querySelectorAll<HTMLElement>("[data-chip]")]
    let i = chips.findIndex((c) => {
      const r = c.getBoundingClientRect()
      return x < r.left + r.width / 2
    })
    if (i < 0) i = chips.length
    return { piece: Number(lane.dataset.lane), voice: row.dataset.row as Voice, i }
  }
  /** Dropping there would leave the note where it is. */
  const sameSpot = (from: Spot, to: Spot) => from.piece === to.piece && from.voice === to.voice && (to.i === from.i || to.i === from.i + 1)
  const drop = (from: Spot, to: Spot) => {
    if (sameSpot(from, to)) return
    const same = from.piece === to.piece && from.voice === to.voice
    const i = same && from.i < to.i ? to.i - 1 : to.i
    onChange((ps) => {
      const a = bar.pieces[from.piece]
      const b = bar.pieces[to.piece]
      const [n] = ps[a.pi].measures[a.mi][from.voice].splice(from.i, 1)
      if (n) ps[b.pi].measures[b.mi][to.voice].splice(i, 0, n)
    })
    solo()
    onSelect({ piece: to.piece, voice: to.voice, i })
  }
  const endPress = (e: React.PointerEvent, done: boolean) => {
    chipHold.release()
    const p = press.current
    press.current = null
    if (!drag) return
    setDrag(null)
    const to = done ? spotAt(e.clientX, e.clientY) : null
    if (p && to) drop(p, to)
  }

  const move = (d: 1 | -1) => {
    if (!sel) return
    const len = measureOf(sel.piece)[sel.voice].length
    const i = sel.i + d
    if (i >= 0 && i < len) return onSelect({ ...sel, i })
    const piece = sel.piece + d
    if (piece >= 0 && piece < bar.pieces.length) {
      const n = measureOf(piece)[sel.voice].length
      if (n) onSelect({ piece, voice: sel.voice, i: d > 0 ? 0 : n - 1 })
    }
  }

  // Keyboard: ↑/↓ scale step (⇧ octave), ←/→ previous/next note, ⌫ delete, R rest, P play.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (!sel || t.closest("input, textarea, [role=combobox], [contenteditable]")) return
      if (e.metaKey || e.ctrlKey) {
        // ⌘C / ⌘V: copy the selected note, paste after it (text selected on the page still copies as text)
        const k = e.key.toLowerCase()
        if (e.shiftKey || e.altKey || window.getSelection()?.toString()) return
        if (k === "c" && note) copy()
        else if (k === "v" && copied) paste()
        else return
        return e.preventDefault()
      }
      const rest = note && isRest(note.pitch)
      if (e.key === "ArrowUp" && !rest) edit((n) => (n.pitch = e.shiftKey ? octavePitch(n.pitch, 1) : stepPitch(n.pitch, 1, fifths)))
      else if (e.key === "ArrowDown" && !rest) edit((n) => (n.pitch = e.shiftKey ? octavePitch(n.pitch, -1) : stepPitch(n.pitch, -1, fifths)))
      else if (e.key === "ArrowLeft") move(-1)
      else if (e.key === "ArrowRight") move(1)
      else if (e.key === "Backspace" || e.key === "Delete") remove()
      else if (e.key.toLowerCase() === "p") {
        if (!e.repeat) keyHold.press(play(note))
      }
      else if (e.key === "Escape") onSelect(null)
      else if (e.key === "." && !e.repeat) edit(dotAll(note), false, true)
      else if (e.key === "3" && !e.repeat) edit(tripletAll(note), false, true)
      else if (KEY_LENGTH[e.key] && !e.repeat) edit((n) => (n.dur = KEY_LENGTH[e.key]), false, true)
      else if (e.key.toLowerCase() === "t" && !rest && !e.repeat) edit(tieAll(note), false)
      else if (e.key.toLowerCase() === "r" && !e.repeat) edit((n) => (n.pitch = rest ? (isRest(n.pitch) ? "C4" : n.pitch) : "REST"), false)
      else return
      e.preventDefault()
    }
    const onKeyUp = (e: KeyboardEvent) => e.key.toLowerCase() === "p" && keyHold.release()
    window.addEventListener("keydown", onKey)
    window.addEventListener("keyup", onKeyUp)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("keyup", onKeyUp)
    }
  })

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        {VOICES.map((voice) => {
          const total = bar.pieces.reduce((a, _, k) => a + beats(measureOf(k)[voice]), 0)
          const ok = near(total, barLen) || (!!barOk && total > 0)
          return (
            <div key={voice} data-row={voice} className="flex items-stretch gap-2">
              <div className="w-16 shrink-0 truncate pt-2 text-xs font-medium text-muted-foreground">{voiceName(voice)}</div>
              <div className="flex min-h-11 flex-1 items-stretch gap-1 rounded-md bg-muted/50 p-1">
                {bar.pieces.map((_, piece) => (
                  <div key={piece} data-lane={piece} className={cn("relative flex flex-1 items-stretch gap-1", drag?.to?.voice === voice && drag.to.piece === piece && "rounded bg-sky-500/10", piece > 0 && "border-l-2 border-dashed border-border pl-1")} style={{ flexGrow: beats(measureOf(piece)[voice]) || 0.5 }}>
                    {measureOf(piece)[voice].map((n, i) => {
                      const on = sel?.piece === piece && sel.voice === voice && sel.i === i
                      const to = drag?.to
                      const here = !!to && to.piece === piece && to.voice === voice && !sameSpot(drag!.from, to)
                      const last = i === measureOf(piece)[voice].length - 1
                      return (
                        <button
                          key={i}
                          data-chip
                          onPointerDown={(e) => {
                            if (e.button !== 0) return
                            if (sel && onMore && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                              // ⇧/⌘ click: add this note to the selection (or take it out again)
                              const me = { piece, voice, i }
                              if (!sameSel(me, sel)) onMore(extra.some((m) => sameSel(m, me)) ? extra.filter((m) => !sameSel(m, me)) : [...extra, me])
                              return
                            }
                            solo()
                            e.currentTarget.setPointerCapture(e.pointerId)
                            press.current = { piece, voice, i, x: e.clientX, y: e.clientY }
                            onSelect({ piece, voice, i })
                            chipHold.press(play(n))
                          }}
                          onPointerMove={(e) => {
                            const p = press.current
                            if (!p) return
                            if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_PX) return
                            if (!drag) chipHold.release()
                            const next = spotAt(e.clientX, e.clientY)
                            const was = drag?.to
                            if (drag && was?.piece === next?.piece && was?.voice === next?.voice && was?.i === next?.i) return
                            setDrag({ from: { piece: p.piece, voice: p.voice, i: p.i }, to: next })
                          }}
                          onPointerUp={(e) => endPress(e, true)}
                          onPointerCancel={(e) => endPress(e, false)}
                          onLostPointerCapture={(e) => endPress(e, false)}
                          onClick={(e) => {
                            // Keyboard activation (Enter/Space); pointer presses are handled above
                            if (e.detail !== 0) return
                            onSelect({ piece, voice, i })
                            play(n)
                          }}
                          style={{ flexGrow: n.dur, flexBasis: 0 }}
                          title={`${noteName(n.pitch)} · ${durName(n.dur)}${n.syllable ? ` · “${n.syllable}”` : ""}`}
                          className={cn(
                            "flex min-w-10 cursor-grab touch-none flex-col items-start justify-center rounded px-1.5 py-1 text-left leading-tight",
                            drag?.from.piece === piece && drag.from.voice === voice && drag.from.i === i && "cursor-grabbing opacity-40",
                            // (where the dragged note would land: a bar on that side of this note)
                            here && to!.i === i && "shadow-[-3px_0_0_0_var(--color-sky-500)]",
                            here && last && to!.i === i + 1 && "shadow-[3px_0_0_0_var(--color-sky-500)]",
                            isRest(n.pitch) ? "bg-background/60 text-muted-foreground" : "bg-background shadow-xs",
                            on && "ring-2 ring-sky-500",
                            extra.some((m) => m.piece === piece && m.voice === voice && m.i === i) && "bg-sky-500/15 ring-2 ring-sky-400",
                            sounding?.has(n) && "bg-amber-300 ring-2 ring-amber-500 dark:bg-amber-500/50",
                          )}
                        >
                          <span className="text-sm font-semibold">
                            {noteName(n.pitch)}
                            {n.tie === "start" || n.tie === "continue" ? <span className="text-sky-600"> ⁀</span> : null}
                          </span>
                          <span className="text-xs text-muted-foreground">{durShort(n.dur)}{n.syllable ? ` · ${n.syllable}` : ""}</span>
                        </button>
                      )
                    })}
                  </div>
                ))}
                <button onClick={() => insert("end", voice)} title={t("note.addEnd", { voice: voiceName(voice) })} className="flex w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-background">
                  <Plus className="size-3.5" />
                </button>
              </div>
              <div className={cn("w-14 shrink-0 pt-2 text-right text-xs font-medium tabular-nums", ok ? "text-green-700 dark:text-green-400" : "text-amber-700 dark:text-amber-400")}>
                {num(total)}/{num(barLen)}
              </div>
            </div>
          )
        })}
      </div>

      {note && toolsSlot ? (
        createPortal(
          <NoteTools
            key={`${number}-${sel!.piece}-${sel!.voice}-${sel!.i}`}
            note={note}
            voice={sel!.voice}
            toVoice={toVoice}
            fifths={fifths}
            edit={edit}
            insert={insert}
            remove={remove}
            copy={copy}
            paste={canPaste ? paste : undefined}
            count={picked.length}
            play={() => play(note)}
            chord={chord}
            setChord={setChord}
            measure={number + 1}
            onClose={() => onSelect(null)}
          />,
          toolsSlot,
        )
      ) : note ? (
        <NoteTools
          key={`${number}-${sel!.piece}-${sel!.voice}-${sel!.i}`}
          note={note}
          voice={sel!.voice}
          toVoice={toVoice}
          fifths={fifths}
          edit={edit}
          insert={insert}
          remove={remove}
          copy={copy}
          paste={canPaste ? paste : undefined}
          count={picked.length}
          play={() => play(note)}
          chord={chord}
          setChord={setChord}
        />
      ) : (
        <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
          {t("note.keysHelp")}
        </div>
      )}
    </div>
  )
}

function NoteTools({
  note,
  voice,
  toVoice,
  fifths,
  edit,
  insert,
  remove,
  copy,
  paste,
  count,
  play,
  chord,
  setChord,
  measure,
  onClose,
}: {
  note: Note
  voice: Voice
  toVoice: (v: Voice) => void
  fifths: number
  edit: (fn: (n: Note) => void, audition?: boolean, wide?: boolean, only?: boolean) => void
  chord: boolean
  setChord: (on: boolean) => void
  insert: (w: "before" | "after") => void
  remove: () => void
  copy: () => void
  /** Paste the copied note after this one (not given when nothing has been copied) */
  paste?: () => void
  /** How many notes are selected (changes go to all of them) */
  count: number
  play: () => void
  /** Shown as a panel beside the page: the measure number for its heading, and how to close it */
  measure?: number
  onClose?: () => void
}) {
  const { t, num, durName, voiceName, noteName } = useLocale()
  const side = !!onClose
  const label = cn("text-xs text-muted-foreground", side ? "w-full" : "w-16")
  const rest = isRest(note.pitch)
  const [text, setText] = useState(rest ? "" : note.pitch)
  useEffect(() => setText(rest ? "" : note.pitch), [note.pitch, rest])
  const acc = parsePitch(note.pitch)?.acc ?? ""
  const tied = note.tie === "start" || note.tie === "continue"
  // The word or syllable sung on this note (the score's own text; the Lyrics screen keeps the verses).
  const setSyllable = (raw: string) => {
    const v = raw.trim()
    if (v === (note.syllable ?? "")) return
    edit((n) => {
      n.syllable = v || null
      n.syllabic = v ? n.syllabic ?? "single" : null
    }, false, false, true)
  }
  const commit = () => {
    const p = normalizePitch(text)
    if (p && p !== note.pitch) edit((n) => (n.pitch = p))
    else setText(rest ? "" : note.pitch)
  }

  return (
    <div className={cn("flex flex-col gap-3 border", side ? "rounded-xl bg-card p-4 shadow-sm" : "rounded-md p-3")}>
      {side && (
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <div className="text-sm font-semibold">{voiceName(voice)} · {noteName(note.pitch)} · {durName(note.dur)}</div>
            <div className="text-xs text-muted-foreground">{t("review.measure", { n: measure ?? 0 })}</div>
          </div>
          <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label={t("note.close")} title={t("note.close")}><X /></Button>
        </div>
      )}
      {count > 1 && <div className="rounded-md bg-sky-500/10 px-2 py-1 text-xs font-medium text-sky-700 dark:text-sky-300">{t("note.selectedCount", { n: count })}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <span className={label}>{t("note.pitch")}</span>
        <Input
          value={text}
          disabled={rest}
          placeholder="—"
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          className="h-8 w-20 font-mono"
          aria-label={t("note.pitchAria")}
        />
        <Tool label={t("note.stepUp")} disabled={rest} onClick={() => edit((n) => (n.pitch = stepPitch(n.pitch, 1, fifths)))}><ArrowUp /></Tool>
        <Tool label={t("note.stepDown")} disabled={rest} onClick={() => edit((n) => (n.pitch = stepPitch(n.pitch, -1, fifths)))}><ArrowDown /></Tool>
        <Tool label={t("note.octaveUp")} disabled={rest} onClick={() => edit((n) => (n.pitch = octavePitch(n.pitch, 1)))}><ChevronsUp /></Tool>
        <Tool label={t("note.octaveDown")} disabled={rest} onClick={() => edit((n) => (n.pitch = octavePitch(n.pitch, -1)))}><ChevronsDown /></Tool>
        <div className="flex rounded-md border">
          {([["b", "♭", t("note.flat")], ["", "♮", t("note.natural")], ["#", "♯", t("note.sharp")]] as const).map(([a, sym, label]) => (
            <button
              key={label}
              disabled={rest}
              title={label}
              onClick={() => edit((n) => (n.pitch = setAccidental(n.pitch, a)))}
              className={cn("h-8 w-8 text-sm disabled:opacity-40", !rest && acc === a && "bg-accent font-semibold")}
            >
              {sym}
            </button>
          ))}
        </div>
        <Button size="sm" variant={rest ? "secondary" : "outline"} onClick={() => edit((n) => (n.pitch = rest ? (isRest(n.pitch) ? "C4" : n.pitch) : "REST"), false)}>
          {rest ? t("note.makeNote") : t("note.makeRest")}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={label}>{t("note.length")}</span>
        <div className="flex flex-wrap gap-1">
          {DURATIONS.map((d) => (
            <button
              key={d.label}
              title={t("note.lengthTitle", { name: durName(d.dur), beats: num(d.dur, 3) })}
              onClick={() => edit((n) => (n.dur = d.dur), true, true)}
              className={cn("h-9 min-w-10 rounded-md border px-2 text-base", near(note.dur, d.dur) && "border-sky-500 bg-sky-500/10 font-semibold")}
            >
              {d.short}
            </button>
          ))}
          <button
            title={t("note.dotTitle")}
            aria-pressed={isDotted(note.dur)}
            onClick={() => edit(dotAll(note), true, true)}
            className={cn("h-9 rounded-md border border-dashed px-2 text-sm", isDotted(note.dur) && "border-sky-500 bg-sky-500/10 font-semibold")}
          >
            {t("note.dot")}
          </button>
          <button
            title={t("note.tripletTitle")}
            aria-pressed={isTriplet(note.dur)}
            onClick={() => edit(tripletAll(note), true, true)}
            className={cn("h-9 rounded-md border border-dashed px-2 text-sm", isTriplet(note.dur) && "border-sky-500 bg-sky-500/10 font-semibold")}
          >
            {t("note.triplet")}
          </button>
        </div>
        <label className="flex w-full items-center gap-2 text-xs text-muted-foreground" title={t("note.chordHint")}>
          <input type="checkbox" checked={chord} onChange={(e) => setChord(e.target.checked)} /> {t("note.chord")}
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={label}>{t("note.voice")}</span>
        <div className="flex flex-wrap gap-1">
          {VOICES.map((v) => (
            <button
              key={v}
              title={v === voice ? undefined : t("note.toVoice", { voice: voiceName(v) })}
              onClick={() => toVoice(v)}
              className={cn("h-8 rounded-md border px-2.5 text-xs", v === voice && "border-sky-500 bg-sky-500/10 font-semibold")}
            >
              {voiceName(v)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={label}>{t("note.note")}</span>
        <Button size="sm" variant="outline" onClick={play} disabled={rest}><Volume2 /> {t("note.play")}</Button>
        <Button size="sm" variant={tied ? "secondary" : "outline"} disabled={rest} onClick={() => edit(tieAll(note), false)}>
          <Link2 /> {tied ? t("note.tied") : t("note.tie")}
        </Button>
        <Button size="sm" variant="outline" onClick={() => insert("before")}><Plus /> {t("note.before")}</Button>
        <Button size="sm" variant="outline" onClick={() => insert("after")}><Plus /> {t("note.after")}</Button>
        <Button size="sm" variant="outline" onClick={copy} title={t("note.copyHint")}><Copy /> {t("note.copy")}</Button>
        <Button size="sm" variant="outline" onClick={paste} disabled={!paste} title={t("note.pasteHint")}><ClipboardPaste /> {t("note.paste")}</Button>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" className="text-destructive" onClick={remove}><Trash2 /> {t("note.delete")}</Button>
      </div>
      {side && (
        <Button size="sm" variant="outline" className="w-full" title={t("note.close")} onClick={onClose}><X /> {t("note.closeShort")}</Button>
      )}
      {!rest && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>{t("note.syllable")}</span>
          <Input
            key={note.syllable ?? ""}
            defaultValue={note.syllable ?? ""}
            placeholder="—"
            onBlur={(e) => setSyllable(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="h-8 w-28"
            aria-label={t("note.syllable")}
          />
          <span className="text-xs text-muted-foreground">{t("note.syllableHint")}</span>
        </div>
      )}
    </div>
  )
}

function Tool({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-sm" variant="outline" onClick={onClick} disabled={disabled} aria-label={label}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}
