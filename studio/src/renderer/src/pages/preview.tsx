import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, FileText, Heart } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { PageId } from "@/App"
import { HymnArt } from "@/components/hymn-art"
import { Empty, PageHeader } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useStudio } from "@/hooks/use-studio"
import { useLocale } from "@/hooks/use-locale"
import { indentedRuns, rowsOf } from "@/lib/lyric-format"
import { withChorusAfterVerses } from "@/lib/lyric-repeat"
import type { LyricSection } from "@/lib/studio"

/** The Exalto app's colours (exalto/src/constants/theme.ts), so the preview matches the phone. */
const APP = { bg: "#1A120A", text: "#F0E0D1", muted: "#958A7F", cyan: "#04C1FF", amber: "#F5C080", pill: "rgba(240,224,209,0.35)" }
/** Slides show the text 1.5× the reading size, at least 22 pt (exalto/src/components/player/LyricsCarousel.tsx). */
const slideSize = (size: number) => Math.max(22, Math.round(size * 1.5))
const APP_FONT = '"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, sans-serif'

/** The app's section headings (exalto/src/i18n/strings.ts: lyrics.verse / chorus / bridge). */
const HEADINGS = {
  es: { verse: "Estrofa", chorus: "Coro", bridge: "Puente", none: "La letra de este himno no está disponible.", close: "Cerrar", men: "Hombres", women: "Mujeres" },
  en: { verse: "Verse", chorus: "Chorus", bridge: "Bridge", none: "Lyrics not available for this hymn.", close: "Close", men: "Men", women: "Women" },
}

/**
 * A block's lines as the app draws them: columns side by side (titled Men / Women if set), parts of a block one
 * under the other, indents 1.5em per level, bold / italic / underline.
 */
