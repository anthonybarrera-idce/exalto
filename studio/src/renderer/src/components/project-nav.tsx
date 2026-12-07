import { Check, FolderClosed, Inbox, Layers, Pencil, Plus, Trash2, UserPlus, Users, X } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { ShareDialog } from "@/components/share-dialog"
import { Input } from "@/components/ui/input"
import { useLocale } from "@/hooks/use-locale"
import { useShared } from "@/hooks/use-shared"
import { inView, useStudio } from "@/hooks/use-studio"
import type { WorkflowView } from "@/lib/studio"
import { cn } from "@/lib/utils"

const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "")

/**
 * The sidebar's MY HYMNS group: All, each project ("workflows" in the code), No project, and New project.
 * Picking one shows My hymns filtered to it; it's the same view Add notes and the hymn switcher use.
 * A project shows share, rename and delete on hover. Shared projects carry a people icon; the ones other people
 * shared with this person sit under SHARED WITH ME (they rename and delete nothing there; they leave from Share).
 */
export function ProjectNav({ active, onPick, navClass }: { active: boolean; onPick: () => void; navClass: (active: boolean) => string }) {
  const { t } = useLocale()
  const { hymns, workflows, view, setView, createWorkflow, renameWorkflow, deleteWorkflow } = useStudio()
  const [naming, setNaming] = useState<null | "new" | string>(null)
  const [name, setName] = useState("")
  const shared = useShared()
  const [sharing, setSharing] = useState<string | null>(null)
  const sharingProject = workflows.find((w) => w.id === sharing)
  const theirs = (id: string) => {
    const p = shared.projectOf(id)
    return !!p && p.ownerUid !== shared.uid
  }
  const count = (v: WorkflowView) => hymns.filter((h) => inView(h, v)).length

  const pick = (v: WorkflowView) => {
    setView(v)
    onPick()
  }
  const submit = async () => {
    const n = name.trim()
    if (!n) return
    try {
      if (naming === "new") {
        pick(await createWorkflow(n))
        toast.success(t("workflows.created", { name: n }))
      } else if (naming) {
        await renameWorkflow(naming, n)
      }
      setNaming(null)
    } catch (e) {
      toast.error(t("workflows.failed", { error: errText(e) }))
    }
  }
  const remove = async (id: string, n: string) => {
    try {
      if (await deleteWorkflow(id)) {
        setView("all")
        toast.success(t("workflows.deleted", { name: n }))
      }
    } catch (e) {
      toast.error(t("workflows.failed", { error: errText(e) }))
    }
  }

  const field = (
    <form
      key="naming"
      className="flex items-center gap-0.5 pl-1"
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
        className="h-7 min-w-0 flex-1 text-xs"
      />
      <IconButton label={naming === "new" ? t("workflows.create") : t("workflows.save")} disabled={!name.trim()} type="submit">
        <Check />
      </IconButton>
      <IconButton label={t("workflows.cancel")} onClick={() => setNaming(null)}>
        <X />
      </IconButton>
    </form>
  )

  const item = (v: WorkflowView, label: string, Icon: typeof Layers, project?: { id: string; name: string }) => {
    if (project && naming === project.id) return field
    const on = active && view === v
    return (
      <div key={v} className="group relative">
        <button onClick={() => pick(v)} className={cn(navClass(on), "w-full pr-2")} title={label}>
          <Icon className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
          <span className={cn("text-xs tabular-nums text-muted-foreground", project && "group-hover:invisible")}>{count(v)}</span>
        </button>
        {project && (
          <span className="absolute right-1 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded-md bg-sidebar-accent pl-1.5 shadow-[-8px_0_8px_-2px_var(--sidebar-accent)] group-hover:flex" aria-label={t("shell.projectActions")}>
            {shared.available && (
              <IconButton label={t("share.open", { name: project.name })} onClick={() => setSharing(project.id)}>
                <UserPlus />
              </IconButton>
            )}
            {!theirs(project.id) && (
              <IconButton label={t("workflows.rename", { name: project.name })} onClick={() => (setNaming(project.id), setName(project.name))}>
                <Pencil />
              </IconButton>
            )}
            {!shared.projectOf(project.id) && (
              <IconButton label={t("workflows.delete", { name: project.name })} onClick={() => remove(project.id, project.name)}>
                <Trash2 />
              </IconButton>
            )}
          </span>
        )}
      </div>
    )
  }

  return (
    <>
      {item("all", t("workflows.allPlain"), Layers)}
      {workflows.filter((w) => !theirs(w.id)).map((w) => item(w.id, w.name, shared.projectOf(w.id) ? Users : FolderClosed, w))}
      {workflows.length > 0 && item("none", t("workflows.unsortedPlain"), Inbox)}
      {naming === "new" ? (
        field
      ) : (
        <button onClick={() => (setNaming("new"), setName(""))} className={cn(navClass(false), "text-muted-foreground")}>
          <Plus className="size-4" />
          {t("workflows.new")}
        </button>
      )}
      {workflows.some((w) => theirs(w.id)) && (
        <>
          <div className="h-3" />
          <div className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground">{t("share.sharedWithMe")}</div>
          {workflows.filter((w) => theirs(w.id)).map((w) => item(w.id, w.name, Users, w))}
        </>
      )}
      {sharingProject && <ShareDialog workflow={sharingProject} onClose={() => setSharing(null)} />}
    </>
  )
}

function IconButton({ label, children, ...props }: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground hover:shadow-sm disabled:opacity-40 [&_svg]:size-3.5"
      {...props}
    >
      {children}
    </button>
  )
}
