/**
 * Shared projects: deciding what to do with one hymn when this computer and the shared copy are compared.
 * No imports, so it can be tested on its own (scripts/share-sync.test.mjs).
 */
export type FileEntry = { name: string; size: number; sha1: string }
/** What this computer last had in sync for a hymn: the shared version and each file's sha1. */
export type Tracked = { projectId: string; rev: number; files: Record<string, string> }

/** How long a "being edited" lock lasts after its last renewal (the same 10 minutes as firestore.rules). */
export const LOCK_MS = 10 * 60 * 1000
export type LockInfo = { uid: string; name: string; at: number } | null
/** The name of someone else who has the hymn open for editing right now, or null. */
export const lockedBy = (lock: LockInfo | undefined, me: string, now = Date.now()) =>
  lock && lock.uid !== me && lock.at + LOCK_MS > now ? lock.name || "?" : null

// The MIDI file is written again whenever the audio is rendered, so it never counts as an edit.
const counts = (name: string) => !name.endsWith(".mid")
/** Whether the files on this computer differ from a known version. */
export function differs(local: FileEntry[], known: Record<string, string>) {
  const mine = local.filter((f) => counts(f.name))
  const theirs = Object.keys(known).filter(counts)
  return mine.length !== theirs.length || mine.some((f) => known[f.name] !== f.sha1)
}
export const asMap = (files: FileEntry[]) => Object.fromEntries(files.map((f) => [f.name, f.sha1]))

export type Decision =
  /** nothing to do */
  | "synced"
  /** this computer has the newer work: upload it */
  | "push"
  /** the shared copy is newer: download it */
  | "pull"
  /** both changed, or this computer already has a different hymn with the same name: the person chooses */
  | "conflict"
  /** same files on both sides but not recorded yet: just remember it */
  | "adopt"
  /** it was taken out of the shared project by its owner: keep the local hymn, outside the project */
  | "removed"
  /** the owner took it out here (moved it away or deleted it): delete the shared copy */
  | "unshare"
  /** a member moved it out locally; the project decides, so it goes back in */
  | "reassign"
  /** it is gone on both sides: forget it */
  | "forget"
  /** someone's first upload is still going */
  | "wait"

export function decide(o: {
  /** the hymn's files on this computer, or null when it isn't here */
  local: FileEntry[] | null
  /** whether it sits in the shared project's local project */
  inProject: boolean
  /** set only when it was synced with this same shared project before */
  tracked: Tracked | undefined
  /** the shared copy: its version (0 = first upload not finished) and files */
  remote: { rev: number; files: FileEntry[] } | undefined
  /** whether this person owns the shared project */
  owner: boolean
}): Decision {
  const { local, inProject, tracked, owner } = o
  const remote = o.remote && o.remote.rev > 0 ? o.remote : undefined
  if (!local) {
    if (!remote) return tracked ? "forget" : "wait"
    return tracked && owner ? "unshare" : "pull"
  }
  if (tracked) {
    if (!remote) return o.remote ? "push" : "removed"
    if (!inProject) return owner ? "unshare" : "reassign"
    const changed = differs(local, tracked.files)
    if (remote.rev > tracked.rev) return changed ? (differs(local, asMap(remote.files)) ? "conflict" : "adopt") : "pull"
    return changed ? "push" : "synced"
  }
  if (!remote) return inProject ? "push" : "synced"
  if (!differs(local, asMap(remote.files))) return "adopt"
  return "conflict"
}
