import { collection, doc, getDoc, getDocs, query, serverTimestamp, where, writeBatch } from "firebase/firestore"
import { deleteObject, getDownloadURL, listAll, ref, uploadBytesResumable } from "firebase/storage"
import { auth, db, storage } from "@/lib/firebase"
import { getOwnerScope } from "@/lib/library"
import { studio, type HymnDetail } from "@/lib/studio"
import { hymnNumberText } from "@/lib/hymn-number"
import { optimizeSheet, sheetSlides } from "@/lib/sheets"
import { noteUploaded } from "@/lib/uploaded"
import { noteExported } from "@/lib/exported"

export const VOICES = ["soprano", "alto", "tenor", "bass"] as const
export type UploadStep = { label: string; done: boolean; progress: number }

/** Firestore id the admin import script also uses, so re-uploads update the same hymn. */
export const hymnDocId = (hymnalId: string, slug: string) => `${hymnalId}-${slug}`

/** Another hymn in the same hymnal already using this number (not this hymn's own doc). */
export async function numberTakenBy(hymnalId: string, number: number | null, slug: string) {
  if (number == null) return null
  const scope = getOwnerScope()
  const q = query(collection(db, "hymns"), where("hymnalId", "==", hymnalId), where("number", "==", number), ...(scope ? [where("ownerUid", "==", scope)] : []))
  const snap = await getDocs(q)
  const other = snap.docs.find((d) => d.id !== hymnDocId(hymnalId, slug))
  return other ? ((other.data().title as string) ?? other.id) : null
}

export async function existingHymn(hymnalId: string, slug: string) {
  const snap = await getDoc(doc(db, "hymns", hymnDocId(hymnalId, slug)))
  return snap.exists() ? (snap.data() as { status?: string; title?: string; recordingCount?: number }) : null
}

/** practice.json (see services/hymn-studio/hymn_processor/practice.py): notes the mobile app draws and plays. */
export const PRACTICE_FILE = "practice.json"

const contentTypeOf = (file: string) => {
  const ext = file.split(".").pop()
  if (ext === "m4a") return "audio/mp4"
  if (ext === "wav") return "audio/wav"
  if (ext === "json") return "application/json"
  return "application/vnd.recordare.musicxml+xml"
}

/** The converter files that go to Storage `hymns/{id}/`, in upload order (only those this hymn has). */
export function hymnFiles(detail: HymnDetail, id: string) {
  const { slug } = detail
  const names = new Set(detail.files.map((f) => f.name))
  const pick = (m4a: string) => (names.has(m4a) ? m4a : m4a.replace(/\.m4a$/, ".wav"))
  return [
    { key: "audio", file: pick(`${slug}-piano.m4a`), path: `hymns/${id}/piano`, label: "Piano · all voices" },
    ...VOICES.map((v) => ({ key: v, file: pick(`${slug}-piano-${v}.m4a`), path: `hymns/${id}/voices/${v}`, label: `Piano · ${v}` })),
    { key: "score", file: `${slug}.musicxml`, path: `hymns/${id}/score.musicxml`, label: "Score (MusicXML)" },
    { key: "practice", file: PRACTICE_FILE, path: `hymns/${id}/${PRACTICE_FILE}`, label: "Practice notes" },
  ].filter((f) => names.has(f.file))
}

/** Uploads `files` (from hymnFiles) one by one, marking steps[i] as it goes. Returns their download URLs by key. */
export async function uploadFiles(slug: string, files: ReturnType<typeof hymnFiles>, steps: UploadStep[], report: () => void) {
  const urls: Record<string, string> = {}
  let practiceVersion: number | null = null
  for (const [i, f] of files.entries()) {
    const bytes = await studio.readBinary(slug, f.file)
    const ext = f.file.split(".").pop()!
    const contentType = contentTypeOf(f.file)
    const path = f.key === "score" || f.key === "practice" ? f.path : `${f.path}.${ext}`
    if (f.key === "practice") practiceVersion = Number(JSON.parse(new TextDecoder().decode(bytes)).version) || null
    const task = uploadBytesResumable(ref(storage, path), bytes, { contentType, cacheControl: "public,max-age=86400" })
    await new Promise<void>((ok, fail) =>
      task.on(
        "state_changed",
        (s) => ((steps[i].progress = s.bytesTransferred / Math.max(1, s.totalBytes)), report()),
        fail,
        () => ok(),
      ),
    )
    urls[f.key] = await getDownloadURL(task.snapshot.ref)
    steps[i] = { ...steps[i], done: true, progress: 1 }
    report()
  }
  return { urls, practiceVersion }
}

