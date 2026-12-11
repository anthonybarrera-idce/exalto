import { CloudUpload, Download, Loader2, Music, Search, Sparkles, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import type { PageId } from "@/App"
import { BatchUploadDialog } from "@/components/batch-upload-dialog"
import { PageHeader } from "@/components/page-header"
import { HymnFiltersBar } from "@/components/hymn-filters"
import { useSharedLabel } from "@/components/shared-bar"
import { useWorkflowOptions } from "@/components/workflow-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useAuth } from "@/hooks/use-auth"
import { useLocale } from "@/hooks/use-locale"
import { useShared } from "@/hooks/use-shared"
import { useStudio } from "@/hooks/use-studio"
import { activeFilters, loadFilters, matchesFilters, saveFilters, sortHymns, type HymnFilters } from "@/lib/hymn-filters"
import { studio, toReview } from "@/lib/studio"
import { uploadedOf, useUploaded } from "@/lib/uploaded"

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

/** The name of the project being viewed: "All hymns", "No project", or the project's own name. */
export function useViewName() {
  const { t } = useLocale()
  const { view, workflows } = useStudio()
  return view === "all" ? t("workflows.allPlain") : view === "none" ? t("workflows.unsortedPlain") : workflows.find((w) => w.id === view)?.name ?? t("workflows.allPlain")
}

/**
 * My hymns: the hymns converted on this computer, in the project picked in the sidebar.
 * Open one to work on it, move hymns between projects, read one again with AI, or delete it.
 */
export function HymnsPage({ go }: { go: (p: PageId) => void }) {
  const { job, hymns, select, remove, reprocess, visible: inView, view, workflows, moveToWorkflow } = useStudio()
  const { canUpload: canEditLibrary, user } = useAuth()
  // Hymns already sent to Exalto get a badge (checked once per sign-in; uploads from here show at once).
  const uploaded = useUploaded(user?.uid)
  const { t, plural, status } = useLocale()
  const title = useViewName()
  const workflowOptions = useWorkflowOptions()
  const sharedLabel = useSharedLabel()
  // Search the hymns of the project being viewed, by title (accents and case don't matter).
  const [q, setQ] = useState("")
  const words = useMemo(() => fold(q).split(/\s+/).filter(Boolean), [q])
  // ...and by the filter settings (review, type, Exalto, sharing, last changed) and sort, remembered on this computer.
  const [filters, setFiltersState] = useState<HymnFilters>(loadFilters)
  const setFilters = (next: HymnFilters) => (setFiltersState(next), saveFilters(next))
  const shared = useShared()
  const filtering = words.length > 0 || activeFilters(filters).length > 0
  const visible = useMemo(() => {
    const ctx = { uploadStatus: (slug: string) => uploadedOf(uploaded, slug), isShared: (slug: string) => !!shared.hymn(slug) }
    const kept = filtering ? inView.filter((h) => words.every((w) => fold(h.title).includes(w)) && matchesFilters(h, filters, ctx)) : inView
    return sortHymns(kept, filters.sort)
  }, [inView, words, filters, uploaded, shared, filtering])
  const [checked, setChecked] = useState<Set<string>>(new Set())
  useEffect(() => {
    setChecked(new Set())
    setQ("")
  }, [view])
  const shownChecked = visible.filter((h) => checked.has(h.slug)).map((h) => h.slug)
  const toggle = (slug: string, on: boolean) =>
    setChecked((cur) => {
      const next = new Set(cur)
      if (on) next.add(slug)
      else next.delete(slug)
      return next
    })
  const moveChecked = async (to: string) => {
    const id = to === "none" ? null : to
    const name = workflowOptions.find((o) => o.value === to)?.label ?? ""
    try {
      await moveToWorkflow(shownChecked, id)
      toast.success(plural("workflows.moved", shownChecked.length, { name }))
      setChecked(new Set())
    } catch (e) {
      toast.error(t("workflows.failed", { error: String((e as Error)?.message ?? e) }))
    }
  }
  const workflowName = (id: string | null) => workflows.find((w) => w.id === id)?.name
  // Reading an import again with AI uses Claude when its key is saved, else Gemini.
  const [aiEngine, setAiEngine] = useState<"claude" | "gemini" | null>(null)
  useEffect(() => {
    studio.keyStatus().then((s) => setAiEngine(s.anthropic ? "claude" : s.gemini ? "gemini" : null), () => setAiEngine(null))
  }, [])
  const aiName = aiEngine === "claude" ? "Claude" : "Gemini"
  const readAgain = (slug: string, title: string) =>
    reprocess(slug, aiEngine!, true).then(
      (started) => started && toast(t("import.reprocessStarted", { title, provider: aiName })),
      (e) => toast.error(t("import.reprocessFailed", { error: String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "") })),
    )
  const progress = useMemo(() => job.log.filter((l) => /transcribing slide|piano audio|♪/.test(l)).slice(-1)[0], [job.log])
  // Batch upload: the ticked hymns, or every hymn in this project when none are ticked.
  const [uploading, setUploading] = useState<string[] | null>(null)
  const open = (slug: string, lyricsOnly: boolean) => {
    select(slug)
    go(lyricsOnly ? "lyrics" : "review")
  }

  return (
    <>
      <PageHeader title={title} sub={t("shell.hymnsSub")}>
        {job.running && (
          <Button variant="outline" onClick={() => studio.cancel()}>
            {t("import.cancel")}
          </Button>
        )}
        {canEditLibrary && (
          <Button variant="outline" onClick={() => go("attach")}>
            <Music />
            {t("bulk.title")}
          </Button>
        )}
        {visible.length > 0 && (
          <Button variant="outline" disabled={job.running} onClick={() => setUploading(shownChecked.length ? shownChecked : visible.map((h) => h.slug))}>
            <CloudUpload />
            {shownChecked.length ? plural("batch.openSelected", shownChecked.length) : t("batch.open")}
          </Button>
        )}
        <Button onClick={() => go("import")}>
          <Download />
          {t("shell.import")}
        </Button>
      </PageHeader>

      {shownChecked.length > 0 && (
        <div className="mb-3 flex items-center gap-3 text-sm">
          <span className="text-muted-foreground">{plural("workflows.selected", shownChecked.length)}</span>
          <Select value="" onValueChange={moveChecked}>
            <SelectTrigger size="sm" className="w-56"><SelectValue placeholder={t("workflows.moveTo")} /></SelectTrigger>
            <SelectContent>
              {workflowOptions.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="ghost" size="sm" onClick={() => setChecked(new Set())}>{t("bulk.clear")}</Button>
        </div>
      )}
      {inView.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative mr-1 w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" className="pl-9" placeholder={t("hymns.search")} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <HymnFiltersBar value={filters} onChange={setFilters} />
          {filtering && <span className="text-xs tabular-nums text-muted-foreground">{t("hymns.searchCount", { shown: visible.length, total: inView.length })}</span>}
        </div>
      )}
      <Card className="gap-0 overflow-hidden py-0">
        <Row
          head
          cells={[
            visible.length ? (
              <Checkbox
                aria-label={t("workflows.selectAll")}
                checked={shownChecked.length === visible.length ? true : shownChecked.length ? "indeterminate" : false}
                onCheckedChange={(c) => setChecked(c === true ? new Set(visible.map((h) => h.slug)) : new Set())}
              />
            ) : "",
            t("import.colDeck"), t("import.colPages"), t("import.colStatus"), "",
          ]}
        />
        {job.running && (
          <Row cells={["", <Name title={t("import.convertingRow")} sub={progress ?? t("import.starting")} />, "", <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300">{t("import.working")}</Badge>, <Loader2 className="size-4 animate-spin" />]} />
        )}
        {visible.map((h) => (
          <Row
            key={h.slug}
            cells={[
              <Checkbox aria-label={h.title} checked={checked.has(h.slug)} onCheckedChange={(c) => toggle(h.slug, c === true)} />,
              <button className="block w-full min-w-0 text-left hover:underline" title={t("shell.openTitle", { title: h.title })} onClick={() => open(h.slug, h.kind === "lyrics")}>
                <Name
                  title={h.title}
                  badge={(() => {
                    const up = uploadedOf(uploaded, h.slug)
                    return up ? (
                      <Badge variant="secondary" className="shrink-0 gap-1 [&_svg]:size-3" title={t("hymns.inExaltoHint")}>
                        <CloudUpload />{up.status ? t("hymns.inExaltoStatus", { status: status(up.status) }) : t("hymns.inExalto")}
                      </Badge>
                    ) : null
                  })()}
                  sub={[
                    h.kind === "lyrics" ? t("import.lyricsOnly") : t("import.measuresBpm", { measures: h.measures, bpm: h.bpm }),
                    view === "all" ? workflowName(h.workflow) : undefined,
                    sharedLabel(h.slug),
                  ].filter(Boolean).join(" · ")}
                />
              </button>,
              h.kind === "lyrics" ? "—" : t("import.measuresShort", { measures: h.measures }),
              toReview(h) ? (
                <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{t("import.doneReview", { count: toReview(h) })}</Badge>
              ) : (
                <Badge className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">{t("import.done")}</Badge>
              ),
              <div className="flex items-center gap-1">
                <Button variant="outline" size="sm" onClick={() => open(h.slug, h.kind === "lyrics")}>{t("shell.open")}</Button>
                {h.kind !== "lyrics" && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={aiEngine ? t("import.reprocess", { title: h.title, provider: aiName }) : t("import.reprocessNeedsKey")}
                    title={aiEngine ? t("import.reprocess", { title: h.title, provider: aiName }) : t("import.reprocessNeedsKey")}
                    disabled={job.running || !aiEngine}
                    onClick={() => readAgain(h.slug, h.title)}
                  >
                    <Sparkles />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("import.delete", { title: h.title })}
                  title={t("import.delete", { title: h.title })}
                  disabled={job.running}
                  onClick={() =>
                    remove(h.slug).then(
                      (done) => done && toast.success(t("import.deleted", { title: h.title })),
                      (e) => toast.error(t("import.deleteFailed", { error: String(e?.message ?? e) })),
                    )
                  }
                >
                  <Trash2 />
                </Button>
              </div>,
            ]}
          />
        ))}
        {!hymns.length && !job.running && <div className="p-8 text-center text-sm text-muted-foreground">{t("shell.noHymns")}</div>}
        {hymns.length > 0 && !visible.length && !job.running && <div className="p-8 text-center text-sm text-muted-foreground">{t(inView.length ? "hymns.searchNone" : "workflows.emptyView")}</div>}
      </Card>

      {uploading && <BatchUploadDialog slugs={uploading} onClose={() => setUploading(null)} />}
      {job.log.length > 0 && (
        <details className="mt-4 text-xs text-muted-foreground" open={job.done !== undefined && job.done !== 0}>
          <summary className="cursor-pointer">{t("import.log")}</summary>
          <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-muted p-3 font-mono">{job.log.join("\n")}</pre>
        </details>
      )}
    </>
  )
}

function Name({ title, sub, badge }: { title: string; sub: string; badge?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-medium">{title}</span>
        {badge}
      </div>
      <div className="truncate text-xs text-muted-foreground">{sub}</div>
    </div>
  )
}

function Row({ cells, head }: { cells: React.ReactNode[]; head?: boolean }) {
  return (
    <div className={`grid grid-cols-[20px_1fr_90px_220px_150px] items-center gap-3 border-t px-5 first:border-t-0 ${head ? "bg-muted/50 py-2.5 text-xs font-medium text-muted-foreground" : "py-3.5 text-sm"}`}>
      {cells.map((c, i) => (
        <div key={i} className={i === 4 ? "flex justify-end" : i === 0 ? "flex items-center" : "min-w-0"}>{c}</div>
      ))}
    </div>
  )
}
