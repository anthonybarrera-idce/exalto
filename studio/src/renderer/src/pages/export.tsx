import { AudioLines, Check, ChevronRight, CloudUpload, FileJson, FileMusic, FileText, FolderOpen, Link2, Loader2, LogIn, TriangleAlert, X, type LucideIcon } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import type { PageId } from "@/App"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useStudio } from "@/hooks/use-studio"
import { studio, type HymnDetail } from "@/lib/studio"
import { useAuth } from "@/hooks/use-auth"
import { firebaseConfigured, usingEmulators } from "@/lib/firebase"
import { useHymnals } from "@/lib/hymnals"
import { existingHymn, hasSheets, hymnFiles, numberTakenBy, SHEETS_LABEL, uploadHymn, type UploadStep } from "@/lib/upload"
import { Progress } from "@/components/ui/progress"
import { AttachDialog, Modal } from "@/components/attach-dialog"
import { useLocale } from "@/hooks/use-locale"
import { cn } from "@/lib/utils"
import type { StringKey } from "@/lib/i18n"
import { VOICES, type Voice } from "@/lib/notes"
import { hymnNumberText } from "@/lib/hymn-number"
import { useExportChanges, type Change, type ExportChanges } from "@/lib/exported"
import { notifyHymnUsers, rebuildCatalog } from "@/lib/catalog"
import { uploadedOf, useUploaded } from "@/lib/uploaded"

/** What each converter file is; `{voice}` is filled from the file name (soprano, alto…). */
const DESCRIBE: [RegExp, StringKey][] = [
  [/\.musicxml$/, "file.musicxml"],
  [/\.mid$/, "file.mid"],
  [/-piano\.(m4a|wav)$/, "file.piano"],
  [/-piano-(\w+)\.(m4a|wav)$/, "file.pianoVoice"],
  [/-tone\.wav$/, "file.tone"],
  [/-tone-(\w+)\.wav$/, "file.toneVoice"],
  [/^lyrics\.txt$/, "file.lyrics"],
  [/^hymn\.json$/, "file.hymnJson"],
  [/^WARNINGS\.txt$/, "file.warnings"],
  [/^transcription\.json$/, "file.transcription"],
  [/^review\.json$/, "file.review"],
]
const isVoice = (v: string | undefined): v is Voice => VOICES.includes(v as Voice)

/** An icon for the kind of file: audio, score, data, text. */
const iconOf = (name: string): LucideIcon =>
  /\.(m4a|wav|mp3)$/.test(name) ? AudioLines
  : /\.(musicxml|mid)$/.test(name) ? FileMusic
  : /\.json$/.test(name) ? FileJson
  : /^WARNINGS/.test(name) ? TriangleAlert
  : FileText

/** Audio of one kind is listed together, folded: the mix and the four voices of each. */
const AUDIO_GROUPS: { id: string; match: RegExp; label: StringKey }[] = [
  { id: "piano-m4a", match: /-piano(-\w+)?\.m4a$/, label: "export.group.pianoM4a" },
  { id: "piano-wav", match: /-piano(-\w+)?\.wav$/, label: "export.group.pianoWav" },
  { id: "tone", match: /-tone(-\w+)?\.wav$/, label: "export.group.tone" },
]

/** lib/upload.ts reports its steps with English labels; show them in the current language. */
const STEP_KEYS: Record<string, StringKey> = {
  "Piano · all voices": "upload.step.audio",
  "Score (MusicXML)": "upload.step.score",
  "Practice notes": "upload.step.practice",
  [SHEETS_LABEL]: "upload.step.sheets",
  "Hymn and lyrics": "upload.step.hymn",
}

