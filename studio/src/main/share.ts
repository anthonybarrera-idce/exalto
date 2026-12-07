/**
 * Shared projects, the part that touches the disk. The renderer talks to Firebase (lib/shared.ts, hooks/use-shared.tsx)
 * and asks this module to list a hymn's working files, hand over their bytes for upload, and download a newer
 * version into the hymn's folder.
 *
 * What syncs: the hymn's own working files (notes, lyrics, review state, MusicXML, practice.json, compressed audio)
 * and its score pages. Not the .wav tracks (about 40 MB a hymn): each Studio renders those again from the score.
 *
 * shared.json, next to workflows.json, remembers which local projects are shared and, for each hymn, the version
 * this computer last had in sync, so a later change on either side can be told apart.
 */
import { createHash, randomBytes } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { basename, extname, join } from "node:path"
import type { ChildProcess } from "node:child_process"
import { ipcMain, shell } from "electron"

export type SharedFile = { name: string; size: number; sha1: string }
/** projects: local project (workflow) id → the shared project it mirrors, and the name last seen on both sides. */
export type ShareState = {
  projects: Record<string, { projectId: string; name: string }>
  hymns: Record<string, { projectId: string; rev: number; files: Record<string, string> }>
}

const TOP = new Set([".json", ".txt", ".musicxml", ".mid", ".m4a", ".mp3"])
const PAGE = new Set([".png", ".jpg", ".jpeg", ".webp"])
const NAME = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,150}$/
const SLUG = /^[a-z0-9][a-z0-9_-]{0,119}$/
/** A file that syncs, by its path inside the hymn's folder: "x.json" or "pages/page1.png". */
export function syncable(rel: string) {
  const parts = rel.split("/")
  const file = parts[parts.length - 1]
  if (!NAME.test(file)) return false
  const ext = extname(file).toLowerCase()
  if (parts.length === 1) return TOP.has(ext)
  return parts.length === 2 && parts[0] === "pages" && PAGE.has(ext)
}

type Deps = {
  outDir: string
  runCli: (args: string[]) => ChildProcess
  converterReady: () => boolean
  /** Put a hymn into a local project (workflows.json). */
  assign: (slug: string, workflowId: string) => Promise<unknown>
  notify: (channel: string, value: unknown) => void
}