/** A page of the hymn's sheet music in Storage, with its size so the app can lay it out before it loads. */
export type SheetPage = { url: string; width: number; height: number }
export const SHEETS_LABEL = "Sheet images"

/** Whether a hymn has page images to send (lyrics-only hymns have no score pages). */
export const hasSheets = (detail: HymnDetail) => detail.review.kind !== "lyrics" && detail.transcription.pages.length > 0

/**
 * Uploads the hymn's page images to Storage `hymns/{id}/sheets/01.webp…`, shrunk first (lib/sheets.ts),
 * and removes pages left over from an earlier, longer upload. Returns them in the deck's order:
 * verse 1, the chorus, then each later verse, followed by the chorus again when the hymn repeats it
 * (the same images listed again, so nothing is stored twice).
 */
export async function uploadSheets(detail: HymnDetail, id: string, onProgress: (p: number) => void): Promise<SheetPage[]> {
  const { score, verses } = await sheetSlides(detail.slug, detail.transcription.pages.length)
  const blobs = [...score, ...verses.flat()]
  const up: SheetPage[] = []
  const kept = new Set<string>()
  for (const [i, blob] of blobs.entries()) {
    const img = await optimizeSheet(blob)
    const name = `${String(i + 1).padStart(2, "0")}.${img.ext}`
    const task = uploadBytesResumable(ref(storage, `hymns/${id}/sheets/${name}`), img.bytes, { contentType: img.contentType, cacheControl: "public,max-age=86400" })
    await new Promise<void>((ok, fail) =>
      task.on("state_changed", (s) => onProgress((i + s.bytesTransferred / Math.max(1, s.totalBytes)) / blobs.length), fail, () => ok()),
    )
    up.push({ url: await getDownloadURL(task.snapshot.ref), width: img.width, height: img.height })
    kept.add(name)
  }
  if (up.length) {
    // Best effort: a leftover page is only wasted space, never shown (the hymn lists its pages).
    try {
      const all = await listAll(ref(storage, `hymns/${id}/sheets`))
      await Promise.all(all.items.filter((it) => !kept.has(it.name)).map((it) => deleteObject(it)))
    } catch {
      /* ignore */
    }
  }
  // The score's last pages are the chorus (hymn.json `source.chorusPages`, written by the converter).
  const nChorus = Math.min(score.length, Math.max(0, Number(detail.hymn.source?.chorusPages) || 0))
  const chorus = detail.hymn.repeatChorus && nChorus < score.length ? up.slice(score.length - nChorus, score.length) : []
  const pages = up.slice(0, score.length)
  let at = score.length
  for (const v of verses) {
    pages.push(...up.slice(at, at + v.length), ...chorus)
    at += v.length
  }
  return pages
}

/**
 * Uploads the piano audio, the four voice tracks, the score and the practice notes to Storage, then writes the hymn
 * (lyrics + file URLs) to Firestore with an audit-log entry, in one batch like the admin does.
 * New hymns start as drafts; an existing hymn keeps its status. A new hymn's doc is written first (as a draft,
 * with `ownerUid`), because the Storage rules let composers upload only the files of hymns they own.
 */
/**
 * The hymn's files to send, limited to the ones ticked (Export's list, or the batch dialog's kinds).
 * A file counts only by its own tick. The one exception: a hymn that has just the .wav of an audio
 * (no .m4a was made) sends it when the .m4a's name was ticked, since that is the name the lists use.
 */
export function pickedFiles(detail: HymnDetail, id: string, picked?: Set<string>) {
  const files = hymnFiles(detail, id)
  if (!picked) return files
  return files.filter((f) => picked.has(f.file) || (f.file.endsWith(".wav") && picked.has(f.file.replace(/\.wav$/, ".m4a"))))
}

