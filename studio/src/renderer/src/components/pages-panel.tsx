import { useEffect, useMemo, useState } from "react"
import { ScanView } from "@/components/scan-view"
import { Card } from "@/components/ui/card"
import { useStudio } from "@/hooks/use-studio"
import { useLocale } from "@/hooks/use-locale"
import { verseSlides } from "@/lib/sheets"
import { asset } from "@/lib/studio"
import { cn } from "@/lib/utils"

type Slide = { name: string; label: string; group: string }

/**
 * Every page kept from the import, full size, beside the lyrics (Lyrics page) to check the words
 * against the slides: the pages the score was read from (verse 1, then the chorus) and each later
 * verse's own slides. To look at and zoom; notes are edited on Score.
 */
export function PagesPanel() {
  const { detail } = useStudio()
  const { t } = useLocale()
  const slug = detail?.slug
  const scorePages = detail?.review.kind === "lyrics" ? 0 : (detail?.transcription.pages.length ?? 0)
  const nChorus = Math.min(Math.max(0, scorePages - 1), Math.max(0, Number(detail?.hymn.source?.chorusPages) || 0))
  const [extra, setExtra] = useState<{ verse: number; k: number; name: string }[]>([])
  const [at, setAt] = useState(0)
  useEffect(() => {
    let live = true
    setExtra([])
    setAt(0)
    if (slug) verseSlides(slug).then((all) => live && setExtra(all.map(({ verse, k, name }) => ({ verse, k, name }))))
    return () => {
      live = false
    }
  }, [slug])

  const slides = useMemo<Slide[]>(
    () => [
      ...Array.from({ length: scorePages }, (_, i) => ({
        name: `page${i + 1}`,
        label: t("review.page", { n: i + 1 }),
        group: i >= scorePages - nChorus ? t("pages.chorus") : t("pages.verse", { v: 1 }),
      })),
      ...extra.map((s) => ({ name: s.name, label: t("review.page", { n: s.k }), group: t("pages.verse", { v: s.verse }) })),
    ],
    [scorePages, nChorus, extra, t],
  )
  const cur = slides[Math.min(at, slides.length - 1)]

  // ←/→ move between pages (not while typing in the lyrics).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0
      if (!d) return
      e.preventDefault()
      setAt((i) => Math.max(0, Math.min(slides.length - 1, i + d)))
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [slides.length])

  if (!detail || !slug || !cur) return null
  const size = detail.transcription.pages[0]?.size ?? [2400, 1800]

  return (
    <Card className="gap-3 p-4">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold">{t("pages.title")}</span>
        <span className="text-xs text-muted-foreground">
          {cur.group} · {cur.label} ({at + 1}/{slides.length})
        </span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {slides.map((s, i) => (
          <div key={s.name} className="shrink-0">
            <div className="mb-1 h-4 whitespace-nowrap text-[11px] font-medium text-muted-foreground">{i === 0 || slides[i - 1].group !== s.group ? s.group : ""}</div>
            <button
              onClick={() => setAt(i)}
              aria-current={i === at ? "page" : undefined}
              title={`${s.group} · ${s.label}`}
              className={cn("block w-20 overflow-hidden rounded border bg-white", i === at ? "ring-2 ring-sky-500" : "opacity-70 hover:opacity-100")}
            >
              <img src={asset(slug, `pages/${s.name}.png`)} alt={`${s.group} · ${s.label}`} loading="lazy" draggable={false} className="block w-full" />
            </button>
          </div>
        ))}
      </div>
      <ScanView src={asset(slug, `pages/${cur.name}.png`)} alt={`${cur.group} · ${cur.label}`} size={size} heads={[]} showOk={false} follow={false} focusKey={cur.name} />
      <div className="text-xs text-muted-foreground">{t("pages.hint")}</div>
    </Card>
  )
}
