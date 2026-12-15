import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { useAuth } from "@/hooks/use-auth"
import { useLocale } from "@/hooks/use-locale"
import { useStudio } from "@/hooks/use-studio"
import {
  acquireLock,
  ConflictError,
  createProject,
  deleteProject,
  deleteRemoteHymn,
  invite as inviteMember,
  listPeople,
  type StudioPerson,
  LockedError,
  meOf,
  newProjectId,
  pullHymn,
  pushHymn,
  releaseLock,
  removeMember as removeProjectMember,
  renameProject,
  watchHymns,
  watchProjects,
  type RemoteHymn,
  type SharedProject,
} from "@/lib/shared"
import { asMap, decide, lockedBy, type Tracked } from "@/lib/share-sync"
import { rawStudio, setStudioGuard, toReview, type GuardedCall, type HymnSummary, type Workflow } from "@/lib/studio"

type ShareState = Awaited<ReturnType<typeof rawStudio.shareState>>
export type SyncStatus = "synced" | "pushing" | "pulling" | "conflict" | "locked" | "error"
/** A hymn the person must choose a version of. `local`: this computer has a different hymn with the same name outside the project. */
export type Conflict = { slug: string; workflowId: string; projectId: string; title: string; by: string; local: boolean }
/** What a hymn in a shared project looks like from here. */
export type SharedHymn = { project: SharedProject; workflowId: string; remote: RemoteHymn | undefined; status: SyncStatus | undefined; lockedBy: string | null; owner: boolean }

type Ctx = {
  /** Signed in with Studio access: sharing can be used. */
  available: boolean
  uid: string | null
  /** The shared project behind a local project, if it is shared. */
  projectOf: (workflowId: string) => SharedProject | undefined
  /** Set for a hymn that is in a shared project. */
  hymn: (slug: string | null | undefined) => SharedHymn | undefined
  conflicts: Conflict[]
  progress: { done: number; total: number } | null
  online: boolean
  share: (workflow: Workflow) => Promise<void>
  invite: (workflowId: string, who: string | { uid: string }) => Promise<{ name: string; already: boolean }>
  /** People who can open Hymn Studio, to pick from when adding someone. */
  people: () => Promise<StudioPerson[]>
  removeMember: (workflowId: string, uid: string) => Promise<void>
  stopSharing: (workflowId: string) => Promise<void>
  leave: (workflowId: string) => Promise<void>
  resolve: (c: Conflict, keep: "mine" | "theirs") => void
  takeOver: (slug: string) => Promise<void>
  syncNow: () => void
}
const SharedContext = createContext<Ctx>(null!)

const ACTIVE_MS = 5 * 60 * 1000
const RENEW_MS = 3 * 60 * 1000
const EDITS: GuardedCall[] = ["saveLyrics", "markLyricsReviewed", "markNotesReviewed", "saveDetails", "saveSyllables", "saveEdits", "reprocessHymn"]
const errText = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, "").slice(0, 200)

/**
 * Keeps shared projects in sync (lib/shared.ts has the Firebase side, main/share.ts the files).
 * Every change on either side ends in one of a few steps per hymn (lib/share-sync.ts `decide`): upload, download,
 * or ask the person when both changed. The hymn that is open is locked for editing while the person is active.
 */
