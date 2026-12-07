import { Check, Pencil, Plus, Trash2, UserPlus, X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { ShareDialog } from "@/components/share-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLocale } from "@/hooks/use-locale"
import { useShared } from "@/hooks/use-shared"
import { inView, useStudio } from "@/hooks/use-studio"
import type { HymnSummary, WorkflowView } from "@/lib/studio"
import { cn } from "@/lib/utils"

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")

/**
 * Projects ("workflows" in the code): pick which group of imports to see (All, one project, No project), and create, rename or delete them.
 * The choice is shared with the sidebar's hymn list and the other pages that use this bar.
 * only: which imports to count (Add notes counts the ones with a score).
 */
export function WorkflowBar({ only }: { only?: (h: HymnSummary) => boolean }) {
  const { t } = useLocale()
  const { hymns, workflows, view, setView, createWorkflow, renameWorkflow, deleteWorkflow } = useStudio()
  const [naming, setNaming] = useState<null | "new" | string>(null)
  const [name, setName] = useState("")
  const counted = only ? hymns.filter(only) : hymns
  const count = (v: WorkflowView) => counted.filter((h) => inView(h, v)).length
  const active = workflows.find((w) => w.id === view)
  const shared = useShared()
  const [sharing, setSharing] = useState(false)
  const sharedProject = active ? shared.projectOf(active.id) : undefined
  const theirs = !!sharedProject && sharedProject.ownerUid !== shared.uid

  const startNaming = (target: "new" | string, initial = "") => {
    setNaming(target)
    setName(initial)
  }
  const submit = async () => {
    const n = name.trim()
    if (!n) return
    try {
      if (naming === "new") {
        const id = await createWorkflow(n)
        setView(id)
        toast.success(t("workflows.created", { name: n }))
      } else if (naming) {
        await renameWorkflow(naming, n)
      }
      setNaming(null)
    } catch (e) {
      toast.error(t("workflows.failed", { error: errText(e) }))
    }
  }
  const remove = async () => {
    if (!active) return
    try {
      if (await deleteWorkflow(active.id)) {
        setView("all")
        toast.success(t("workflows.deleted", { name: active.name }))
      }
    } catch (e) {
      toast.error(t("workflows.failed", { error: errText(e) }))
    }
  }

  const chip = (v: WorkflowView, label: string) =>
    naming === v ? null : (
      <button
        key={v}
        onClick={() => setView(v)}
        aria-pressed={view === v}
        className={cn(
          "h-7 max-w-56 truncate rounded-full border px-3 text-xs font-medium",
          view === v ? "border-foreground bg-foreground text-background" : "bg-background text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        {label}
      </button>
    )
  const nameField = (
    <form
      key="naming"
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Input
        autoFocus
        value={name}
        maxLength={60}
        placeholder={t("workflows.namePlaceholder")}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setNaming(null)}
        className="h-7 w-48 text-xs"
      />
      <Button type="submit" size="icon" variant="ghost" className="size-7" disabled={!name.trim()} aria-label={naming === "new" ? t("workflows.create") : t("workflows.save")} title={naming === "new" ? t("workflows.create") : t("workflows.save")}>
        <Check />
      </Button>
      <Button type="button" size="icon" variant="ghost" className="size-7" aria-label={t("workflows.cancel")} title={t("workflows.cancel")} onClick={() => setNaming(null)}>
        <X />
      </Button>
    </form>
  )

  return (
    <div className="mb-4 flex flex-wrap items-center gap-1.5" title={t("workflows.help")}>
      <span className="mr-1 text-xs font-medium text-muted-foreground">{t("workflows.label")}</span>
      {chip("all", t("workflows.all", { count: count("all") }))}
      {workflows.map((w) => (naming === w.id ? nameField : chip(w.id, t("workflows.count", { name: w.name, count: count(w.id) }))))}
      {workflows.length > 0 && chip("none", t("workflows.unsorted", { count: count("none") }))}
      {naming === "new" ? (
        nameField
      ) : (
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => startNaming("new")}>
          <Plus />
          {t("workflows.new")}
        </Button>
      )}
      {active && naming !== active.id && (
        <span className="ml-auto flex items-center">
          {shared.available && (
            <Button variant="ghost" size="icon" className="size-7" aria-label={t("share.open", { name: active.name })} title={t("share.open", { name: active.name })} onClick={() => setSharing(true)}>
              <UserPlus />
            </Button>
          )}
          {!theirs && (
            <Button variant="ghost" size="icon" className="size-7" aria-label={t("workflows.rename", { name: active.name })} title={t("workflows.rename", { name: active.name })} onClick={() => startNaming(active.id, active.name)}>
              <Pencil />
            </Button>
          )}
          {!sharedProject && (
            <Button variant="ghost" size="icon" className="size-7" aria-label={t("workflows.delete", { name: active.name })} title={t("workflows.delete", { name: active.name })} onClick={remove}>
              <Trash2 />
            </Button>
          )}
        </span>
      )}
      {sharing && active && <ShareDialog workflow={active} onClose={() => setSharing(false)} />}
    </div>
  )
}

/** The workflow names for a select: unsorted (value "none") plus each workflow. */
export function useWorkflowOptions() {
  const { t } = useLocale()
  const { workflows } = useStudio()
  return [...workflows.map((w) => ({ value: w.id, label: w.name })), { value: "none", label: t("workflows.unsortedPlain") }]
}
