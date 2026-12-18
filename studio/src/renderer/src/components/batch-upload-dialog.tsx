import { AlertTriangle, Check, CloudUpload, Loader2, LogIn, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import { Modal } from "@/components/attach-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Switch } from "@/components/ui/switch"
import { useAuth } from "@/hooks/use-auth"
import { notifyHymnUsers, rebuildCatalog } from "@/lib/catalog"
import { useLocale } from "@/hooks/use-locale"
import { firebaseConfigured, usingEmulators } from "@/lib/firebase"
import { hymnNumberText } from "@/lib/hymn-number"
import { useHymnals } from "@/lib/hymnals"
import { studio, type HymnDetail } from "@/lib/studio"
import { existingHymn, hasSheets, hymnDocId, hymnFiles, numberTakenBy, uploadHymn, VOICES } from "@/lib/upload"
import { cn } from "@/lib/utils"

/** The kinds of converter file a hymn can send, as `hymnFiles` keys. One choice applies to every hymn. */
const KINDS = ["audio", ...VOICES, "score", "practice"] as const
type Kind = (typeof KINDS)[number]
// Same defaults as Export: everything that goes to Exalto.
/** Ticked at first: everything but the four voice tracks (the app plays only the piano mix). */
const DEFAULT_KINDS = new Set<Kind>(KINDS.filter((k) => !(VOICES as readonly string[]).includes(k)))

type RowState = "idle" | "waiting" | "uploading" | "done" | "failed" | "skipped"
type Row = {
  slug: string
  detail?: HymnDetail
  /** Checked against Firestore: undefined while checking. */
  prev?: { status?: string } | null
  taken?: string | null
  include: boolean
  state: RowState
  progress: number
  error?: string
}

const errText = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200)

/**
 * Batch upload from My hymns: one set of choices (which files, whether to touch hymns already in Exalto)
 * applied to every hymn listed. Each hymn is checked first (new or update, number taken, a composer's
 * hymnal), then uploaded one at a time with the same uploadHymn as the single-hymn Export.
 */
