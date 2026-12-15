/**
 * Shared projects: a project (a "workflow" in the code) that several people's Studios keep in sync.
 * Firestore: studioProjects/{id} (name, owner, members) and studioProjects/{id}/hymns/{slug} (version, file list,
 * who last saved it, who has it open). Storage: studioProjects/{id}/{slug}/… (the hymn's working files).
 * Members change only through Cloud Functions (admin/functions); see admin/firestore.rules for who may do what.
 * These are working drafts: publishing a hymn to Exalto is still the Upload step, with each person's own rights.
 */
import type { User } from "firebase/auth"
import { collection, deleteDoc, doc, getDoc, onSnapshot, query, runTransaction, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore"
import { httpsCallable } from "firebase/functions"
import { deleteObject, listAll, ref, uploadBytes, type StorageReference } from "firebase/storage"
import { db, functions, storage, usingEmulators } from "@/lib/firebase"
import { asMap, lockedBy, type FileEntry, type LockInfo } from "@/lib/share-sync"
import { rawStudio } from "@/lib/studio"

export type Member = { uid: string; name: string; handle: string; role: "owner" | "editor" }
export type SharedProject = { id: string; name: string; ownerUid: string; members: Member[] }
export type RemoteHymn = {
  slug: string
  title: string
  rev: number
  files: FileEntry[]
  updatedBy: string
  updatedByName: string
  updatedAt: number | null
  lock: LockInfo
}
export type Me = { uid: string; name: string }
export const meOf = (u: User): Me => ({ uid: u.uid, name: (u.displayName ?? "Studio user").slice(0, 80) })

/** Someone else has the hymn open for editing. */
export class LockedError extends Error {
  constructor(public holder: string) {
    super(`locked by ${holder}`)
  }
}
/** The shared copy moved on since this computer last synced. */
export class ConflictError extends Error {}

const projects = () => collection(db, "studioProjects")
const hymnRef = (projectId: string, slug: string) => doc(db, "studioProjects", projectId, "hymns", slug)
const millis = (v: unknown) => (v && typeof (v as { toMillis?: unknown }).toMillis === "function" ? (v as { toMillis: () => number }).toMillis() : null)

/** Projects this person is in. `live`: the list came from the server (not the offline cache), so a missing one is really gone. */
export function watchProjects(uid: string, cb: (list: SharedProject[], live: boolean) => void, onError: (e: unknown) => void) {
  return onSnapshot(
    query(projects(), where("memberUids", "array-contains", uid)),
    { includeMetadataChanges: true },
    (snap) =>
      cb(
        snap.docs.map((d) => {
          const v = d.data()
          const members = Object.entries((v.members ?? {}) as Record<string, Partial<Member>>)
            .map(([id, m]) => ({ uid: id, name: m.name || "Studio user", handle: m.handle || "", role: m.role === "owner" ? ("owner" as const) : ("editor" as const) }))
            .sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner") || a.name.localeCompare(b.name))
          return { id: d.id, name: String(v.name ?? ""), ownerUid: String(v.ownerUid ?? ""), members }
        }),
        !snap.metadata.fromCache,
      ),
    onError,
  )
}

export function watchHymns(projectId: string, cb: (hymns: Record<string, RemoteHymn>, live: boolean) => void, onError: (e: unknown) => void) {
  return onSnapshot(
    collection(db, "studioProjects", projectId, "hymns"),
    { includeMetadataChanges: true },
    (snap) => {
      const out: Record<string, RemoteHymn> = {}
      for (const d of snap.docs) {
        const v = d.data({ serverTimestamps: "estimate" })
        out[d.id] = {
          slug: d.id,
          title: String(v.title ?? d.id),
          rev: Number(v.rev ?? 0),
          files: Array.isArray(v.files) ? v.files : [],
          updatedBy: String(v.updatedBy ?? ""),
          updatedByName: String(v.updatedByName ?? ""),
          updatedAt: millis(v.updatedAt),
          lock: v.lock?.uid ? { uid: String(v.lock.uid), name: String(v.lock.name ?? ""), at: millis(v.lock.at) ?? Date.now() } : null,
        }
      }
      cb(out, !snap.metadata.fromCache)
    },
    onError,
  )
}

/** A new id for a project about to be shared (the caller records it locally before the project exists). */
export const newProjectId = () => doc(projects()).id

export async function createProject(id: string, name: string, me: Me) {
  const handle = await getDoc(doc(db, "users", me.uid)).then((s) => String(s.get("handle") || "").slice(0, 20), () => "")
  await setDoc(doc(projects(), id), {
    name: name.slice(0, 60),
    ownerUid: me.uid,
    memberUids: [me.uid],
    members: { [me.uid]: { name: me.name, handle, role: "owner" } },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: me.uid,
  })
}
export const renameProject = (id: string, name: string, me: Me) =>
  updateDoc(doc(projects(), id), { name: name.slice(0, 60), updatedAt: serverTimestamp(), updatedBy: me.uid })

type Invited = { uid: string; name: string; handle: string; already: boolean }
/** Add someone by @handle or email. Their email never comes back; only their name and @handle. */
export const invite = async (projectId: string, who: string | { uid: string }) =>
  (
    await httpsCallable<{ projectId: string; who?: string; uid?: string }, Invited>(functions, "shareStudioProject")(
      typeof who === "string" ? { projectId, who } : { projectId, uid: who.uid },
    )
  ).data
export type StudioPerson = { uid: string; name: string; handle: string }
/** Everyone the caller could add to a project (people who can open Hymn Studio): name and @handle, never emails. */
export const listPeople = async () =>
  (await httpsCallable<void, { people: StudioPerson[] }>(functions, "listStudioPeople")()).data.people
/** The owner removes a member; without `uid`, the caller leaves. */
export const removeMember = (projectId: string, uid?: string) =>
  httpsCallable(functions, "removeStudioProjectMember")({ projectId, ...(uid ? { uid } : {}) })
/** The owner stops sharing: deletes the shared copy for everyone (each computer keeps its own files). */
export const deleteProject = (projectId: string) => httpsCallable(functions, "deleteStudioProject")({ projectId })

const stamp = (me: Me) => ({ uid: me.uid, name: me.name, at: serverTimestamp() })

/** Mark the hymn as open for editing by this person. False when someone else holds it (the owner can `takeOver`). */
export async function acquireLock(projectId: string, slug: string, me: Me, takeOver = false) {
  const r = hymnRef(projectId, slug)
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(r)
    if (!snap.exists()) return false
    const lock = snap.data({ serverTimestamps: "estimate" }).lock
    if (!takeOver && lockedBy(lock?.uid ? { uid: lock.uid, name: lock.name, at: millis(lock.at) ?? Date.now() } : null, me.uid)) return false
    tx.update(r, { lock: stamp(me) })
    return true
  })
}
export async function releaseLock(projectId: string, slug: string, me: Me) {
  const r = hymnRef(projectId, slug)
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(r)
    if (snap.exists() && snap.data().lock?.uid === me.uid) tx.update(r, { lock: null })
  })
}

