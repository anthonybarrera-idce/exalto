import { Check, CloudUpload, FileText, FolderOpen, Link2, Loader2, LogIn, X } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import type { PageId } from "@/App"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useStudio } from "@/hooks/use-studio"
import { studio, type HymnDetail } from "@/lib/studio"
import { useAuth } from "@/hooks/use-auth"
import { firebaseConfigured, usingEmulators } from "@/lib/firebase"
import { useHymnals } from "@/lib/hymnals"
import { existingHymn, hasSheets, numberTakenBy, SHEETS_LABEL, uploadHymn, type UploadStep } from "@/lib/upload"
import { Progress } from "@/components/ui/progress"
import { AttachDialog, Modal } from "@/components/attach-dialog"
import { useLocale } from "@/hooks/use-locale"
import type { StringKey } from "@/lib/i18n"
import { VOICES, type Voice } from "@/lib/notes"
import { hymnNumberText } from "@/lib/hymn-number"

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
  useEffect(() => {
    if (!detail) return
    // Ticked by default: what goes to Exalto (score, practice notes, compressed piano audio) and the readable files.
    // Not: .wav copies of the audio, plain-tone tracks, and the converter's working files.
    setPicked(new Set(detail.files.filter((f) => !/\.wav$|\.mp3$|-tone[.-]|transcription|review\.json/.test(f.name)).map((f) => f.name)))
  }, [detail?.slug])
  if (!detail) return null
  const files = detail.files.filter((f) => f.name.includes("."))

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
          {files.map((f) => (
            <label key={f.name} className="flex items-center gap-3 border-t py-2.5">
              <Checkbox checked={picked.has(f.name)} onCheckedChange={(c) => setPicked((s) => { const n = new Set(s); c ? n.add(f.name) : n.delete(f.name); return n })} />
              <FileText className="size-4 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{f.name}</div>
                <div className="text-xs text-muted-foreground">{describe(f.name)}</div>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">{kb(f.size)}</span>
            </label>
          ))}
          <div className="pt-3">
            <Button variant="outline" disabled={!picked.size} onClick={save}>{t("export.saveTo")}</Button>
          </div>
        </Card>
        <UploadCard detail={detail} picked={picked} go={(p) => (onClose(), go(p))} />
      </div>
    </Modal>
  )
}

function UploadCard({ detail, picked, go }: { detail: HymnDetail; picked: Set<string>; go: (p: PageId) => void }) {
  const { user, canUpload, composer, signIn, refreshRole } = useAuth()
  const mine = useHymnals()
  const { t, rich, hymnal, status, voiceName } = useLocale()
  const stepLabel = (label: string) => {
    const voice = /^Piano · (\w+)$/.exec(label)?.[1]
    if (STEP_KEYS[label]) return t(STEP_KEYS[label])
    return isVoice(voice) ? t("upload.step.voice", { voice: voiceName(voice) }) : label
  }
  const [steps, setSteps] = useState<UploadStep[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [attaching, setAttaching] = useState(false)
  const [sheets, setSheets] = useState(true)
  useEffect(() => setSteps(null), [detail.slug])
  const h = detail.hymn
  const lyricsOnly = detail.review.kind === "lyrics"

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
