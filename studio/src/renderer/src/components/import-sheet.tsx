import { Link2, Loader2, Upload, X } from "lucide-react"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Modal } from "@/components/attach-dialog"
import { useWorkflowOptions } from "@/components/workflow-bar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { useLocale } from "@/hooks/use-locale"
import { useStudio } from "@/hooks/use-studio"
import { useHymnals } from "@/lib/hymnals"
import { studio } from "@/lib/studio"

/**
 * The Import sheet: opened from the sidebar's Import button, My hymns, the Library, or by dropping files
 * anywhere in the window. The queued files live in the shell (`inputs`) so closing the sheet keeps them,
 * and the options here are kept while the app is open. The sheet stays mounted and only hides.
 */
export function ImportSheet({
  open,
  onClose,
  inputs,
  setInputs,
  onStarted,
}: {
  open: boolean
  onClose: () => void
  inputs: string[]
  setInputs: (f: (cur: string[]) => string[]) => void
  onStarted: () => void
}) {
  const { job, startJob, view, workflows } = useStudio()
  const { t, plural, hymnal: hymnalLabel } = useLocale()
  const workflowOptions = useWorkflowOptions()
  // New imports go into the project being viewed, unless another is picked here.
  const [pickedWorkflow, setPickedWorkflow] = useState<string | null>(null)
  useEffect(() => setPickedWorkflow(null), [view])
  const intoWorkflow = pickedWorkflow ?? (view !== "all" && view !== "none" ? view : "none")
  const [link, setLink] = useState("")
  const [engine, setEngine] = useState("local")
  // A composer's own hymnals, or every hymnal for everyone else; "community" until a composer creates one.
  const hymnalIds = useHymnals().map((h) => h.id)
  const options = hymnalIds.length ? hymnalIds : ["community"]
  const [picked, setHymnal] = useState("community")
  const hymnal = options.includes(picked) ? picked : options[0]
  const [tempo, setTempo] = useState("80")
  const [correct, setCorrect] = useState(true)
  const [dragging, setDragging] = useState(false)

  if (!open) return null

  const add = (items: string[]) => setInputs((cur) => [...new Set([...cur, ...items.filter(Boolean)])])
  const addLink = () => {
    if (!/^https:\/\/(docs|drive)\.google\.com\/(presentation|file)\/d\//.test(link.trim())) {
      toast.error(t("import.badLink"))
      return
    }
    add([link.trim()])
    setLink("")
  }
  const run = async () => {
    try {
      await startJob({ inputs, engine, hymnal, tempo: Number(tempo) || 80, correct, workflow: intoWorkflow === "none" ? null : intoWorkflow })
      setInputs(() => [])
      onStarted()
    } catch (e) {
      toast.error(String(e))
    }
  }

  return (
    <Modal onClose={onClose} className="w-[820px]">
      <div className="flex items-start gap-3 border-b px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{t("import.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("import.sub")}</p>
        </div>
        <Button variant="ghost" size="icon" aria-label={t("shell.close")} title={t("shell.close")} onClick={onClose}>
          <X />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setDragging(false)
            add([...e.dataTransfer.files].map((f) => studio.pathForFile(f)))
          }}
          className={`flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-6 text-center ${dragging ? "border-foreground bg-accent" : "bg-muted/40"}`}
        >
          <Upload className="size-6 text-muted-foreground" />
          <div className="font-medium">{t("import.drop")}</div>
          <div className="text-sm text-muted-foreground">{t("import.dropHelp")}</div>
          <div className="mt-2 flex w-full max-w-2xl gap-2">
            <div className="relative flex-1">
              <Link2 className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-9" placeholder="https://docs.google.com/presentation/d/…" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addLink()} />
            </div>
            <Button variant="outline" onClick={addLink}>
              {t("import.addLink")}
            </Button>
            <Button variant="ghost" onClick={async () => add(await studio.pickDecks())}>
              {t("import.chooseFiles")}
            </Button>
          </div>
        </div>

        {inputs.length > 0 && (
          <div className="mt-4 flex flex-col rounded-lg border">
            {inputs.map((i) => (
              <div key={i} className="flex items-center gap-3 border-t px-4 py-2.5 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{i.split("/").pop()}</div>
                  <div className="truncate text-xs text-muted-foreground">{i.startsWith("http") ? t("import.googleLink") : i.toLowerCase().endsWith(".pdf") ? t("import.pdf") : t("import.slideDeck")}</div>
                </div>
                <Badge variant="secondary">{t("import.ready")}</Badge>
                <Button variant="ghost" size="icon" aria-label={t("import.remove")} onClick={() => setInputs((cur) => cur.filter((x) => x !== i))}>
                  <X />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
          {workflows.length > 0 && (
            <Field label={t("workflows.importInto")} help={t("workflows.importIntoHelp")}>
              <Select value={intoWorkflow} onValueChange={setPickedWorkflow}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {workflowOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field label={t("import.reader")} help={t("import.readerHelp")}>
            <Select value={engine} onValueChange={setEngine}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="local">{t("import.engineLocal")}</SelectItem>
                <SelectItem value="claude">{t("import.engineClaude")}</SelectItem>
                <SelectItem value="gemini">{t("import.engineGemini")}</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("import.hymnal")} help={t("import.hymnalHelp")}>
            <Select value={hymnal} onValueChange={setHymnal}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {options.map((id) => (
                  <SelectItem key={id} value={id}>{hymnalLabel(id)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t("import.tempo")} help={t("import.tempoHelp")}>
            <Input type="number" min={30} max={220} value={tempo} onChange={(e) => setTempo(e.target.value)} />
          </Field>
          <Field label={t("import.correct")} help={t("import.correctHelp")}>
            <div className="flex h-9 items-center gap-2">
              <Switch checked={correct} onCheckedChange={setCorrect} id="correct" />
              <Label htmlFor="correct" className="font-normal">{t("import.correctLabel")}</Label>
            </div>
          </Field>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t px-5 py-3">
        <Button variant="ghost" onClick={onClose}>{t("shell.close")}</Button>
        <Button disabled={!inputs.length || job.running} onClick={run}>
          {job.running ? <Loader2 className="animate-spin" /> : null}
          {job.running ? t("import.converting") : inputs.length ? plural("import.convert", inputs.length) : t("import.convertNone")}
        </Button>
      </div>
    </Modal>
  )
}

function Field({ label, help, children }: { label: string; help: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
      <span className="text-xs text-muted-foreground">{help}</span>
    </div>
  )
}