function BlockLines({ s, size, center, weight, ui }: { s: LyricSection; size: number; center?: boolean; weight?: number; ui: { men: string; women: string } }) {
  return (
    <div className="flex flex-col gap-2.5" style={{ textAlign: center ? "center" : undefined, fontWeight: weight }}>
      {rowsOf(s).map((row, r) => (
        <div key={r} className="flex gap-3">
          {row.map((col, c, cols) => (
            <div key={c} className="flex min-w-0 flex-1 flex-col gap-1">
              {cols.some((x) => x.voice) && <div className="text-xs font-semibold" style={{ color: APP.muted }}>{col.voice ? ui[col.voice] : "\u00a0"}</div>}
              {col.lines.map((_, j) => {
                const { indent, runs } = indentedRuns(col, j)
                return (
                  <div key={j} style={{ fontSize: size, lineHeight: `${size * 1.6}px`, paddingLeft: indent ? `${indent * 1.5}em` : undefined }}>
                    {runs.map((x, k) => (
                      <span key={k} style={{ fontWeight: x.b ? 700 : undefined, fontStyle: x.i ? "italic" : undefined, textDecoration: x.u ? "underline" : undefined }}>{x.text}</span>
                    ))}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** How the saved lyrics look in the app's Hymnal view (exalto/src/components/player/FullPlayer.tsx), scrolling or as Slides. */
export function PreviewPage({ go }: { go: (p: PageId) => void }) {
  const { detail } = useStudio()
  const { t } = useLocale()
  const [size, setSize] = useState(15) // the app starts at 15 pt; A↑/A↓ step by 2 between 11 and 24
  const [lang, setLang] = useState<"es" | "en" | null>(null)
  const [layout, setLayout] = useState<"scroll" | "slides">("scroll")
  const [slide, setSlide] = useState(0)
  // Slides: one block per screen, with the chorus after every verse, as the app shows them.
  const slides = withChorusAfterVerses(detail?.hymn.lyrics ?? [])
  const at = Math.min(slide, Math.max(0, slides.length - 1))
  // As in the app: slides side by side, turned with a sideways swipe (trackpad), the arrows, the dots or ← →;
  // scrolling up and down only moves a long block's own text.
  const strip = useRef<HTMLDivElement>(null)
  const goTo = (k: number) => {
    const el = strip.current
    if (!el) return
    const i = Math.max(0, Math.min(slides.length - 1, k))
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" })
    setSlide(i)
  }
  const goRef = useRef(goTo)
  goRef.current = goTo
  // ← / → turn the slides, as on the web app (not while typing in a field).
  useEffect(() => {
    if (layout !== "slides") return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el?.closest("input, textarea, select, [contenteditable=true]")) return
      if (e.key === "ArrowLeft") goRef.current(atRef.current - 1)
      if (e.key === "ArrowRight") goRef.current(atRef.current + 1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [layout])
  const atRef = useRef(at)
  atRef.current = at
  // Opening Slides (or a hymn with fewer blocks) shows the current slide.
  useEffect(() => {
    const el = strip.current
    if (layout === "slides" && el) el.scrollLeft = atRef.current * el.clientWidth
  }, [layout, slides.length])
  if (!detail) return <Empty>{t("common.convertFirst")}</Empty>

  const { hymn } = detail
  const ui = HEADINGS[lang ?? hymn.language ?? "es"]
  const heading = (s: LyricSection) =>
    s.type === "chorus" ? ui.chorus : s.type === "bridge" ? ui.bridge : `${ui.verse} ${s.number ?? ""}`.trim()
  const title = hymn.label ? `${hymn.label} ${hymn.title}` : hymn.title

  return (
    <>
      <PageHeader title={t("preview.title")} sub={t("preview.sub")}>
        <Button variant="outline" onClick={() => go("lyrics")}>{t("preview.editLyrics")}</Button>
      </PageHeader>

      <div className="flex flex-wrap items-start gap-8">
        {/* Phone */}
        <div
          className="relative flex h-[760px] w-[372px] shrink-0 flex-col overflow-hidden rounded-[46px] border-[10px] border-neutral-900 shadow-xl"
          style={{ background: APP.bg, color: APP.text, fontFamily: APP_FONT }}
          aria-label={t("preview.phone")}
        >
          <div className="mx-auto mt-2 h-6 w-28 rounded-full bg-black" />
          <div className="flex min-h-0 flex-1 flex-col px-5 pt-5">
            {/* Text size and the right-hand icons */}
            <div className="mb-4 flex items-center gap-4">
              <button className="flex items-center gap-0.5 text-[15px] font-semibold" style={{ color: APP.muted }} onClick={() => setSize((s) => Math.min(s + 2, 24))} aria-label={t("preview.bigger")}>
                A <ArrowUp className="size-3.5" style={{ color: APP.text }} />
              </button>
              <button className="flex items-center gap-0.5 text-[15px] font-semibold" style={{ color: APP.muted }} onClick={() => setSize((s) => Math.max(s - 2, 11))} aria-label={t("preview.smaller")}>
                A <ArrowDown className="size-3.5" style={{ color: APP.text }} />
              </button>
              <div className="flex-1" />
              <Heart className="size-6" style={{ color: APP.cyan }} strokeWidth={1.8} />
              <FileText className="size-6" strokeWidth={1.6} />
            </div>

            {/* Lyrics */}
            {!hymn.lyrics?.length ? (
              <div className="mt-12 flex-1 text-center" style={{ color: APP.muted, fontSize: size }}>{ui.none}</div>
            ) : layout === "scroll" ? (
              <div className="min-h-0 flex-1 overflow-y-auto pb-10 [scrollbar-width:none]">
                <div className="flex flex-col gap-6">
                  {hymn.lyrics.map((s, i) => (
                    <div key={i} className="flex flex-col gap-2">
                      <div className="text-[15px] font-semibold">{heading(s)}</div>
                      <BlockLines s={s} size={size} ui={ui} />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                {/* One block per screen, centred; a long one scrolls inside its slide. */}
                <div
                  ref={strip}
                  className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden [scrollbar-width:none]"
                  onScroll={(e) => {
                    const el = e.currentTarget
                    const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth))
                    if (i !== at) setSlide(i)
                  }}
                >
                  {slides.map((sl, k) => (
                    <div
                      key={k}
                      data-slide
                      className="flex h-full w-full shrink-0 snap-center flex-col items-center overflow-y-auto px-1 py-6 [scrollbar-width:none]"
                      aria-hidden={k !== at}
                    >
                      <div className="my-auto flex w-full flex-col items-center gap-4">
                        <div
                          className="rounded-full px-3 py-1 text-[13px] font-bold uppercase tracking-[0.06em]"
                          style={sl.type === "chorus" ? { color: APP.cyan, background: "rgba(4,193,255,0.14)" } : { color: APP.amber, background: "rgba(245,192,128,0.14)" }}
                        >
                          {heading(sl)}
                        </div>
                        <div className="w-full">
                          <BlockLines s={sl} size={slideSize(size)} center weight={600} ui={ui} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between pt-2">
                  <button
                    className="flex size-12 items-center justify-center rounded-full disabled:opacity-0"
                    style={{ background: APP.pill }}
                    disabled={at === 0}
                    onClick={() => goTo(at - 1)}
                    aria-label={t("preview.prevSlide")}
                  >
                    <ChevronLeft className="size-5" />
                  </button>
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="flex gap-1.5">
                      {slides.map((_, k) => (
                        <button key={k} className="size-1.5 rounded-full" style={{ background: k === at ? APP.amber : APP.pill }} onClick={() => goTo(k)} aria-label={`${k + 1} / ${slides.length}`} />
                      ))}
                    </div>
                    <div className="text-xs font-semibold" style={{ color: APP.muted }}>{at + 1} / {slides.length}</div>
                  </div>
                  <button
                    className="flex size-12 items-center justify-center rounded-full disabled:opacity-0"
                    style={{ background: APP.pill }}
                    disabled={at === slides.length - 1}
                    onClick={() => goTo(at + 1)}
                    aria-label={t("preview.nextSlide")}
                  >
                    <ChevronRight className="size-5" />
                  </button>
                </div>
              </div>
            )}

            {/* Bottom bar */}
            <div className="flex items-center gap-3 py-4">
              <HymnArt hymnalId={hymn.hymnalId} className="size-[52px] rounded-[10px]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{title}</div>
                <div className="truncate text-xs" style={{ color: APP.muted }}>{hymn.author}</div>
              </div>
              <div className="rounded-full px-4 py-2 text-sm font-medium" style={{ background: APP.pill }}>{ui.close}</div>
            </div>
          </div>
        </div>

        {/* Options and notes */}
        <div className="flex max-w-sm flex-col gap-4 text-sm">
          <div className="flex flex-col gap-1.5">
            <div className="font-medium">{t("preview.view")}</div>
            <Tabs value={layout} onValueChange={(v) => setLayout(v as "scroll" | "slides")}>
              <TabsList>
                <TabsTrigger value="scroll">{t("preview.scroll")}</TabsTrigger>
                <TabsTrigger value="slides">{t("preview.slides")}</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="text-xs text-muted-foreground">{t(layout === "slides" ? "preview.slidesHelp" : "preview.scrollHelp")}</div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="font-medium">{t("preview.appLanguage")}</div>
            <Tabs value={lang ?? hymn.language ?? "es"} onValueChange={(v) => setLang(v as "es" | "en")}>
              <TabsList>
                <TabsTrigger value="es">Español</TabsTrigger>
                <TabsTrigger value="en">English</TabsTrigger>
              </TabsList>
            </Tabs>
            <div className="text-xs text-muted-foreground">{t("preview.appLanguageHelp")}</div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="font-medium">{t("preview.textSize")}</div>
            <div className="text-xs text-muted-foreground">{t("preview.textSizeHelp", { size })}</div>
          </div>
          <div className="text-xs text-muted-foreground">{t("preview.savedOnly")}</div>
          {layout === "scroll" && hymn.repeatChorus && <div className="text-xs text-muted-foreground">{t("preview.repeatChorus")}</div>}
        </div>
      </div>
    </>
  )
}