/** Export, opened from the hymn workspace: save the converter files to a folder, or upload the hymn to Exalto. */
export function ExportDialog({ go, onClose }: { go: (p: PageId) => void; onClose: () => void }) {
  const { detail } = useStudio()
  const { t, plural, num, voiceName } = useLocale()
  const describe = (n: string) => {
    for (const [re, key] of DESCRIBE) {
      const m = n.match(re)
      if (m) return t(key, { voice: isVoice(m[1]) ? voiceName(m[1]) : (m[1] ?? "") })
    }
    return ""
  }
  const kb = (b: number) => (b > 1024 * 1024 ? `${num(b / 1024 / 1024, 1)} MB` : `${num(Math.max(1, Math.round(b / 1024)))} KB`)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  // Which audio groups are unfolded (all folded to start with).
  const [open, setOpen] = useState<Set<string>>(new Set())
  // What differs from the last upload to Exalto (nothing to show when it was never sent from here).
  const changes = useExportChanges(detail)
  const changeBadge = (c: Change | undefined) =>
    c && (
      <Badge title={c === "changed" ? t("export.changedHint") : undefined} className="bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">
        {t(c === "changed" ? "export.changed" : "export.notSent")}
      </Badge>
    )
  useEffect(() => {
    if (!detail) return
    // Ticked by default: what goes to Exalto (score, practice notes, compressed piano audio) and the readable files.
    // Not: .wav copies of the audio, plain-tone tracks, and the converter's working files.
    // Ticked at first: only the piano mix of the audio (the app plays just that; the four voice tracks aren't used there).
    setPicked(new Set(detail.files.filter((f) => !/\.wav$|\.mp3$|-tone[.-]|-piano-\w+\.m4a$|transcription|review\.json/.test(f.name)).map((f) => f.name)))
  }, [detail?.slug])
  if (!detail) return null
  const files = detail.files.filter((f) => f.name.includes("."))
  const groups = AUDIO_GROUPS.map((g) => ({ ...g, files: files.filter((f) => g.match.test(f.name)) })).filter((g) => g.files.length)
  const single = files.filter((f) => !groups.some((g) => g.files.includes(f)))
  const setMany = (names: string[], on: boolean) => setPicked((s) => { const n = new Set(s); names.forEach((x) => (on ? n.add(x) : n.delete(x))); return n })
  const fileRow = (f: { name: string; size: number }, nested = false) => {
    const Icon = iconOf(f.name)
    return (
      <label key={f.name} className={cn("flex items-center gap-3 border-t py-2.5", nested && "pl-9")}>
        <Checkbox checked={picked.has(f.name)} onCheckedChange={(c) => setMany([f.name], c === true)} />
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{f.name}</div>
          <div className="text-xs text-muted-foreground">{describe(f.name)}</div>
        </div>
        {changeBadge(changes?.files.get(f.name))}
        <span className="text-xs text-muted-foreground tabular-nums">{kb(f.size)}</span>
      </label>
    )
  }

  const save = async () => {
    const dest = await studio.saveTo(detail.slug, [...picked])
    if (dest) toast.success(plural("export.saved", picked.size, { dest }))
  }
  return (
    <Modal onClose={onClose} className="w-[980px]">
      <div className="flex items-start gap-3 border-b px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{t("export.title")} · {detail.hymn.title}</h2>
          <p className="text-sm text-muted-foreground">{t("export.sub")}</p>
        </div>
        <Button variant="outline" onClick={() => studio.reveal(detail.slug)}><FolderOpen />{t("export.showInFinder")}</Button>
        <Button variant="ghost" size="icon" aria-label={t("shell.close")} title={t("shell.close")} onClick={onClose}><X /></Button>
      </div>
      <div className="grid flex-1 grid-cols-[1fr_360px] items-start gap-5 overflow-y-auto p-5">
        <Card className="gap-0 p-5">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold">{t("export.files")} <Badge className="bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">{t("export.selected", { count: picked.size })}</Badge></div>
          {single.map((f) => fileRow(f))}
          {groups.map((g) => {
            const names = g.files.map((f) => f.name)
            const on = names.filter((n) => picked.has(n)).length
            const isOpen = open.has(g.id)
            const differ = names.filter((n) => changes?.files.has(n)).length
            return (
              <div key={g.id}>
                <div className="flex items-center gap-3 border-t py-2.5">
                  <Checkbox aria-label={t(g.label)} checked={on === names.length ? true : on ? "indeterminate" : false} onCheckedChange={(c) => setMany(names, c === true)} />
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    aria-expanded={isOpen}
                    onClick={() => setOpen((s) => { const n = new Set(s); isOpen ? n.delete(g.id) : n.add(g.id); return n })}
                  >
                    <AudioLines className="size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{t(g.label)}</div>
                      <div className="text-xs text-muted-foreground">{t("export.group.count", { on, total: names.length })}</div>
                    </div>
                    {differ > 0 && <Badge className="bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300">{t("export.group.changed", { count: differ })}</Badge>}
                    <span className="text-xs text-muted-foreground tabular-nums">{kb(g.files.reduce((a, f) => a + f.size, 0))}</span>
                    <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")} />
                  </button>
                </div>
                {isOpen && g.files.map((f) => fileRow(f, true))}
              </div>
            )
          })}
          <div className="pt-3">
            <Button variant="outline" disabled={!picked.size} onClick={save}>{t("export.saveTo")}</Button>
          </div>
        </Card>
        <UploadCard detail={detail} picked={picked} changes={changes} go={(p) => (onClose(), go(p))} onDone={onClose} />
      </div>
    </Modal>
  )
}

