import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, Circle, Download, Loader2, Mic as MicIcon, Play, RotateCcw, Square, Wand2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useLocale } from "@/hooks/use-locale"
import { frequency, pretty, type Bar, type Voice } from "@/lib/notes"
import { pieceStarts } from "@/lib/playback"
import { analyse, type Envelope } from "@/lib/sing/onsets"
import { openMic, playTake, type Click, type Cue, type Mic, type Recording } from "@/lib/sing/recorder"
import { syllables, type Lang } from "@/lib/sing/syllables"
import { applyProposal, barStarts, place, sungNotes, verseBars, wordNote, type SungNote, type Take } from "@/lib/sing/timeline"
import { studio, type Box, type LyricSection, type Page } from "@/lib/studio"
import { cn } from "@/lib/utils"

/** A proposed syllable shown on the page image, under its notehead. */
export type SingWord = { pi: number; box: Box; label: string; changed: boolean }

/** The lines that carry words of their own (see services/hymn-studio practice.py: alto always sings the soprano's). */
const LINES: Voice[] = ["soprano", "tenor", "bass"]

type Proposal = {
  /** What it was made for: it is dropped when any of these change */
  pages: Page[]
  extra: Page[][]
  key: string
  stretch: SungNote[]
  verse: number
  voice: Voice
  text: (string | null)[]
  joins: boolean[]
  held: boolean[]
  unsure: boolean[]
  /** What is on the notes now */
  before: { text: string | null; joins: boolean }[]
  left: string[]
  empty: number
  /** Seconds the take ran behind the notes, as measured; null when placed without a take */
  lag: number | null
  /** The words were written down from the take by Whisper (a draft to check) */
  heard: boolean
}

type Props = {
  pages: Page[]
  /** The pages of verses 2+ */
  extra: Page[][]
  bars: Bar[]
  barLen: number
  ts: string
  bpm: number
  sections: LyricSection[]
  language: Lang
  /** The hymn's title: a hint for Whisper when it writes the words down */
  title?: string
  selBar: number
  /** Stop the screen's own playback before recording */
  stopPlay: () => void
  /** While recording: the measure being sung and the page it is on now (a measure cut by a page break turns the page partway through) */
  onFollow: (bar: number, page: number) => void
  /** The proposed words to draw on the page (null: none) */
  onPreview: (words: SingWord[] | null) => void
  /** Apply: one undoable change to the notes (and to the later verses' pages) */
  onApply: (mutate: (pages: Page[], extra: Page[][]) => void) => void
  onUndo: () => void
}

const TRIM_KEY = "sing-trim-ms"
/** About 16 kHz mono, which is all Whisper uses (and a third of the data to hand over). */
function forWhisper(take: Take): { pcm: Float32Array; rate: number } {
  const step = Math.max(1, Math.round(take.rate / 16000))
  const pcm = new Float32Array(Math.floor(take.pcm.length / step))
  for (let i = 0; i < pcm.length; i++) {
    let s = 0
    for (let k = 0; k < step; k++) s += take.pcm[i * step + k]
    pcm[i] = s / step
  }
  return { pcm, rate: take.rate / step }
}
const sameWord = (a: { text: string | null; joins: boolean }, text: string | null, joins: boolean) => (a.text || null) === (text || null) && (!text || a.joins === joins)

/**
 * "Sing the words": record yourself singing a verse along with the notes; Studio works out which
 * syllable falls on which note and shows the result for review before anything changes.
 * The words come from the hymn's lyrics (or what is typed here); the take is used for where they go.
 */