const TYPES: Record<string, string> = {
  json: "application/json", txt: "text/plain", musicxml: "application/vnd.recordare.musicxml+xml", mid: "audio/midi",
  m4a: "audio/mp4", mp3: "audio/mpeg", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
}
const fileRef = (projectId: string, slug: string, name: string) => ref(storage, `studioProjects/${projectId}/${slug}/${name}`)
async function sha1(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-1", bytes as BufferSource)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/**
 * Upload this computer's version of a hymn as the next shared version. `baseRev` is the shared version this work
 * started from (0 for a hymn not shared yet); if the shared copy has moved past it, nothing is uploaded and
 * ConflictError is thrown. The hymn is locked for the upload; `keepLock` leaves it locked (it's open here).
 */
export async function pushHymn(o: { projectId: string; slug: string; me: Me; baseRev: number; keepLock: boolean; title: string; kind: "score" | "lyrics"; toReview: number }) {
  const r = hymnRef(o.projectId, o.slug)
  const about = { title: o.title.slice(0, 200), kind: o.kind, toReview: o.toReview, updatedBy: o.me.uid, updatedByName: o.me.name, updatedAt: serverTimestamp() }
  const before: FileEntry[] = await runTransaction(db, async (tx) => {
    const snap = await tx.get(r)
    if (!snap.exists()) {
      tx.set(r, { ...about, rev: 0, files: [], lock: stamp(o.me) })
      return []
    }
    const v = snap.data({ serverTimestamps: "estimate" })
    const holder = lockedBy(v.lock?.uid ? { uid: v.lock.uid, name: v.lock.name, at: millis(v.lock.at) ?? Date.now() } : null, o.me.uid)
    if (holder) throw new LockedError(holder)
    if (Number(v.rev ?? 0) !== o.baseRev) throw new ConflictError()
    tx.update(r, { lock: stamp(o.me) })
    return Array.isArray(v.files) ? v.files : []
  })
  const there = asMap(before)
  const local = await rawStudio.shareManifest(o.slug)
  if (!local?.length) throw new Error("This hymn's files are missing on this computer")
  const files: FileEntry[] = []
  for (const f of local) {
    if (there[f.name] === f.sha1) {
      files.push(f)
      continue
    }
    const bytes = await rawStudio.shareRead(o.slug, f.name)
    // (the sha1 of what is actually sent, in case the file was saved again since it was listed)
    files.push({ name: f.name, size: bytes.byteLength, sha1: await sha1(bytes) })
    await uploadBytes(fileRef(o.projectId, o.slug, f.name), bytes, { contentType: TYPES[f.name.split(".").pop()!.toLowerCase()] ?? "application/json" })
  }
  const keep = new Set(files.map((f) => f.name))
  await Promise.all(before.filter((f) => !keep.has(f.name)).map((f) => deleteObject(fileRef(o.projectId, o.slug, f.name)).catch(() => {})))
  const rev = o.baseRev + 1
  await updateDoc(r, { ...about, rev, files, lock: o.keepLock ? stamp(o.me) : null })
  await rawStudio.shareTrack(o.slug, { projectId: o.projectId, rev, files: asMap(files) })
  return rev
}

/** Download a shared version into the hymn's folder (the main process fetches and checks every file). */
export async function pullHymn(o: { projectId: string; workflowId: string; hymn: RemoteHymn; replace: boolean; idToken: string }) {
  const bucket = storage.app.options.storageBucket
  const base = `${usingEmulators ? "http://127.0.0.1:9199" : "https://firebasestorage.googleapis.com"}/v0/b/${bucket}/o`
  await rawStudio.sharePull({ slug: o.hymn.slug, projectId: o.projectId, rev: o.hymn.rev, files: o.hymn.files, workflowId: o.workflowId, replace: o.replace, base, idToken: o.idToken })
}

async function removeAll(folder: StorageReference) {
  const list = await listAll(folder)
  await Promise.all(list.items.map((i) => deleteObject(i).catch(() => {})))
  for (const sub of list.prefixes) await removeAll(sub)
}
/** The owner takes a hymn out of the shared project: its shared files and entry are deleted. */
export async function deleteRemoteHymn(projectId: string, slug: string) {
  await removeAll(ref(storage, `studioProjects/${projectId}/${slug}`))
  await deleteDoc(hymnRef(projectId, slug))
}