export function registerShare({ outDir, runCli, converterReady, assign, notify }: Deps) {
  const stateFile = () => join(outDir, "shared.json")
  const hymnDir = (slug: unknown) => {
    if (typeof slug !== "string" || !SLUG.test(slug)) throw new Error("Not a hymn that can be shared")
    return join(outDir, slug)
  }
  const fileIn = (dir: string, rel: unknown) => {
    if (typeof rel !== "string" || !syncable(rel)) throw new Error("Not a shared file")
    return join(dir, ...rel.split("/"))
  }

  async function readState(): Promise<ShareState> {
    try {
      const raw = JSON.parse(await readFile(stateFile(), "utf8"))
      return { projects: raw?.projects ?? {}, hymns: raw?.hymns ?? {} }
    } catch {
      return { projects: {}, hymns: {} }
    }
  }
  // One edit at a time (same reason as workflows.json).
  let queue: Promise<unknown> = Promise.resolve()
  function editState(fn: (s: ShareState) => void): Promise<ShareState> {
    const run = queue.then(async () => {
      const s = await readState()
      fn(s)
      await mkdir(outDir, { recursive: true })
      await writeFile(stateFile(), JSON.stringify(s, null, 2))
      return s
    })
    queue = run.catch(() => {})
    return run
  }

  // sha1 of each file, remembered by size and modified time so an unchanged hymn isn't read again on every sync.
  const hashes = new Map<string, { size: number; mtimeMs: number; sha1: string }>()
  async function describe(path: string, name: string): Promise<SharedFile> {
    const st = await stat(path)
    const seen = hashes.get(path)
    if (seen && seen.size === st.size && seen.mtimeMs === st.mtimeMs) return { name, size: st.size, sha1: seen.sha1 }
    const sha1 = createHash("sha1").update(await readFile(path)).digest("hex")
    hashes.set(path, { size: st.size, mtimeMs: st.mtimeMs, sha1 })
    return { name, size: st.size, sha1 }
  }
  async function manifest(dir: string): Promise<SharedFile[]> {
    const out: SharedFile[] = []
    for (const f of await readdir(dir, { withFileTypes: true })) {
      if (f.isFile() && syncable(f.name)) out.push(await describe(join(dir, f.name), f.name))
    }
    const pages = join(dir, "pages")
    if (existsSync(pages)) {
      for (const f of await readdir(pages, { withFileTypes: true })) {
        if (f.isFile() && syncable(`pages/${f.name}`)) out.push(await describe(join(pages, f.name), `pages/${f.name}`))
      }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  // The .wav tracks are made again after a download, one hymn at a time, in the background.
  const renderQueue: string[] = []
  let rendering = false
  function renderAudio(slug: string) {
    if (!converterReady() || renderQueue.includes(slug)) return
    renderQueue.push(slug)
    if (rendering) return
    rendering = true
    const next = () => {
      const s = renderQueue.shift()
      if (!s) return void (rendering = false)
      const dir = join(outDir, s)
      if (!existsSync(join(dir, `${s}.musicxml`))) return next()
      const p = runCli(["audio", "--dir", dir])
      p.on("error", () => next())
      p.on("close", () => {
        notify("share:audio", s)
        next()
      })
    }
    next()
  }

  ipcMain.handle("share:state", () => readState())
  ipcMain.handle("share:link", async (_e, workflowId: string, link: { projectId: string; name: string } | null) => {
    await editState((s) => {
      if (link) s.projects[workflowId] = { projectId: String(link.projectId), name: String(link.name) }
      else delete s.projects[workflowId]
    })
    return true
  })
  ipcMain.handle("share:track", async (_e, slug: string, entry: ShareState["hymns"][string] | null) => {
    hymnDir(slug)
    await editState((s) => {
      if (entry) s.hymns[slug] = { projectId: String(entry.projectId), rev: Number(entry.rev), files: entry.files ?? {} }
      else delete s.hymns[slug]
    })
    return true
  })
  /** The hymn's shareable files, or null when there is no such import on this computer. */
  ipcMain.handle("share:manifest", async (_e, slug: string) => {
    const dir = hymnDir(slug)
    return existsSync(join(dir, "review.json")) ? manifest(dir) : null
  })
  ipcMain.handle("share:read", async (_e, slug: string, rel: string) => new Uint8Array(await readFile(fileIn(hymnDir(slug), rel))))

  /**
   * Download a version of a shared hymn into its folder. Every file is fetched and checked against the version's
   * list first, so a half-finished upload on the other side never lands here. Files this version no longer has
   * are removed, the old .wav tracks too (they're rendered again). `replace`: this computer has its own, different
   * copy; it goes to the Trash first, so it can be recovered.
   */
  ipcMain.handle(
    "share:pull",
    async (_e, o: { slug: string; projectId: string; rev: number; files: SharedFile[]; workflowId: string; replace: boolean; base: string; idToken: string }) => {
      const dir = hymnDir(o.slug)
      if (typeof o.projectId !== "string" || !/^[A-Za-z0-9_-]{1,60}$/.test(o.projectId)) throw new Error("Unknown project")
      if (!Array.isArray(o.files) || !o.files.length || o.files.some((f) => !syncable(f.name))) throw new Error("Unexpected file in the shared hymn")
      // Only Firebase Storage (or its local emulator) is ever asked, whatever the renderer passes.
      const base = new URL(o.base)
      const emulator = base.protocol === "http:" && base.hostname === "127.0.0.1"
      if (!emulator && !(base.protocol === "https:" && base.hostname === "firebasestorage.googleapis.com")) throw new Error("Unexpected download address")

      const tmp = join(outDir, ".incoming", `${o.slug}-${randomBytes(4).toString("hex")}`)
      try {
        for (const f of o.files) {
          const path = `studioProjects/${o.projectId}/${o.slug}/${f.name}`
          const res = await fetch(`${base.origin}${base.pathname.replace(/\/$/, "")}/${encodeURIComponent(path)}?alt=media`, {
            headers: { Authorization: `Firebase ${o.idToken}` },
          })
          if (!res.ok) throw new Error(`Download failed (${res.status}): ${f.name}`)
          const bytes = Buffer.from(await res.arrayBuffer())
          if (createHash("sha1").update(bytes).digest("hex") !== f.sha1) throw new Error(`${f.name} is still being uploaded; try again in a moment`)
          const dest = join(tmp, ...f.name.split("/"))
          await mkdir(join(dest, ".."), { recursive: true })
          await writeFile(dest, bytes)
        }
        if (o.replace && existsSync(dir)) await shell.trashItem(dir)
        await mkdir(join(dir, "pages"), { recursive: true })
        const keep = new Set(o.files.map((f) => f.name))
        if (!o.replace) {
          for (const f of await manifest(dir)) if (!keep.has(f.name)) await rm(join(dir, ...f.name.split("/")), { force: true })
          // (kept when this computer can't render them again: old audio beats none)
          if (converterReady()) for (const f of await readdir(dir)) if (extname(f).toLowerCase() === ".wav") await rm(join(dir, basename(f)), { force: true })
        }
        for (const f of o.files) await rename(join(tmp, ...f.name.split("/")), join(dir, ...f.name.split("/")))
      } finally {
        await rm(tmp, { recursive: true, force: true })
      }
      await editState((s) => {
        s.hymns[o.slug] = { projectId: o.projectId, rev: o.rev, files: Object.fromEntries(o.files.map((f) => [f.name, f.sha1])) }
      })
      await assign(o.slug, o.workflowId)
      renderAudio(o.slug)
      return true
    },
  )
}
