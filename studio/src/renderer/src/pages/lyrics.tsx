import { Check, RotateCcw, Save } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Empty, PageHeader } from "@/components/page-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { PagesPanel } from "@/components/pages-panel"
import { Card } from "@/components/ui/card"
import { LyricsEditor } from "@/components/lyrics-editor"
import { useStudio } from "@/hooks/use-studio"
import { cleanLyrics, lyricsToPlainText, parseLyricText } from "@/lib/lyric-blocks"
import { rebaseMarks } from "@/lib/lyric-format"
import { studio, type HymnDetail, type LyricSection } from "@/lib/studio"
import { SyllableEditor } from "@/components/syllable-editor"
import { AiSpellcheckCard } from "@/components/ai-spellcheck-card"
import { applyToNotes, applyToSections, type ReviewItem } from "@/lib/ai-spellcheck"
import { lyricsToNotes } from "@/lib/lyric-notes"
import type { PageId } from "@/App"
import { useT } from "@/hooks/use-locale"

/** The saved lyrics as blocks: hymn.json's sections, or lyrics.txt split into blocks if those are empty. */
const savedSections = (d: HymnDetail): LyricSection[] => (d.hymn.lyrics?.length ? d.hymn.lyrics : parseLyricText(d.lyricsText ?? ""))

