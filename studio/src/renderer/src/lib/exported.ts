/**
 * What was last sent to Exalto for each converted hymn, so Export can say what has changed since.
 *
 * After an upload (or "Attach to existing hymn") a fingerprint of each thing sent is kept on this
 * computer: the files, the sheet images, and the hymn's details and lyrics. Export compares them with
 * the hymn as it is now. Something left unticked keeps the fingerprint of the last time it was sent.
 * An upload made on another computer, or before this was kept, has no record here.
 */
import { useEffect, useState, useSyncExternalStore } from "react"
import { sheetSlides } from "@/lib/sheets"
import { studio, type HymnDetail } from "@/lib/studio"
import { hasSheets, hymnFiles } from "@/lib/upload"

export type Exported = {
  /** The hymn in Exalto it went to */
  id: string
  at: number
  /** file name → fingerprint */
  files: Record<string, string>
  sheets?: string
  /** Details and lyrics */
  doc?: string
}

const KEY = "studio.exported"
const listeners = new Set<() => void>()
let version = 0

const readAll = (): Record<string, Exported> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}")
  } catch {
    return {}
  }
}

async function sha(data: BufferSource | string) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))
  return [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** The files of this hymn that go to Exalto. */
const sendable = (detail: HymnDetail) => hymnFiles(detail, "").map((f) => f.file)

const fileHash = async (slug: string, name: string) => sha(new Uint8Array(await studio.readBinary(slug, name)))

/** The details and lyrics "Upload to Exalto" writes (see uploadHymn). */
const docHash = ({ hymn, review }: HymnDetail) =>
  sha(JSON.stringify([hymn.title || review.title, hymn.number ?? null, hymn.label ?? null, hymn.hymnalId, hymn.language ?? "es", hymn.author ?? "", hymn.lyrics, hymn.tags ?? [], !!hymn.repeatChorus]))

async function sheetsHash(detail: HymnDetail) {
  const { score, verses } = await sheetSlides(detail.slug, detail.transcription.pages.length)
  const each = await Promise.all([...score, ...verses.flat()].map(async (b) => sha(await b.arrayBuffer())))
  // (which pages are the chorus, and whether it repeats, decide the order they are listed in)
  return sha(JSON.stringify([each, verses.map((v) => v.length), detail.hymn.source?.chorusPages ?? 0, !!detail.hymn.repeatChorus]))
}

/** Remember what was just sent. Never fails the upload it follows. */
export async function noteExported(detail: HymnDetail, id: string, sent: { files: string[]; sheets: boolean; doc: boolean }) {
  try {
    const all = readAll()
    const prev = all[detail.slug]?.id === id ? all[detail.slug] : undefined
    const files = { ...prev?.files }
    for (const name of sent.files) files[name] = await fileHash(detail.slug, name)
    all[detail.slug] = {
      id,
      at: Date.now(),
      files,
      sheets: sent.sheets ? await sheetsHash(detail) : prev?.sheets,
      doc: sent.doc ? await docHash(detail) : prev?.doc,
    }
    localStorage.setItem(KEY, JSON.stringify(all))
    version++
    listeners.forEach((l) => l())
  } catch {
    /* (no record: Export just won't say what changed) */
  }
}

/** "changed": differs from what was sent. "new": never sent. */
export type Change = "changed" | "new"
export type ExportChanges = {
  /** The last time it was sent from this computer */
  last: Exported
  files: Map<string, Change>
  sheets: Change | null
  doc: Change | null
  /** Nothing differs from what was sent */
  same: boolean
}

async function compare(detail: HymnDetail, last: Exported): Promise<ExportChanges> {
  const against = (now: string, was: string | undefined): Change | null => (was === undefined ? "new" : was === now ? null : "changed")
  const files = new Map<string, Change>()
  for (const name of sendable(detail)) {
    const c = against(await fileHash(detail.slug, name), last.files[name])
    if (c) files.set(name, c)
  }
  const sheets = hasSheets(detail) ? against(await sheetsHash(detail), last.sheets) : null
  const doc = against(await docHash(detail), last.doc)
  return { last, files, sheets, doc, same: !files.size && !sheets && !doc }
}

/**
 * What differs from the last time this hymn was sent to Exalto.
 * `undefined` while it is being worked out; `null` when it was never sent from this computer.
 */
export function useExportChanges(detail: HymnDetail | null): ExportChanges | null | undefined {
  const v = useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => version,
  )
  const [changes, setChanges] = useState<ExportChanges | null>()
  useEffect(() => {
    const last = detail && readAll()[detail.slug]
    if (!detail || !last) return setChanges(null)
    let live = true
    compare(detail, last).then(
      (c) => live && setChanges(c),
      () => live && setChanges(null),
    )
    return () => void (live = false)
  }, [detail, v])
  return changes
}
