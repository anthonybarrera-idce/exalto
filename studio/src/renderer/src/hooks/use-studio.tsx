import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { studio, type HymnDetail, type HymnSummary, type Workflow, type WorkflowView } from "@/lib/studio"

const VIEW_KEY = "studio.workflowView"
const savedView = (): WorkflowView => {
  try {
    return localStorage.getItem(VIEW_KEY) || "all"
  } catch {
    return "all"
  }
}
/** Whether an import shows in a workflow view ("all", "none" = unsorted, or a workflow id). */
export const inView = (h: Pick<HymnSummary, "workflow">, view: WorkflowView) =>
  view === "all" ? true : view === "none" ? !h.workflow : h.workflow === view

type Job = { running: boolean; log: string[]; current?: string; done?: number }
type Ctx = {
  hymns: HymnSummary[]
  slug: string | null
  detail: HymnDetail | null
  select: (slug: string) => void
  refresh: () => Promise<void>
  /** Confirms, then deletes an import and its files; false if cancelled. */
  remove: (slug: string) => Promise<boolean>
  job: Job
  startJob: (o: { inputs: string[]; engine: string; hymnal: string; tempo: number; correct: boolean; workflow: string | null }) => Promise<void>
  /** Confirms, then reads an import again from its saved slides with Claude or Gemini; false if cancelled. */
  reprocess: (slug: string, engine: "claude" | "gemini", correct: boolean) => Promise<boolean>
  /** Named groups of imports; the chosen view filters the sidebar's hymn list, Import and Add notes. */
  workflows: Workflow[]
  view: WorkflowView
  setView: (v: WorkflowView) => void
  /** The imports in the current view. */
  visible: HymnSummary[]
  createWorkflow: (name: string) => Promise<string>
  renameWorkflow: (id: string, name: string) => Promise<void>
  /** Confirms; its hymns become unsorted. False if cancelled. */
  deleteWorkflow: (id: string) => Promise<boolean>
  moveToWorkflow: (slugs: string[], id: string | null) => Promise<void>
}
const StudioContext = createContext<Ctx>(null!)

export function StudioProvider({ children }: { children: ReactNode }) {
  const [hymns, setHymns] = useState<HymnSummary[]>([])
  const [slug, setSlug] = useState<string | null>(null)
  const [detail, setDetail] = useState<HymnDetail | null>(null)
  const [job, setJob] = useState<Job>({ running: false, log: [] })
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [view, setViewState] = useState<WorkflowView>(savedView)
  const setView = useCallback((v: WorkflowView) => {
    setViewState(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {}
  }, [])

  const refresh = useCallback(async () => {
    // (an app window left open across an update may not have workflows yet: then there are none)
    const [list, wfs]: [HymnSummary[], Workflow[]] = await Promise.all([
      studio.listHymns(),
      Promise.resolve().then(() => studio.listWorkflows()).catch(() => []),
    ])
    setWorkflows(wfs)
    setHymns(list)
    setSlug((s) => s ?? list[0]?.slug ?? null)
  }, [])
  useEffect(() => void refresh(), [refresh])

  // A workflow that no longer exists falls back to every import.
  const current: WorkflowView = view === "all" || view === "none" || workflows.some((w) => w.id === view) ? view : "all"
  const visible = useMemo(() => hymns.filter((h) => inView(h, current)), [hymns, current])
  // Keep the open hymn inside the chosen workflow when it has any.
  useEffect(() => {
    if (visible.length && !visible.some((h) => h.slug === slug)) setSlug(visible[0].slug)
  }, [visible, slug])

  const createWorkflow = useCallback(async (name: string) => {
    const id = await studio.createWorkflow(name)
    await refresh()
    return id
  }, [refresh])
  const renameWorkflow = useCallback(async (id: string, name: string) => {
    await studio.renameWorkflow(id, name)
    await refresh()
  }, [refresh])
  const deleteWorkflow = useCallback(async (id: string) => {
    const done = await studio.deleteWorkflow(id)
    if (done) await refresh()
    return done
  }, [refresh])
  const moveToWorkflow = useCallback(async (slugs: string[], id: string | null) => {
    await studio.moveToWorkflow(slugs, id)
    await refresh()
  }, [refresh])
  useEffect(() => {
    if (slug) studio.getHymn(slug).then(setDetail)
  }, [slug, hymns])

  useEffect(() => studio.onLog((line: string) => setJob((j) => ({ ...j, log: [...j.log, line], current: line }))), [])
  useEffect(
    () =>
      studio.onDone((code: number) => {
        setJob((j) => ({ ...j, running: false, done: code }))
        refresh()
      }),
    [refresh],
  )

  const remove = useCallback(
    async (gone: string) => {
      if (!(await studio.deleteHymn(gone))) return false
      setSlug((s) => (s === gone ? null : s))
      setDetail((d) => (d?.slug === gone ? null : d))
      await refresh()
      return true
    },
    [refresh],
  )

  const startJob: Ctx["startJob"] = async (o) => {
    setJob({ running: true, log: [] })
    await studio.convert(o)
  }

  const reprocess: Ctx["reprocess"] = async (target, engine, correct) => {
    const before = job
    setJob({ running: true, log: [] })
    try {
      const started = await studio.reprocessHymn(target, engine, correct)
      if (!started) setJob(before)
      return started
    } catch (e) {
      setJob(before)
      throw e
    }
  }

  return (
    <StudioContext.Provider
      value={{
        hymns, slug, detail, select: setSlug, refresh, remove, job, startJob, reprocess,
        workflows, view: current, setView, visible, createWorkflow, renameWorkflow, deleteWorkflow, moveToWorkflow,
      }}
    >
      {children}
    </StudioContext.Provider>
  )
}
export const useStudio = () => useContext(StudioContext)