export function SharedProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale()
  const { user, access } = useAuth()
  const { hymns, workflows, refresh, slug: openSlug, job } = useStudio()
  const available = access === "allowed" && !!user
  const uid = available ? user!.uid : null

  const [projects, setProjects] = useState<{ list: SharedProject[]; live: boolean }>({ list: [], live: false })
  const [remote, setRemote] = useState<Record<string, { hymns: Record<string, RemoteHymn>; live: boolean }>>({})
  const [state, setState] = useState<ShareState>({ projects: {}, hymns: {} })
  const [status, setStatus] = useState<Record<string, SyncStatus>>({})
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  const [progress, setProgress] = useState<Ctx["progress"]>(null)
  const [, setTick] = useState(0) // redraws once a minute, so a lock that ran out stops showing

  // ---- what the server has
  useEffect(() => {
    setProjects({ list: [], live: false })
    if (!uid) return
    return watchProjects(uid, (list, live) => setProjects({ list, live }), () => setProjects((p) => ({ ...p, live: false })))
  }, [uid])
  const projectIds = projects.list.map((p) => p.id).sort().join(",")
  useEffect(() => {
    if (!uid || !projectIds) return void setRemote({})
    const ids = projectIds.split(",")
    setRemote((cur) => Object.fromEntries(Object.entries(cur).filter(([id]) => ids.includes(id))))
    const stops = ids.map((id) =>
      watchHymns(
        id,
        (h, live) => setRemote((cur) => ({ ...cur, [id]: { hymns: h, live } })),
        () => setRemote((cur) => ({ ...cur, [id]: { hymns: cur[id]?.hymns ?? {}, live: false } })),
      ),
    )
    return () => stops.forEach((stop) => stop())
  }, [uid, projectIds])
  useEffect(() => {
    rawStudio.shareState().then(setState, () => {})
    const timer = setInterval(() => setTick((n) => n + 1), 60_000)
    return () => clearInterval(timer)
  }, [])

  // The latest of everything, for the sync loop and the save guard (which run outside React's render).
  const latest = useRef({ uid, user, projects, remote, state, hymns, workflows, openSlug, running: job.running, t })
  latest.current = { uid, user, projects, remote, state, hymns, workflows, openSlug, running: job.running, t }
  const choices = useRef(new Map<string, "mine" | "theirs">())
  const creating = useRef(new Set<string>())
  const failed = useRef(new Map<string, string>())

  /** Which shared project a hymn belongs to on this computer: the one it was synced with, else the project it sits in. */
  const placeOf = useCallback((slug: string) => {
    const L = latest.current
    const tracked = L.state.hymns[slug]
    const local = L.hymns.find((h) => h.slug === slug)
    const entry = Object.entries(L.state.projects).find(([wid, link]) => (tracked ? link.projectId === tracked.projectId : wid === local?.workflow))
    if (!entry) return undefined
    const project = L.projects.list.find((p) => p.id === entry[1].projectId)
    return project ? { workflowId: entry[0], project } : undefined
  }, [])

  // ---- one sync at a time
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const exclusive = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.current.then(fn)
    chain.current = run.catch(() => {})
    return run
  }, [])

  const syncOnce = useCallback(async () => {
    const L = latest.current
    if (!L.uid || !L.user || !L.projects.live || L.running) return
    const me = meOf(L.user)
    const t = L.t
    let st = await rawStudio.shareState()
    let touched = false

    // Projects shared with this person that this computer doesn't have yet.
    const linked = new Set(Object.values(st.projects).map((p) => p.projectId))
    for (const p of L.projects.list) {
      if (linked.has(p.id)) {
        creating.current.delete(p.id)
        continue
      }
      const id = await rawStudio.createWorkflow(p.name || "Project")
      await rawStudio.shareLink(id, { projectId: p.id, name: p.name })
      if (p.ownerUid !== me.uid) toast.info(t("share.joined", { name: p.name }))
      touched = true
    }
    // Projects no longer shared with this person: the hymns stay, as an ordinary local project.
    const known = new Set(L.workflows.map((w) => w.id))
    for (const [wid, link] of Object.entries(st.projects)) {
      const gone = !L.projects.list.some((p) => p.id === link.projectId) && !creating.current.has(link.projectId)
      if (!gone && (known.has(wid) || touched)) continue
      await rawStudio.shareLink(wid, null)
      for (const [slug, tr] of Object.entries(st.hymns)) if (tr.projectId === link.projectId) await rawStudio.shareTrack(slug, null)
      if (gone) toast.info(t("share.ended", { name: link.name }))
      touched = true
    }
    // Names: the owner's rename goes out, everyone else's project follows the shared name.
    for (const [wid, link] of Object.entries(st.projects)) {
      const p = L.projects.list.find((x) => x.id === link.projectId)
      const wf = L.workflows.find((w) => w.id === wid)
      if (!p || !wf || touched) continue
      if (p.ownerUid === me.uid && wf.name !== link.name) {
        await renameProject(p.id, wf.name, me)
        await rawStudio.shareLink(wid, { projectId: p.id, name: wf.name })
      } else if (p.name && p.name !== wf.name) {
        await rawStudio.renameWorkflow(wid, p.name)
        await rawStudio.shareLink(wid, { projectId: p.id, name: p.name })
        touched = true
      } else if (link.name !== wf.name) {
        await rawStudio.shareLink(wid, { projectId: p.id, name: wf.name })
      }
    }
    if (touched) {
      setState(await rawStudio.shareState())
      await refresh() // the new list starts the next round
      return
    }

    // Hymns.
    type Step = { slug: string; wid: string; p: SharedProject; d: ReturnType<typeof decide>; r: RemoteHymn | undefined; local: HymnSummary | undefined; tracked: Tracked | undefined }
    const steps: Step[] = []
    const nextStatus: Record<string, SyncStatus> = {}
    const nextConflicts: Conflict[] = []
    for (const [wid, link] of Object.entries(st.projects)) {
      const p = L.projects.list.find((x) => x.id === link.projectId)
      const rem = L.remote[link.projectId]
      if (!p || !rem?.live) continue
      const slugs = new Set([
        ...L.hymns.filter((h) => h.workflow === wid).map((h) => h.slug),
        ...Object.entries(st.hymns).filter(([, tr]) => tr.projectId === p.id).map(([s]) => s),
        ...Object.keys(rem.hymns),
      ])
      for (const slug of slugs) {
        const local = L.hymns.find((h) => h.slug === slug)
        const tracked = st.hymns[slug]?.projectId === p.id ? st.hymns[slug] : undefined
        const r = rem.hymns[slug]
        // A hymn already synced with another shared project stays with that one.
        if (st.hymns[slug] && !tracked) continue
        let files = null
        try {
          files = local ? await rawStudio.shareManifest(slug) : null
        } catch {
          if (local?.workflow === wid && failed.current.get(slug) !== "name") {
            failed.current.set(slug, "name")
            toast.error(t("share.badName", { title: local.title }))
          }
          nextStatus[slug] = "error"
          continue
        }
        let d = decide({ local: files, inProject: local?.workflow === wid, tracked, remote: r, owner: p.ownerUid === me.uid })
        if (d === "conflict") {
          const choice = choices.current.get(slug)
          if (choice === "mine") d = "push"
          else if (choice === "theirs") d = "pull"
          else {
            nextStatus[slug] = "conflict"
            nextConflicts.push({ slug, workflowId: wid, projectId: p.id, title: local?.title ?? r?.title ?? slug, by: r?.updatedByName ?? "", local: local?.workflow !== wid && !tracked })
            continue
          }
        }
        if (d === "synced") nextStatus[slug] = "synced"
        else if (d !== "wait") steps.push({ slug, wid, p, d, r, local, tracked })
      }
    }
    setConflicts(nextConflicts)
    setStatus(nextStatus)

    const transfers = steps.filter((s) => s.d === "push" || s.d === "pull").length
    let done = 0
    let changedDisk = false
    for (const s of steps) {
      const mark = (v: SyncStatus) => setStatus((cur) => ({ ...cur, [s.slug]: v }))
      try {
        if (s.d === "push") {
          const holder = lockedBy(s.r?.lock, me.uid)
          if (holder) {
            mark("locked")
            continue
          }
          if (!s.local) continue
          setProgress({ done, total: transfers })
          mark("pushing")
          if (s.local.workflow !== s.wid) await rawStudio.moveToWorkflow([s.slug], s.wid)
          await pushHymn({
            projectId: s.p.id, slug: s.slug, me,
            baseRev: s.r?.rev ?? 0,
            keepLock: latest.current.openSlug === s.slug,
            title: s.local.title, kind: s.local.kind === "lyrics" ? "lyrics" : "score", toReview: toReview(s.local),
          })
          choices.current.delete(s.slug)
          done++
          mark("synced")
        } else if (s.d === "pull" && s.r) {
          setProgress({ done, total: transfers })
          mark("pulling")
          await pullHymn({ projectId: s.p.id, workflowId: s.wid, hymn: s.r, replace: !!s.local && choices.current.get(s.slug) === "theirs", idToken: await L.user.getIdToken() })
          choices.current.delete(s.slug)
          done++
          changedDisk = true
          mark("synced")
        } else if (s.d === "adopt" && s.r) {
          await rawStudio.shareTrack(s.slug, { projectId: s.p.id, rev: s.r.rev, files: asMap(s.r.files) })
          if (s.local?.workflow !== s.wid) await rawStudio.moveToWorkflow([s.slug], s.wid)
          changedDisk = true
        } else if (s.d === "removed") {
          await rawStudio.shareTrack(s.slug, null)
          await rawStudio.moveToWorkflow([s.slug], null)
          changedDisk = true
        } else if (s.d === "unshare") {
          await deleteRemoteHymn(s.p.id, s.slug)
          await rawStudio.shareTrack(s.slug, null)
        } else if (s.d === "reassign") {
          await rawStudio.moveToWorkflow([s.slug], s.wid)
          changedDisk = true
        } else if (s.d === "forget") {
          await rawStudio.shareTrack(s.slug, null)
        }
        failed.current.delete(s.slug)
      } catch (e) {
        if (e instanceof LockedError) mark("locked")
        else if (e instanceof ConflictError) mark("conflict") // the next round (the new version is on its way) asks the person
        else {
          mark("error")
          const text = errText(e)
          if (failed.current.get(s.slug) !== text) {
            failed.current.set(s.slug, text)
            toast.error(t("share.syncFailed", { title: s.local?.title ?? s.r?.title ?? s.slug, error: text }))
          }
        }
      }
    }
    setProgress(null)
    if (steps.length) setState(await rawStudio.shareState())
    if (changedDisk) await refresh()
  }, [refresh])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const syncSoon = useCallback(
    (ms = 1500) => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void exclusive(syncOnce).catch((e) => console.warn("share sync", e)), ms)
    },
    [exclusive, syncOnce],
  )
  // Anything that changes on either side starts a round: a save here (the hymn list reloads), a version or lock there.
  useEffect(() => {
    if (uid && projects.live) syncSoon()
  }, [uid, projects, remote, hymns, workflows, job.running, syncSoon])
  // …and once a minute anyway, so an upload that waited for someone's lock goes out when the lock runs out.
  useEffect(() => {
    if (!uid) return
    const every = setInterval(() => latest.current.projects.list.length && syncSoon(0), 60_000)
    return () => clearInterval(every)
  }, [uid, syncSoon])
  // A downloaded hymn's audio finished rendering: show its new files.
  useEffect(() => rawStudio.onShareAudio?.(() => void refresh()), [refresh])

  // ---- "being edited": lock the open hymn while the person is active on it
  const lastActive = useRef(0)
  const checkLock = useRef<(() => void) | null>(null)
  useEffect(() => {
    // Clicks and typing anywhere in the window count as working (a hymn merely left open at launch isn't locked).
    const onInput = () => {
      const idle = Date.now() - lastActive.current > 30_000
      lastActive.current = Date.now()
      if (idle) checkLock.current?.()
    }
    window.addEventListener("keydown", onInput, true)
    window.addEventListener("pointerdown", onInput, true)
    return () => {
      window.removeEventListener("keydown", onInput, true)
      window.removeEventListener("pointerdown", onInput, true)
    }
  }, [])
  const openPlace = openSlug ? placeOf(openSlug) : undefined
  const openProjectId = openPlace?.project.id
  useEffect(() => {
    if (!uid || !user || !openSlug || !openProjectId) return
    const me = meOf(user)
    const slug = openSlug
    let busy = false
    const check = async () => {
      const r = latest.current.remote[openProjectId]?.hymns[slug]
      if (!r || r.rev < 1 || busy || lockedBy(r.lock, me.uid)) return
      const mine = r.lock?.uid === me.uid
      const active = Date.now() - lastActive.current < ACTIVE_MS
      busy = true
      try {
        if (active && (!mine || Date.now() - r.lock!.at > RENEW_MS)) await acquireLock(openProjectId, slug, me)
        else if (!active && mine) await releaseLock(openProjectId, slug, me)
      } catch {
        // offline: the lock simply isn't taken; saving still checks the version
      } finally {
        busy = false
      }
    }
    checkLock.current = () => void check()
    void check() // (the click that opened it just counted as activity)
    const every = setInterval(check, 60_000)
    return () => {
      checkLock.current = null
      clearInterval(every)
      if (latest.current.remote[openProjectId]?.hymns[slug]?.lock?.uid === me.uid) releaseLock(openProjectId, slug, me).catch(() => {})
    }
  }, [uid, user, openSlug, openProjectId])

  // ---- saves are checked first (lib/studio.ts): nothing is written over a hymn someone else has open
  useEffect(() => {
    setStudioGuard((call, args) => {
      const L = latest.current
      const stop = (message: string) => {
        toast.error(message, { id: "share-guard" })
        throw new Error(message)
      }
      const ownerOf = (slug: string) => {
        const place = placeOf(slug)
        return place ? place.project.ownerUid === L.uid : true
      }
      if (EDITS.includes(call)) {
        const slug = String(args[0])
        const place = placeOf(slug)
        const holder = place && L.uid ? lockedBy(L.remote[place.project.id]?.hymns[slug]?.lock, L.uid) : null
        if (holder) stop(L.t("share.lockedSave", { name: holder, title: L.hymns.find((h) => h.slug === slug)?.title ?? slug }))
      } else if (call === "deleteHymn") {
        if (!ownerOf(String(args[0]))) stop(L.t("share.ownerOnlyRemove"))
      } else if (call === "moveToWorkflow") {
        const to = args[1] as string | null
        const moved = (args[0] as string[]).filter((slug) => {
          const place = placeOf(slug)
          return place && place.workflowId !== to
        })
        if (moved.some((slug) => !ownerOf(slug))) stop(L.t("share.ownerOnlyRemove"))
      } else if (call === "renameWorkflow") {
        const link = L.state.projects[String(args[0])]
        const p = link && L.projects.list.find((x) => x.id === link.projectId)
        if (p && p.ownerUid !== L.uid) stop(L.t("share.ownerOnlyRename"))
      } else if (call === "deleteWorkflow") {
        if (L.state.projects[String(args[0])]) stop(L.t("share.stopFirst"))
      }
    })
    return () => setStudioGuard(null)
  }, [placeOf])

  // ---- actions
  const need = () => {
    const L = latest.current
    if (!L.user || !L.uid) throw new Error(L.t("share.signIn"))
    return meOf(L.user)
  }
  const projectIdOf = (workflowId: string) => {
    const id = latest.current.state.projects[workflowId]?.projectId
    if (!id) throw new Error("This project isn't shared")
    return id
  }
  /** Forget a shared project on this computer; its hymns stay as a local project. */
  const unlink = async (workflowId: string, projectId: string) => {
    await rawStudio.shareLink(workflowId, null)
    const st = await rawStudio.shareState()
    for (const [slug, tr] of Object.entries(st.hymns)) if (tr.projectId === projectId) await rawStudio.shareTrack(slug, null)
    setState(await rawStudio.shareState())
    setConflicts((c) => c.filter((x) => x.projectId !== projectId))
  }

  const value = useMemo<Ctx>(() => {
    const projectOf: Ctx["projectOf"] = (workflowId) => {
      const link = state.projects[workflowId]
      return link ? projects.list.find((p) => p.id === link.projectId) : undefined
    }
    return {
      available,
      uid,
      online: projects.live,
      projectOf,
      hymn: (slug) => {
        if (!slug || !uid) return undefined
        const place = placeOf(slug)
        if (!place) return undefined
        const r = remote[place.project.id]?.hymns[slug]
        return { ...place, remote: r, status: status[slug], lockedBy: lockedBy(r?.lock, uid), owner: place.project.ownerUid === uid }
      },
      conflicts,
      progress,
      share: (workflow) =>
        exclusive(async () => {
          const me = need()
          const id = newProjectId()
          creating.current.add(id)
          await rawStudio.shareLink(workflow.id, { projectId: id, name: workflow.name })
          try {
            await createProject(id, workflow.name, me)
          } catch (e) {
            creating.current.delete(id)
            await rawStudio.shareLink(workflow.id, null)
            throw e
          }
          setState(await rawStudio.shareState())
        }),
      invite: async (workflowId, who) => {
        need()
        const r = await inviteMember(projectIdOf(workflowId), who)
        return { name: r.handle ? `${r.name} (@${r.handle})` : r.name, already: r.already }
      },
      people: async () => {
        need()
        return listPeople()
      },
      removeMember: async (workflowId, member) => {
        need()
        await removeProjectMember(projectIdOf(workflowId), member)
      },
      stopSharing: (workflowId) =>
        exclusive(async () => {
          need()
          const id = projectIdOf(workflowId)
          await deleteProject(id)
          await unlink(workflowId, id)
        }),
      leave: (workflowId) =>
        exclusive(async () => {
          need()
          const id = projectIdOf(workflowId)
          await removeProjectMember(id)
          await unlink(workflowId, id)
        }),
      resolve: (c, keep) => {
        choices.current.set(c.slug, keep)
        setConflicts((list) => list.filter((x) => x.slug !== c.slug))
        syncSoon(0)
      },
      takeOver: async (slug) => {
        const me = need()
        const place = placeOf(slug)
        if (place) await acquireLock(place.project.id, slug, me, true)
      },
      syncNow: () => syncSoon(0),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [available, uid, projects, remote, state, status, conflicts, progress, hymns, workflows, exclusive, syncSoon, placeOf])

  return <SharedContext.Provider value={value}>{children}</SharedContext.Provider>
}
export const useShared = () => useContext(SharedContext)