export function BatchUploadDialog({ slugs, onClose }: { slugs: string[]; onClose: () => void }) {
  const { t, plural, hymnal, status, voiceName } = useLocale()
  const { user, role, canUpload, composer, signIn, refreshRole } = useAuth()
  const mine = useHymnals()
  const [rows, setRows] = useState<Row[]>(() => slugs.map((slug) => ({ slug, include: true, state: "idle", progress: 0 })))
  const [kinds, setKinds] = useState<Set<Kind>>(DEFAULT_KINDS)
  const [sheets, setSheets] = useState(true)
  const [skipExisting, setSkipExisting] = useState(false)
  // "Notify all app users" (owners and admins): one notification for the whole batch, sent after it.
  const [notifyAll, setNotifyAll] = useState(false)
  const canNotify = role === "owner" || role === "admin"
  const [running, setRunning] = useState(false)
  const stop = useRef(false)
  const patch = (slug: string, p: Partial<Row>) => setRows((cur) => cur.map((r) => (r.slug === slug ? { ...r, ...p } : r)))
  const ready = firebaseConfigured || usingEmulators

  // Load each hymn, then check it against Exalto (reads only).
  useEffect(() => {
    let live = true
    ;(async () => {
      for (const slug of slugs) {
        try {
          const detail = await studio.getHymn(slug)
          if (!live) return
          patch(slug, { detail })
          if (!ready || !user) continue
          const { hymnalId, number } = detail.hymn
          const [prev, taken] = await Promise.all([existingHymn(hymnalId, slug), numberTakenBy(hymnalId, number ?? null, slug)])
          if (!live) return
          // A number already used by another hymn is left out until the user ticks it.
          patch(slug, { prev, taken, include: !taken })
        } catch (e) {
          if (live) patch(slug, { state: "failed", error: errText(e), include: false })
        }
      }
    })()
    return () => {
      live = false
    }
  }, [slugs.join("|"), ready, user?.uid])

  const blocked = (r: Row) => !!r.detail && composer && !mine.some((m) => m.id === r.detail!.hymn.hymnalId)
  const checked = (r: Row) => r.detail !== undefined && r.prev !== undefined
  const eligible = (r: Row) => checked(r) && !blocked(r) && r.state !== "failed" && r.state !== "done" && !(skipExisting && r.prev)
  const queue = rows.filter((r) => r.include && eligible(r))
  const updates = queue.filter((r) => r.prev).length
  const allChecked = rows.every((r) => checked(r) || r.state === "failed")

  // How many hymns have each kind of file, for the "3 of 5 have it" hints.
  const has = useMemo(() => {
    const out = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>
    for (const r of rows) {
      if (!r.detail) continue
      for (const f of hymnFiles(r.detail, hymnDocId(r.detail.hymn.hymnalId, r.slug))) {
        if (f.key in out) out[f.key as Kind]++
      }
    }
    return out
  }, [rows])
  const withSheets = rows.filter((r) => r.detail && hasSheets(r.detail)).length
  const kindLabel = (k: Kind): string =>
    k === "audio" ? t("upload.step.audio") : k === "score" ? t("upload.step.score") : k === "practice" ? t("upload.step.practice") : t("upload.step.voice", { voice: voiceName(k) })

  const run = async () => {
    if (!queue.length) return
    if (updates && !confirm(plural("batch.confirm", queue.length, { updates }))) return
    setRunning(true)
    stop.current = false
    const ids = new Set(queue.map((r) => r.slug))
    setRows((cur) => cur.map((r) => (ids.has(r.slug) ? { ...r, state: "waiting", progress: 0, error: undefined } : r.include ? r : { ...r, state: "skipped" })))
    let done = 0
    let failed = 0
    const uploaded: { id: string; isNew: boolean }[] = []
    for (const r of queue) {
      if (stop.current) break
      const detail = r.detail!
      patch(r.slug, { state: "uploading" })
      try {
        // Turn the shared choice into this hymn's file names (a hymn without a kind just skips it).
        const picked = new Set(hymnFiles(detail, hymnDocId(detail.hymn.hymnalId, r.slug)).filter((f) => kinds.has(f.key as Kind)).map((f) => f.file))
        const up = await uploadHymn(detail, (steps) => patch(r.slug, { progress: steps.reduce((a, s) => a + s.progress, 0) / Math.max(1, steps.length) }), picked, { sheets })
        uploaded.push({ id: up.id, isNew: up.status !== "published" })
        patch(r.slug, { state: "done", progress: 1 })
        done++
      } catch (e) {
        patch(r.slug, { state: "failed", error: errText(e) })
        failed++
      }
    }
    setRunning(false)
    if (failed) toast.error(t("batch.finishedFailed", { done, total: queue.length, failed }))
    else toast.success(t("batch.finished", { done, total: queue.length }), { description: t("upload.publishHint") })
    // All at once, so the batch goes out as one notification (the function also groups what's queued together).
    if (notifyAll && canNotify && uploaded.length)
      notifyHymnUsers(uploaded)
        .then((n) => toast.success(t(n.queued ? "upload.notifyQueued" : "upload.notifyWaiting")))
        .catch((e) => toast.error(t("upload.notifyFailed"), { description: String(e).slice(0, 300) }))
    // Owners and admins also rebuild the app catalog once, after the whole batch (in the background).
    if (done > 0 && (role === "owner" || role === "admin"))
      rebuildCatalog().catch((e) => toast.error(t("upload.catalogFailed"), { description: String(e).slice(0, 300) }))
  }

  const close = () => !running && onClose()
  const badge = (r: Row) => {
    if (r.state === "uploading") return <Badge className="bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300"><Loader2 className="animate-spin" />{t("batch.uploading")}</Badge>
    if (r.state === "waiting") return <Badge variant="secondary">{t("batch.waiting")}</Badge>
    if (r.state === "done") return <Badge className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300"><Check />{t("batch.done")}</Badge>
    if (r.state === "failed") return <Badge variant="destructive" title={r.error}>{t("batch.failed", { error: r.error ?? "" })}</Badge>
    if (r.state === "skipped") return <Badge variant="outline">{t("batch.skipped")}</Badge>
    if (!checked(r)) return <Badge variant="outline"><Loader2 className="animate-spin" />{t("batch.checking")}</Badge>
    if (blocked(r)) return <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">{t("batch.composerHymnal")}</Badge>
    if (skipExisting && r.prev) return <Badge variant="outline">{t("batch.skipped")}</Badge>
    return r.prev ? <Badge variant="secondary">{t("batch.updates", { status: status(r.prev.status ?? "draft") })}</Badge> : <Badge className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">{t("batch.new")}</Badge>
  }

  return (
    <Modal onClose={close} className="w-[900px]">
      <div className="flex items-start gap-3 border-b px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{plural("batch.title", rows.length)}</h2>
          <p className="text-sm text-muted-foreground">{t("batch.sub")}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label={t("shell.close")} title={t("shell.close")} onClick={close} disabled={running}>
          <X />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {!ready ? (
          <p className="text-sm text-muted-foreground">{t("upload.noFirebase", { example: "studio/.env.example", local: "studio/.env.local" })}</p>
        ) : !user ? (
          <Button onClick={() => signIn().catch((e) => toast.error(t("upload.signInFailed"), { description: String(e) }))}>
            <LogIn />
            {t("upload.signIn")}
          </Button>
        ) : !canUpload ? (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p className="text-muted-foreground">{t("upload.noRole", { email: user.email ?? "" })}</p>
            <Button variant="outline" onClick={refreshRole}>{t("upload.gotRole")}</Button>
          </div>
        ) : (
          <>
            <div className="mb-1 text-sm font-semibold">{t("batch.what")}</div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border p-3">
              {KINDS.map((k) => (
                <label key={k} className={cn("flex items-center gap-2.5 text-sm", !has[k] && "opacity-50")}>
                  <Checkbox
                    checked={kinds.has(k)}
                    disabled={running}
                    onCheckedChange={(c) => setKinds((cur) => { const n = new Set(cur); c === true ? n.add(k) : n.delete(k); return n })}
                  />
                  <span className="flex-1">{kindLabel(k)}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{t("batch.has", { count: has[k], total: rows.length })}</span>
                </label>
              ))}
              <label className={cn("flex items-center gap-2.5 text-sm", !withSheets && "opacity-50")} title={t("upload.sheetsHint")}>
                <Checkbox checked={sheets} disabled={running} onCheckedChange={(c) => setSheets(c === true)} />
                <span className="flex-1">{t("upload.step.sheets")}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{t("batch.has", { count: withSheets, total: rows.length })}</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm text-muted-foreground">
                <Checkbox checked disabled />
                {t("batch.lyricsAlways")}
              </label>
            </div>
            <div className="mt-3 flex items-center gap-2.5">
              <Switch id="skip-existing" checked={skipExisting} onCheckedChange={setSkipExisting} disabled={running} />
              <Label htmlFor="skip-existing" className="font-normal">{t("batch.skipExisting")}</Label>
              <span className="text-xs text-muted-foreground">{t("batch.skipExistingHelp")}</span>
            </div>
            {canNotify && (
              <div className="mt-3 flex items-start gap-2.5">
                <Switch id="notify-all" className="mt-0.5" checked={notifyAll} onCheckedChange={setNotifyAll} disabled={running} />
                <Label htmlFor="notify-all" className="flex-col items-start gap-0.5 font-normal">
                  {t("upload.notifyAll")}
                  <span className="text-xs text-muted-foreground">{t("upload.notifyAllHint")}</span>
                </Label>
              </div>
            )}

            <div className="mt-4 flex flex-col rounded-lg border">
              {rows.map((r) => {
                const h = r.detail?.hymn
                return (
                  <div key={r.slug} className="flex items-center gap-3 border-t px-4 py-2.5 first:border-t-0">
                    <Checkbox
                      aria-label={t("batch.include", { title: h?.title ?? r.slug })}
                      checked={r.include && eligible(r)}
                      disabled={running || !eligible(r)}
                      onCheckedChange={(c) => patch(r.slug, { include: c === true })}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{h?.title || r.detail?.review.title || r.slug}</div>
                      <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                        {h && (
                          <span>
                            {hymnal(h.hymnalId)} · {h.number != null || h.label ? t("upload.numberLabel", { number: hymnNumberText(h) ?? "" }) : t("upload.noNumber")}
                            {r.detail?.review.kind === "lyrics" ? ` · ${t("batch.lyricsOnly")}` : ""}
                          </span>
                        )}
                        {r.taken && (
                          <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="size-3" />
                            {t("batch.numberTaken", { number: h ? hymnNumberText(h) ?? "" : "", title: r.taken })}
                          </span>
                        )}
                      </div>
                      {r.state === "uploading" && <Progress value={r.progress * 100} className="mt-1.5 h-1" />}
                    </div>
                    <div className="max-w-72 shrink-0 truncate [&_svg]:size-3">{badge(r)}</div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
        {running ? (
          <Button variant="outline" onClick={() => (stop.current = true)}>{t("batch.stop")}</Button>
        ) : (
          <Button variant="ghost" onClick={close}>{t("shell.close")}</Button>
        )}
        {ready && user && canUpload && (
          <Button disabled={running || !allChecked || !queue.length} onClick={run}>
            {running ? <Loader2 className="animate-spin" /> : <CloudUpload />}
            {plural("batch.start", queue.length)}
          </Button>
        )}
      </div>
    </Modal>
  )
}