export function SingAlong({ pages, extra, bars, barLen, ts, bpm, sections, language, title, selBar, stopPlay, onFollow, onPreview, onApply, onUndo }: Props) {
  const { t, voiceName, noteName } = useLocale()
  const [open, setOpen] = useState(false)
  const [verse, setVerse] = useState(0)
  const [line, setLine] = useState<Voice>("soprano")
  const [whole, setWhole] = useState(true)
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(bars.length)
  const [lang, setLang] = useState<Lang>(language)
  const [guide, setGuide] = useState<"line" | "all" | "none">("line")
  const [click, setClick] = useState(true)
  /** The words as edited here; null = straight from the lyrics */
  const [typed, setTyped] = useState<string | null>(null)
  const [phase, setPhase] = useState<"idle" | "countin" | "recording" | "analysing" | "hearing">("idle")
  // Whisper on this computer, for a hymn with no words yet: whether its model is downloaded, and the download's progress.
  const [whisper, setWhisper] = useState<{ ready: boolean; bytes: number; converter: boolean } | null>(null)
  const [fetching, setFetching] = useState<number | null>(null)
  const [count, setCount] = useState(0)
  const [atBar, setAtBar] = useState(0)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [trim, setTrim] = useState(() => Number(localStorage.getItem(TRIM_KEY)) || 0)
  const [cur, setCur] = useState(0)
  const [micOn, setMicOn] = useState(false)
  const [denied, setDenied] = useState(false)
  const [listening, setListening] = useState(false)
  const mic = useRef<Mic | null>(null)
  const rec = useRef<Recording | null>(null)
  const take = useRef<{ take: Take; env: Envelope } | null>(null)
  const stopListen = useRef<(() => void) | null>(null)
  const meter = useRef<HTMLDivElement>(null)

  // A later verse has its own pages (soprano only), covering the verse but not the chorus.
  const versePages = verse ? extra[verse - 1] ?? null : null
  const voice: Voice = verse ? "soprano" : line
  const lastBar = versePages ? Math.min(bars.length, verseBars(versePages, barLen)) : bars.length
  const a = whole ? 0 : Math.min(Math.max(1, from), lastBar) - 1
  const b = whole ? lastBar - 1 : Math.min(Math.max(a + 1, to), lastBar) - 1
  const stretch = useMemo(() => sungNotes(pages, bars, voice, a, b, barLen), [pages, bars, voice, a, b, barLen])

  const fromLyrics = useMemo(() => {
    if (voice !== "soprano") return ""
    const verses = sections.filter((s) => s.type === "verse")
    const picked = verse ? [verses[verse]] : [verses[0], sections.find((s) => s.type === "chorus")]
    return picked.flatMap((s) => (s ? [s.lines.join("\n")] : [])).join("\n\n")
  }, [sections, verse, voice])
  useEffect(() => setTyped(null), [verse, voice])
  const text = typed ?? fromLyrics
  const syls = useMemo(() => syllables(text, lang), [text, lang])

  const keyFor = (words: string) => `${verse}|${voice}|${a}|${b}|${lang}|${words}`
  const key = keyFor(text)
  const noWords = syls.length === 0
  // (a window opened before this feature has no Whisper bridge: then the words are typed)
  useEffect(() => {
    if (!open || !studio.whisperStatus) return
    let live = true
    studio.whisperStatus().then((s) => {
      if (!live) return
      setWhisper(s)
      if (s.downloading) setFetching((f) => f ?? 0)
    }, () => {})
    const off = studio.onWhisperProgress((p: number) => live && setFetching((f) => (f === null ? f : p)))
    return () => {
      live = false
      off()
    }
  }, [open])
  const fetchWhisper = async () => {
    setFetching(0)
    try {
      await studio.whisperDownload()
      setWhisper(await studio.whisperStatus())
    } catch (e) {
      toast.error(t("sing.whisperFailed", { error: String((e as Error)?.message ?? e).slice(0, 300) }))
    } finally {
      setFetching(null)
    }
  }
  const shown = proposal && proposal.pages === pages && proposal.extra === extra && proposal.key === key ? proposal : null
  const busy = phase !== "idle"

  // ---- the proposed words, drawn on the page too
  useEffect(() => {
    if (!shown) return void onPreview(null)
    const words: SingWord[] = []
    shown.stretch.forEach((n, k) => {
      const box = pages[n.pi]?.measures[n.mi]?.[shown.voice][n.i]?.box
      const label = shown.text[k] ? shown.text[k] + (shown.joins[k] ? "-" : "") : shown.held[k] ? "–" : ""
      const changed = !sameWord(shown.before[k], shown.text[k], shown.joins[k])
      if (box && (label || changed)) words.push({ pi: n.pi, box, label: label || "∅", changed })
    })
    onPreview(words)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown])
  useEffect(() => () => onPreview(null), []) // eslint-disable-line react-hooks/exhaustive-deps

  /** `heardWords`: the words Whisper wrote down from this take (they go into the words box as well). */
  const propose = (tk: { take: Take; env: Envelope } | null, trimMs: number, heardWords?: string) => {
    const got = place(stretch.notes, heardWords === undefined ? syls : syllables(heardWords, lang), bpm, tk?.take, trimMs / 1000, tk?.env)
    const before = stretch.notes.map((n) => {
      const w = wordNote(pages, bars, versePages, voice, n, barLen)
      return { text: w?.syllable || null, joins: w?.syllabic === "begin" || w?.syllabic === "middle" }
    })
    setProposal({
      pages, extra, key: heardWords === undefined ? key : keyFor(heardWords), stretch: stretch.notes, verse, voice, heard: heardWords !== undefined,
      text: got.notes.map((n) => n.text),
      joins: got.notes.map((n) => n.joins),
      held: got.notes.map((n) => n.held),
      unsure: got.notes.map((n) => n.unsure),
      before, left: got.left, empty: got.empty, lag: tk ? got.lag : null,
    })
    setCur(0)
  }

  // ---- microphone
  const closeMic = () => {
    rec.current?.stop()
    rec.current = null
    mic.current?.close()
    mic.current = null
    setMicOn(false)
  }
  useEffect(() => () => (closeMic(), stopListen.current?.()), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) closeMic()
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const ensureMic = async () => {
    if (mic.current) return true
    try {
      // (if the app's main process is older than this window and has no such call yet, the window asks by itself below)
      const access = await Promise.resolve(studio.micAccess?.()).catch(() => "granted" as const)
      if (access === "denied") return setDenied(true), false
      mic.current = await openMic()
      setDenied(false)
      setMicOn(true)
      return true
    } catch (e) {
      const name = (e as { name?: string })?.name
      if (name === "NotAllowedError" || name === "SecurityError") setDenied(true)
      else toast.error(t("sing.micFailed", { error: String((e as Error)?.message ?? e).slice(0, 200) }))
      return false
    }
  }
  // The level meter moves without re-rendering the panel.
  useEffect(() => {
    if (!micOn) return
    let id = 0
    let held = 0
    const tick = () => {
      const now = mic.current?.level() ?? 0
      held = Math.max(now, held * 0.92)
      if (meter.current) {
        meter.current.style.width = `${Math.min(100, Math.sqrt(held) * 100)}%`
        meter.current.style.backgroundColor = held > 0.95 ? "#dc2626" : held > 0.03 ? "#16a34a" : "#94a3b8"
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [micOn])

  // ---- record: count-in, then the notes, while the page follows
  const record = async () => {
    if (busy || !stretch.notes.length || (noWords && !whisper?.ready)) return
    stopPlay()
    stopListen.current?.()
    setProposal(null)
    if (!(await ensureMic()) || !mic.current) return
    const spb = 60 / bpm
    const [num, den] = ts.split("/").map(Number)
    // One click a beat: the dotted quarter in 6/8, 9/8 and 12/8, the half note in 2/2 and 3/2.
    const unit = den === 8 && num % 3 === 0 && num > 3 ? 1.5 : den === 2 ? 2 : 1
    const starts = barStarts(pages, bars, a, b, barLen)
    const firstLen = (starts[1] ?? stretch.len) - starts[0]
    // A pickup is counted in as the end of a full measure.
    const missing = firstLen < barLen - 1e-3 ? barLen - firstLen : 0
    const lead = barLen + missing
    const clicks: Click[] = []
    for (let k = 0; k * unit < lead + (click ? stretch.len : 0) - 1e-3; k++) clicks.push({ at: (k * unit - lead) * spb, accent: Math.abs((k * unit) % barLen) < 1e-3 })
    const lines = guide === "none" ? [] : guide === "all" ? (["soprano", "alto", "tenor", "bass"] as const).map((v) => (v === voice ? stretch : sungNotes(pages, bars, v, a, b, barLen))) : [stretch]
    const cues: Cue[] = lines.flatMap((l) => l.notes.flatMap((n) => {
      const hz = frequency(n.pitch)
      return hz ? [{ at: n.beat * spb, dur: n.dur * spb, hz }] : []
    }))
    const r = mic.current.record({ lead: lead * spb, clicks, cues, length: stretch.len * spb, parts: lines.length > 1 ? 2.5 : 1 })
    rec.current = r
    setPhase("countin")
    setCount(Math.round(lead / unit))
    let id = 0
    let last = -1
    let lastPage = -1
    const tick = () => {
      const now = r.now()
      if (now < 0) setCount(Math.max(1, Math.ceil(-now / (unit * spb))))
      else {
        setPhase((p) => (p === "countin" ? "recording" : p))
        let i = 0
        while (i + 1 < starts.length && starts[i + 1] * spb <= now + 0.05) i++
        // The page of the measure's piece being sung (its second piece is on the next page after a page break).
        const into = now / spb + 0.05 / spb - starts[i]
        const bar = bars[a + i]
        const page = bar ? pieceStarts(pages, bar).filter((x) => x.at <= into).pop()?.pi ?? bar.page : -1
        if (i !== last || page !== lastPage) {
          if (i !== last) setAtBar(a + i)
          last = i
          lastPage = page
          onFollow(a + i, page)
        }
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    const got = await r.done
    cancelAnimationFrame(id)
    if (rec.current !== r) return
    rec.current = null
    let peak = 0
    for (let i = 0; i < got.pcm.length; i += 16) peak = Math.max(peak, Math.abs(got.pcm[i]))
    if (got.pcm.length < got.rate * 0.5 || peak < 0.01) {
      setPhase("idle")
      return void toast.error(t("sing.silent"))
    }
    setPhase("analysing")
    // (let "Listening to the take…" paint before the analysis runs)
    await new Promise((ok) => setTimeout(ok, 30))
    take.current = { take: got, env: analyse(got.pcm, got.rate) }
    if (!noWords) propose(take.current, trim)
    else {
      // No words yet: Whisper writes down what was sung (on this computer), as a draft to check.
      setPhase("hearing")
      try {
        const small = forWhisper(got)
        const heard = (await studio.whisperTranscribe(small.pcm, small.rate, lang, title)).text.trim()
        if (!heard) toast.error(t("sing.heardNothing"))
        else {
          setTyped(heard)
          propose(take.current, trim, heard)
        }
      } catch (e) {
        toast.error(t("sing.whisperFailed", { error: String((e as Error)?.message ?? e).slice(0, 300) }))
      }
    }
    setPhase("idle")
  }
  const stop = () => rec.current?.stop()
  // While recording, Space and Escape stop the take (and never start the screen's own playback).
  useEffect(() => {
    if (phase !== "countin" && phase !== "recording") return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== " " && e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      stop()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [phase])

  // ---- editing the proposal
  const edit = (k: number, value: string) =>
    setProposal((p) => {
      if (!p) return p
      const joins = /[-‐‑]\s*$/.test(value)
      const word = value.replace(/[-‐‑]+\s*$/, "").trim() || null
      const next = { ...p, text: [...p.text], joins: [...p.joins], held: [...p.held], unsure: [...p.unsure] }
      next.text[k] = word
      next.joins[k] = !!word && joins
      next.held[k] = false
      next.unsure[k] = false
      return next
    })
  /** Every word from the selected note on, one note later (+1) or earlier (-1). */
  const shift = (dir: 1 | -1) =>
    setProposal((p) => {
      if (!p) return p
      const start = dir === 1 ? cur : cur - 1
      if (start < 0) return p
      const next = { ...p, text: [...p.text], joins: [...p.joins], held: [...p.held], unsure: [...p.unsure] }
      for (let i = start; i < p.text.length; i++) {
        const src = i - dir
        const ok = src >= cur && src < p.text.length
        next.text[i] = ok ? p.text[src] : null
        next.joins[i] = ok ? p.joins[src] : false
        next.held[i] = ok ? p.held[src] : false
        next.unsure[i] = ok ? p.unsure[src] : false
      }
      return next
    })
  const retime = (ms: number) => {
    setTrim(ms)
    try {
      localStorage.setItem(TRIM_KEY, String(ms))
    } catch {}
    if (take.current) propose(take.current, ms)
    // (the words Whisper heard are in the words box by now, so they are placed like any others)
  }
  const listen = () => {
    if (listening) return stopListen.current?.()
    if (!take.current) return
    stopPlay()
    setListening(true)
    stopListen.current = playTake(take.current.take, () => (setListening(false), (stopListen.current = null)))
  }
  const apply = () => {
    if (!shown) return
    const p = shown
    const n = p.text.filter((x, k) => !sameWord(p.before[k], x, p.joins[k])).length
    stopListen.current?.()
    onApply((ps, ex) => applyProposal(ps, bars, p.verse ? ex[p.verse - 1] ?? null : null, p.voice, p.stretch, { text: p.text, joins: p.joins }, barLen))
    setProposal(null)
    toast.success(t("sing.applied", { n }), { description: t("sing.appliedHelp"), action: { label: t("review.undo"), onClick: onUndo } })
  }

  const changed = shown ? shown.text.filter((x, k) => !sameWord(shown.before[k], x, shown.joins[k])).length : 0
  const unsure = shown ? shown.unsure.filter(Boolean).length : 0
  const chip = "h-8 rounded-md border px-2.5 text-xs disabled:opacity-60"
  const on = "border-sky-500 bg-sky-500/10 font-semibold"

  if (!open)
    return (
      <Card className="flex-row items-center gap-3 p-4">
        <MicIcon className="size-4 text-muted-foreground" />
        <div className="flex-1">
          <div className="text-sm font-semibold">{t("sing.title")}</div>
          <div className="text-xs text-muted-foreground">{t("sing.sub")}</div>
        </div>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}><ChevronDown /> {t("sing.open")}</Button>
      </Card>
    )

  return (
    <Card className="gap-4 p-4">
      <div className="flex items-center gap-3">
        <MicIcon className="size-4 text-muted-foreground" />
        <div className="flex-1">
          <div className="text-sm font-semibold">{t("sing.title")}</div>
          <div className="text-xs text-muted-foreground">{t("sing.sub")}</div>
        </div>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}><ChevronUp /> {t("sing.close")}</Button>
      </div>

      <fieldset disabled={busy} className="flex flex-col gap-3 disabled:opacity-70">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-1.5" role="group" aria-label={t("sing.verse")}>
            <span className="mr-1 text-xs text-muted-foreground">{t("sing.verse")}</span>
            {[0, ...extra.map((_, k) => k + 1)].map((v) => (
              <button key={v} aria-pressed={v === verse} onClick={() => setVerse(v)} className={cn(chip, v === verse && on)}>
                {v ? t("syl.verseN", { n: v + 1 }) : t("syl.verseFirst")}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label={t("sing.line")}>
            <span className="mr-1 text-xs text-muted-foreground">{t("sing.line")}</span>
            {LINES.map((v) => (
              <button key={v} aria-pressed={v === voice} disabled={!!verse && v !== "soprano"} onClick={() => setLine(v)} className={cn(chip, v === voice && on)}>
                {voiceName(v)}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("sing.range")}>
          <span className="mr-1 text-xs text-muted-foreground">{t("sing.range")}</span>
          <button aria-pressed={whole} onClick={() => setWhole(true)} className={cn(chip, whole && on)}>{t("sing.whole")}</button>
          <button aria-pressed={!whole} onClick={() => (setWhole(false), setFrom(a + 1), setTo(b + 1))} className={cn(chip, !whole && on)}>{t("sing.some")}</button>
          {!whole && (
            <>
              <Input type="number" aria-label={t("sing.some")} min={1} max={lastBar} value={from} onChange={(e) => setFrom(Number(e.target.value) || 1)} className="h-8 w-16" />
              <span className="text-xs text-muted-foreground">{t("sing.to")}</span>
              <Input type="number" aria-label={t("sing.to")} min={1} max={lastBar} value={to} onChange={(e) => setTo(Number(e.target.value) || 1)} className="h-8 w-16" />
              <Button size="sm" variant="ghost" onClick={() => (setFrom(Math.min(selBar + 1, lastBar)), setTo((x) => Math.max(x, Math.min(selBar + 1, lastBar))))}>{t("sing.fromSelected")}</Button>
            </>
          )}
          {versePages && lastBar < bars.length && <span className="text-xs text-muted-foreground">{t("sing.verseCovers", { n: lastBar })}</span>}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-3">
            <label htmlFor="sing-words" className="text-xs font-medium">{t("sing.words")}</label>
            <div className="flex-1" />
            {typed !== null && typed !== fromLyrics && fromLyrics && (
              <Button size="xs" variant="ghost" onClick={() => setTyped(null)}><RotateCcw /> {t("sing.wordsReset")}</Button>
            )}
            <span className="text-xs text-muted-foreground">{t("sing.language")}</span>
            <Select value={lang} onValueChange={(v) => setLang(v as Lang)}>
              <SelectTrigger size="sm" className="w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="es">{t("sing.spanish")}</SelectItem>
                <SelectItem value="en">{t("sing.english")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Textarea id="sing-words" value={text} onChange={(e) => setTyped(e.target.value)} rows={4} className="max-h-40" placeholder={t("sing.wordsEmpty")} />
          <div className="text-xs text-muted-foreground">
            {!text.trim() ? t("sing.wordsEmpty") : t("sing.wordsHelp")}
          </div>
          {noWords && whisper && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2 text-xs">
              {whisper.ready ? (
                <span>{t("sing.whisperReady")}</span>
              ) : fetching !== null ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>{t("sing.whisperFetching", { percent: Math.round(fetching * 100) })}</span>
                  <div className="h-1.5 min-w-32 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-sky-500" style={{ width: `${fetching * 100}%` }} /></div>
                </>
              ) : (
                <>
                  <span className="flex-1">{t("sing.whisperOffer", { mb: Math.round(whisper.bytes / 1e6) })}</span>
                  <Button size="sm" variant="outline" disabled={!whisper.converter} onClick={fetchWhisper}><Download /> {t("sing.whisperGet")}</Button>
                </>
              )}
            </div>
          )}
          {stretch.notes.length === 0 ? (
            <div className="text-xs font-medium text-amber-700 dark:text-amber-400">{t("sing.noNotes")}</div>
          ) : (
            syls.length > 0 && (
              <div className="text-xs">
                <span className="font-medium">{t("sing.count", { syllables: syls.length, notes: stretch.notes.length })}</span>
                {syls.length !== stretch.notes.length && (
                  <span className="text-muted-foreground"> · {t(syls.length < stretch.notes.length ? "sing.countFewer" : "sing.countMore")}</span>
                )}
              </div>
            )
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("sing.guide")}>
          <span className="mr-1 text-xs text-muted-foreground">{t("sing.guide")}</span>
          {(["line", "all", "none"] as const).map((g) => (
            <button key={g} aria-pressed={guide === g} onClick={() => setGuide(g)} className={cn(chip, guide === g && on)}>
              {t(g === "line" ? "sing.guideLine" : g === "all" ? "sing.guideAll" : "sing.guideNone")}
            </button>
          ))}
          <label className="ml-3 flex items-center gap-2 text-xs">
            <Switch size="sm" checked={click} onCheckedChange={setClick} /> {t("sing.click")}
          </label>
        </div>
      </fieldset>

      <div className="flex flex-wrap items-center gap-2">
        {phase === "countin" || phase === "recording" ? (
          <Button onClick={stop}><Square /> {t("sing.stop")}</Button>
        ) : (
          <Button disabled={busy || !stretch.notes.length || (noWords && !whisper?.ready)} onClick={record}>
            <Circle className="fill-red-500 text-red-500" /> {t(shown || take.current ? "sing.recordAgain" : "sing.record")}
          </Button>
        )}
        {!micOn && !busy && <Button variant="outline" onClick={ensureMic}><MicIcon /> {t("sing.testMic")}</Button>}
        {take.current && !shown && !busy && !noWords && (
          <Button variant="outline" title={t("sing.reuseHint")} onClick={() => propose(take.current, trim)}><RotateCcw /> {t("sing.reuse")}</Button>
        )}
        <Button variant="ghost" disabled={busy || !stretch.notes.length || noWords} title={t("sing.placeHint")} onClick={() => propose(null, 0)}>
          <Wand2 /> {t("sing.place")}
        </Button>
        {micOn && (
          <div className="flex min-w-40 flex-1 items-center gap-2" title={t("sing.level")}>
            <MicIcon className="size-3.5 text-muted-foreground" />
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="meter" aria-label={t("sing.level")}>
              <div ref={meter} className="h-full w-0 rounded-full" />
            </div>
          </div>
        )}
        <div aria-live="polite" className="text-sm font-medium">
          {phase === "countin" && <span className="text-amber-700 dark:text-amber-400">{t("sing.countIn")} · {count}</span>}
          {phase === "recording" && <span className="text-red-600">{t("sing.recording", { n: atBar + 1 })}</span>}
          {phase === "hearing" && <span className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("sing.hearing")}</span>}
          {phase === "analysing" && <span className="flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("sing.analysing")}</span>}
        </div>
      </div>
      {denied ? (
        <div className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
          {t("sing.micDenied")}
          <Button size="sm" variant="outline" onClick={() => studio.micOpenSettings()}>{t("sing.micSettings")}</Button>
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">{t("sing.headphones")} {t("sing.private")}</div>
      )}

      {shown && (
        <div className="flex flex-col gap-3 rounded-lg border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <div className="text-sm font-semibold">{t("sing.preview")}</div>
            <span className="text-xs font-medium">{changed ? t("sing.changed", { n: changed }) : t("sing.unchanged")}</span>
            {unsure > 0 && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{t("sing.unsure", { n: unsure })}</span>}
            {shown.empty > 0 && <span className="text-xs text-muted-foreground">{t("sing.empty", { n: shown.empty })}</span>}
          </div>
          {shown.left.length > 0 && (
            <div className="text-xs font-medium text-amber-700 dark:text-amber-400">{t("sing.left", { words: shown.left.slice(0, 12).join(" ") + (shown.left.length > 12 ? " …" : "") })}</div>
          )}
          {shown.heard && <div className="text-xs font-medium text-amber-700 dark:text-amber-400">{t("sing.heardCheck")}</div>}
          <div className="text-xs text-muted-foreground">{t("sing.previewHelp")} {t("sing.onPage")}</div>

          {/* One box a sung note, grouped by measure: what would go under it. */}
          <div className="flex max-h-56 flex-wrap items-end gap-x-0.5 gap-y-2 overflow-y-auto rounded-md border bg-background p-2">
            {shown.stretch.map((n, k) => {
              const value = shown.text[k] ? shown.text[k] + (shown.joins[k] ? "-" : "") : ""
              const isNew = !sameWord(shown.before[k], shown.text[k], shown.joins[k])
              const was = shown.before[k].text
              const title = `${t("sing.noteOf", { bar: n.bar + 1, pitch: noteName(n.pitch) })} · ${was ? t("sing.was", { text: was }) : t("sing.wasEmpty")}`
              return (
                <div key={k} className={cn("flex flex-col items-start", k > 0 && shown.stretch[k - 1].bar !== n.bar && "ml-1.5 border-l-2 border-border pl-2")}>
                  <span className="px-1 text-[10px] leading-4 text-muted-foreground">
                    {(k === 0 || shown.stretch[k - 1].bar !== n.bar) && <b className="mr-1 font-semibold">{n.bar + 1}</b>}
                    {pretty(n.pitch)}
                  </span>
                  <input
                    value={value}
                    placeholder={shown.held[k] ? "–" : "·"}
                    title={title}
                    aria-label={title}
                    onFocus={() => setCur(k)}
                    onChange={(e) => edit(k, e.target.value)}
                    style={{ width: `${Math.max(3, value.length + 2)}ch` }}
                    className={cn(
                      "h-8 rounded border bg-background px-1.5 text-sm outline-none focus:ring-2 focus:ring-sky-500/40",
                      shown.unsure[k] ? "border-amber-500 bg-amber-500/10" : isNew ? "border-sky-500 bg-sky-500/10" : "border-transparent",
                      k === cur && "ring-1 ring-sky-500/60",
                    )}
                  />
                </div>
              )
            })}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-sky-500 bg-sky-500/15" /> {t("sing.legendNew")}</span>
            <span className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-amber-500 bg-amber-500/15" /> {t("sing.legendUnsure")}</span>
            <span>– {t("sing.legendHeld")}</span>
            <div className="flex-1" />
            <span>{t("sing.fromHere")}</span>
            <Button size="sm" variant="outline" disabled={cur === 0} onClick={() => shift(-1)}><ArrowLeft /> {t("sing.earlier")}</Button>
            <Button size="sm" variant="outline" onClick={() => shift(1)}>{t("sing.later")} <ArrowRight /></Button>
          </div>

          {shown.lag !== null && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label htmlFor="sing-trim" className="font-medium">{t("sing.timing")}</label>
              <input id="sing-trim" type="range" min={-300} max={300} step={10} value={trim} onChange={(e) => retime(Number(e.target.value))} className="w-48 accent-sky-600" />
              <span className="w-14 tabular-nums">{trim > 0 ? "+" : ""}{trim} ms</span>
              <span className="text-muted-foreground">{t("sing.timingHelp", { ms: Math.round(shown.lag * 1000) })}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={apply}><Check /> {t("sing.apply")}</Button>
            {take.current && shown.lag !== null && (
              <Button variant="outline" onClick={listen}>{listening ? <Square /> : <Play />} {t(listening ? "sing.stop" : "sing.listen")}</Button>
            )}
            <Button variant="ghost" onClick={() => (stopListen.current?.(), setProposal(null))}>{t("common.discard")}</Button>
          </div>
        </div>
      )}
    </Card>
  )
}