function UploadCard({ detail, picked, changes, go, onDone }: { detail: HymnDetail; picked: Set<string>; changes: ExportChanges | null | undefined; go: (p: PageId) => void; onDone: () => void }) {
  const { user, role, canUpload, composer, signIn, refreshRole } = useAuth()
  const mine = useHymnals()
  const { t, rich, hymnal, status, voiceName, language } = useLocale()
  const inExalto = !!uploadedOf(useUploaded(user?.uid), detail.slug)
  const stepLabel = (label: string) => {
    const voice = /^Piano · (\w+)$/.exec(label)?.[1]
    if (STEP_KEYS[label]) return t(STEP_KEYS[label])
    return isVoice(voice) ? t("upload.step.voice", { voice: voiceName(voice) }) : label
  }
  const [steps, setSteps] = useState<UploadStep[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [sheets, setSheets] = useState(true)
  // "Notify all app users" (owners and admins): off by default, and again for each hymn.
  const [notifyAll, setNotifyAll] = useState(false)
  const canNotify = role === "owner" || role === "admin"
  useEffect(() => (setSteps(null), setNotifyAll(false)), [detail.slug])
  const h = detail.hymn
  const lyricsOnly = detail.review.kind === "lyrics"
  // What has changed since the last upload, named as the upload's own steps are.
  const changed: string[] = []
  if (changes) {
    const name = (item: string, c: Change) => (c === "new" ? t("upload.item.notSent", { item }) : item)
    if (changes.doc) changed.push(name(t("upload.step.hymn"), changes.doc))
    for (const f of hymnFiles(detail, "")) {
      const c = changes.files.get(f.file)
      if (c) changed.push(name(stepLabel(f.label), c))
    }
    if (changes.sheets) changed.push(name(t("upload.step.sheets"), changes.sheets))
  }

  if (!firebaseConfigured && !usingEmulators) {
    return (
      <Card className="gap-2 p-5 text-sm">
        <div className="font-semibold">{t("upload.title")}</div>
        <p className="text-muted-foreground">{rich("upload.noFirebase", { example: <code>studio/.env.example</code>, local: <code>studio/.env.local</code> })}</p>
      </Card>
    )
  }

  const upload = async () => {
    setBusy(true)
    try {
      const taken = await numberTakenBy(h.hymnalId, h.number, detail.slug)
      if (taken && !confirm(t("upload.numberTaken", { hymnal: hymnal(h.hymnalId), number: h.number ?? "", title: taken }))) return
      const prev = await existingHymn(h.hymnalId, detail.slug)
      if (prev && !confirm(t(lyricsOnly ? "upload.replace" : "upload.replaceAll", { title: prev.title ?? h.title, status: status(prev.status) }))) return
      const r = await uploadHymn(detail, setSteps, picked, { sheets })
      toast.success(r.created ? t("upload.created") : t("upload.updated", { status: status(r.status) }), { description: t("upload.publishHint") })
      if (notifyAll && canNotify)
        notifyHymnUsers([{ id: r.id, isNew: r.status !== "published" }])
          .then((n) => toast.success(t(n.queued ? "upload.notifyQueued" : "upload.notifyWaiting")))
          .catch((e) => toast.error(t("upload.notifyFailed"), { description: String(e).slice(0, 300) }))
      // Owners and admins also rebuild the app catalog, so the app picks up the change (in the background).
      if (role === "owner" || role === "admin")
        rebuildCatalog().catch((e) => toast.error(t("upload.catalogFailed"), { description: String(e).slice(0, 300) }))
      // Done: close Export (the toast says what happened).
      onDone()
      return
    } catch (e) {
      toast.error(t("upload.failed"), { description: String(e).slice(0, 300) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="gap-4 p-5">
      <div>
        <div className="text-sm font-semibold">{t("upload.title")}</div>
        <p className="mt-1 text-sm text-muted-foreground">
          {lyricsOnly ? t("upload.descLyrics") : t("upload.descAll")}
        </p>
      </div>
      <div className="rounded-lg border p-3 text-sm">
        <div className="flex items-center justify-between">
          <span className="font-medium">{h.title}</span>
          <Button variant="ghost" size="sm" onClick={() => go("details")}>{t("upload.editDetails")}</Button>
        </div>
        <div className="text-muted-foreground">
          {hymnal(h.hymnalId)} · {h.number != null ? t("upload.numberLabel", { number: hymnNumberText(h) ?? "" }) : t("upload.noNumber")} · {h.author || t("upload.noAuthor")}
        </div>
      </div>
      {changes === undefined ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("upload.checking")}</p>
      ) : changes ? (
        <div className="rounded-lg border p-3 text-sm">
          <div className="font-medium">{t("upload.last", { when: new Date(changes.last.at).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" }) })}</div>
          {changes.same ? (
            <p className="mt-1 flex items-center gap-1.5 text-muted-foreground"><Check className="size-3.5 text-green-600" />{t("upload.noChanges")}</p>
          ) : (
            <>
              <p className="mt-1 text-muted-foreground">{t("upload.changedSince")}</p>
              <ul className="mt-1 list-disc pl-5">
                {changed.map((c) => <li key={c}>{c}</li>)}
              </ul>
            </>
          )}
        </div>
      ) : inExalto ? (
        <p className="text-xs text-muted-foreground">{t("upload.untracked")}</p>
      ) : null}
      {!user ? (
        <Button onClick={() => signIn().catch((e) => toast.error(t("upload.signInFailed"), { description: String(e) }))}>
          <LogIn />{t("upload.signIn")}
        </Button>
      ) : composer && !mine.some((m) => m.id === h.hymnalId) ? (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">{t("upload.composerPickHymnal")}</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => go("details")}>{t("upload.editDetails")}</Button>
            <Button variant="outline" onClick={() => go("hymnals")}>{t("upload.goHymnals")}</Button>
          </div>
        </div>
      ) : !canUpload ? (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">{t("upload.noRole", { email: user.email ?? "" })}</p>
          <Button variant="outline" onClick={refreshRole}>{t("upload.gotRole")}</Button>
        </div>
      ) : (
        <>
          {steps && (
            <div className="flex flex-col gap-2 rounded-lg border p-3">
              {steps.map((s) => (
                <div key={s.label} className="flex items-center gap-2 text-xs">
                  {s.done ? <Check className="size-3.5 text-green-600" /> : <Loader2 className={busy ? "size-3.5 animate-spin" : "size-3.5"} />}
                  <span className="w-36 truncate">{stepLabel(s.label)}</span>
                  <Progress value={s.progress * 100} className="h-1.5 flex-1" />
                </div>
              ))}
            </div>
          )}
          {hasSheets(detail) && (
            <label className="flex items-start gap-2.5 text-sm">
              <Checkbox className="mt-0.5" checked={sheets} disabled={busy} onCheckedChange={(c) => setSheets(c === true)} />
              <span>
                {t("upload.sheets")}
                <span className="block text-xs text-muted-foreground">{t("upload.sheetsHint")}</span>
              </span>
            </label>
          )}
          {canNotify && (
            <label className="flex items-start gap-2.5 text-sm">
              <Switch className="mt-0.5" checked={notifyAll} disabled={busy} onCheckedChange={setNotifyAll} />
              <span>
                {t("upload.notifyAll")}
                <span className="block text-xs text-muted-foreground">{t("upload.notifyAllHint")}</span>
              </span>
            </label>
          )}
          <Button onClick={upload} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <CloudUpload />}{t("upload.button")}
          </Button>
          {!lyricsOnly && (
            <>
              <Button variant="outline" onClick={() => setAttaching(true)} disabled={busy} title={t("attach.openHint")}>
                <Link2 />{t("attach.open")}
              </Button>
              {attaching && <AttachDialog slug={detail.slug} picked={picked} sheets={sheets} onClose={() => setAttaching(false)} />}
            </>
          )}
          <p className="text-xs text-muted-foreground">{t("upload.signedInAs", { email: user.email ?? "" })}</p>
        </>
      )}
    </Card>
  )
}