export async function uploadHymn(detail: HymnDetail, onStep: (steps: UploadStep[]) => void, picked?: Set<string>, opts: { sheets?: boolean } = {}) {
  const user = auth.currentUser
  if (!user) throw new Error("Sign in first.")
  const { slug, hymn } = detail
  const id = hymnDocId(hymn.hymnalId, slug)
  // Only the files ticked on Export; the hymn and its lyrics are always written.
  const files = pickedFiles(detail, id, picked)

  // The page images the notes were read from (the app's "Sheet music" view): only when asked for.
  const withSheets = !!opts.sheets && hasSheets(detail)
  const steps: UploadStep[] = [
    ...files.map((f) => ({ label: f.label, done: false, progress: 0 })),
    ...(withSheets ? [{ label: SHEETS_LABEL, done: false, progress: 0 }] : []),
    { label: "Hymn and lyrics", done: false, progress: 0 },
  ]
  const report = () => onStep(steps.map((s) => ({ ...s })))
  report()

  const prev = await existingHymn(hymn.hymnalId, slug)
  const title = hymn.title || detail.review.title
  if (!prev) {
    const stub = writeBatch(db)
    stub.set(doc(db, "hymns", id), {
      title,
      hymnalId: hymn.hymnalId,
      number: hymn.number ?? null,
      language: hymn.language ?? "es",
      lyrics: [],
      status: "draft",
      ownerUid: user.uid,
      source: "hymn-studio",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
      recordingCount: 0,
    })
    await stub.commit()
  }

  const { urls, practiceVersion } = await uploadFiles(slug, files, steps, report)
  let sheetPages: SheetPage[] = []
  if (withSheets) {
    const at = files.length
    sheetPages = await uploadSheets(detail, id, (p) => ((steps[at].progress = p), report()))
    steps[at] = { ...steps[at], done: true, progress: 1 }
    report()
  }

  const batch = writeBatch(db)
  batch.set(doc(collection(db, "auditLog")), {
    actorUid: user.uid,
    actorName: user.displayName ?? user.email ?? user.uid,
    action: prev ? "Updated hymn from Hymn Studio" : "Uploaded hymn from Hymn Studio",
    target: `${hymnNumberText(hymn) ? `Hymn ${hymnNumberText(hymn)} ` : ""}"${title}"`,
    at: serverTimestamp(),
  })
  batch.set(
    doc(db, "hymns", id),
    {
      title,
      number: hymn.number ?? null,
      label: hymn.label ?? null,
      hymnalId: hymn.hymnalId,
      language: hymn.language ?? "es",
      author: hymn.author ?? "",
      lyrics: hymn.lyrics,
      tags: hymn.tags ?? [],
      repeatChorus: !!hymn.repeatChorus,
      // Only set file links that were uploaded now, so a lyrics-only update keeps existing audio.
      ...(urls.audio ? { audioUri: urls.audio } : {}),
      ...(VOICES.some((v) => urls[v]) ? { practiceAudio: Object.fromEntries(VOICES.filter((v) => urls[v]).map((v) => [v, urls[v]])) } : {}),
      ...(urls.score ? { scoreUrl: urls.score } : {}),
      ...(urls.practice ? { practiceData: { url: urls.practice, version: practiceVersion } } : {}),
      ...(sheetPages.length ? { sheetPages } : {}),
      source: "hymn-studio",
      // Which Studio conversion this is, so My hymns can show it as uploaded (attach writes it too).
      studioSlug: slug,
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
      ...(prev ? {} : { ownerUid: user.uid }),
    },
    { merge: true },
  )
  await batch.commit()
  noteUploaded(slug, id, prev?.status ?? "draft")
  await noteExported(detail, id, { files: files.map((f) => f.file), sheets: withSheets, doc: true })
  steps[steps.length - 1] = { ...steps[steps.length - 1], done: true, progress: 1 }
  report()
  return { id, created: !prev, status: prev?.status ?? "draft" }
}