export function LyricsPage({ go }: { go?: (p: PageId) => void }) {
  const { detail, refresh } = useStudio()
  const t = useT()
  const [sections, setSections] = useState<LyricSection[]>([])
  const [repeatChorus, setRepeatChorus] = useState(false)
  const [reverted, setReverted] = useState<Set<number>>(new Set())
  // AI fixes the user accepted since the last save: also put on the notes' syllables when saving.
  const [aiFixes, setAiFixes] = useState<{ original: string; suggestion: string }[]>([])
  const [aiReset, setAiReset] = useState(0)
  const reset = () => {
    if (!detail) return
    setSections(savedSections(detail))
    setRepeatChorus(!!detail.hymn.repeatChorus)
    setAiFixes([])
  }
  // Discarding edits also clears the AI list (its accepted fixes were among the edits).
  const discard = () => (reset(), setAiReset((n) => n + 1))
  useEffect(() => {
    reset()
    setReverted(new Set())
  }, [detail?.slug, detail?.lyricsText, detail?.hymn])
  if (!detail) return <Empty>{t("common.convertFirst")}</Empty>
  const { corrections, warnings } = detail.review
  const dirty = JSON.stringify(sections) !== JSON.stringify(savedSections(detail)) || repeatChorus !== !!detail.hymn.repeatChorus
  const otherNotes = warnings.filter((w) => !w.startsWith("Lyrics corrected"))

  // Undo an OCR correction in the first line that still has the corrected word.
  const revert = (i: number) => {
    const c = corrections[i]
    let done = false
    const next = sections.map((s) => ({
      ...s,
      lines: s.lines.map((l) => {
        if (done || !l.includes(c.to)) return l
        done = true
        return l.replace(c.to, c.from)
      }),
    }))
    if (!done) return toast.error(t("lyrics.gone", { word: c.to }))
    setSections(rebaseMarks(sections, next))
    setReverted(new Set([...reverted, i]))
  }
  // Accepted AI fixes go into the text now (saved with "Save lyrics"); returns the ones whose word is gone.
  const acceptAi = (items: ReviewItem[]) => {
    let next = sections
    const missed: ReviewItem[] = []
    const applied: { original: string; suggestion: string }[] = []
    for (const i of items) {
      const r = applyToSections(next, i)
      if (r) (next = r, applied.push({ original: i.original, suggestion: i.suggestion }))
      else missed.push(i)
    }
    setSections(rebaseMarks(sections, next))
    setAiFixes([...aiFixes, ...applied])
    if (missed.length) toast.error(t("lyrics.gone", { word: missed.map((i) => i.original).join(", ") }))
    return missed
  }
  const save = async () => {
    const clean = cleanLyrics(sections)
    await studio.saveLyrics(detail.slug, lyricsToPlainText(clean), clean)
    await studio.markLyricsReviewed(detail.slug)
    if (repeatChorus !== !!detail.hymn.repeatChorus) await studio.saveDetails(detail.slug, { repeatChorus })
    // The same word edits go onto the notes' syllables, so a fix is made once (lib/lyric-notes.ts).
    let notesChanged = 0
    let skipped: string[] = []
    if (detail.review.kind !== "lyrics" && detail.transcription?.pages?.length) {
      const sync = lyricsToNotes(detail.transcription.pages, detail.transcription.extra_verses ?? [], savedSections(detail), clean)
      // (accepted AI fixes that split a run-together word aren't a word-for-word edit: the older pass takes those)
      const ai = aiFixes.length ? applyToNotes(sync.pages, aiFixes) : { pages: sync.pages, changed: 0 }
      skipped = sync.skipped
      if (sync.changed + ai.changed) {
        try {
          await studio.saveSyllables(detail.slug, ai.pages, sync.extra)
          notesChanged = sync.changed + ai.changed
        } catch (e) {
          toast.error(t("ai.notesFailed"), { description: String(e).slice(0, 300) })
        }
      }
    }
    setAiFixes([])
    toast.success(t("lyrics.saved"), notesChanged ? { description: t("ai.notesUpdated", { count: notesChanged }) } : undefined)
    if (skipped.length) toast.warning(t("lyrics.notesSkipped"), { description: [...new Set(skipped)].slice(0, 12).join(" · "), duration: 12000 })
    refresh()
  }

  const hasPages = detail.review.kind !== "lyrics" && detail.transcription.pages.length > 0

  return (
    <>
      <PageHeader
        title={t("lyrics.title")}
        sub={detail.review.kind === "lyrics" ? t("lyrics.subTyped") : t("lyrics.subScanned")}
        badge={corrections.length ? <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">{t("lyrics.corrected", { count: corrections.length })}</Badge> : undefined}
      >
        <Button variant="outline" disabled={!dirty} onClick={discard}>{t("lyrics.discard")}</Button>
        <Button disabled={!dirty} onClick={save}><Save />{t("lyrics.save")}</Button>
      </PageHeader>
      {/* With page images: the slides on the left to check the words against, everything else on the right. */}
      <div className={cn("grid gap-5", hasPages ? "grid-cols-2 items-start" : "grid-cols-[1fr_340px]")}>
        {hasPages && (
          <div className="sticky top-16">
            <PagesPanel />
          </div>
        )}
        <div className={cn(hasPages ? "flex min-w-0 flex-col gap-4" : "contents")}>
        <Card className="gap-3 p-5">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold">{t("lyrics.text")}</span>
            <span className="text-xs text-muted-foreground">{t("lyricsEditor.order")}</span>
          </div>
          <LyricsEditor sections={sections} onChange={setSections} repeatChorus={repeatChorus} onRepeatChorusChange={setRepeatChorus} />
        </Card>
        <div className="flex flex-col gap-4">
          <AiSpellcheckCard
            sections={sections}
            language={detail.hymn.language === "en" ? "en" : "es"}
            resetKey={`${detail.slug}:${aiReset}`}
            onAccept={acceptAi}
            openSettings={go && (() => go("settings"))}
          />
          <Card className="gap-3 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold">{t("lyrics.corrections")} <Badge variant="secondary">{corrections.length}</Badge></div>
            {corrections.length === 0 && <div className="text-sm text-muted-foreground">{t("lyrics.noCorrections")}</div>}
            {corrections.length > 0 && (detail.review.lyricsReviewed ? (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><Check className="size-3.5" />{t("lyrics.checked")}</div>
            ) : (
              <Button variant="outline" size="sm" className="self-start" title={t("lyrics.looksRightHint")} onClick={async () => { await studio.markLyricsReviewed(detail.slug); refresh() }}>
                <Check />{t("lyrics.looksRight")}
              </Button>
            ))}
            {corrections.map((c, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <div className="flex-1">
                  <span className="text-red-700 line-through dark:text-red-400">{c.from}</span>
                  <span className="mx-1.5 text-muted-foreground">→</span>
                  <span className={reverted.has(i) ? "text-muted-foreground line-through" : "font-medium text-green-700 dark:text-green-400"}>{c.to}</span>
                </div>
                <Button variant="ghost" size="sm" disabled={reverted.has(i)} onClick={() => revert(i)}><RotateCcw />{t("lyrics.revert")}</Button>
              </div>
            ))}
          </Card>
          {otherNotes.length > 0 && (
            <Card className="gap-2 p-5 text-sm">
              <div className="font-semibold">{t("lyrics.notes")}</div>
              {otherNotes.map((w, i) => <p key={i} className="text-muted-foreground">{w}</p>)}
            </Card>
          )}
        </div>
        </div>
      </div>
      {detail.review.kind !== "lyrics" && (
        <div className="mt-5">
          <SyllableEditor detail={detail} onSaved={refresh} />
        </div>
      )}
    </>
  )
}
