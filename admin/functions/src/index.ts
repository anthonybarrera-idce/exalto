/**
 * Admin actions that need the Admin SDK (Firebase Auth custom claims, account deletion, team invites).
 * Called from the admin site and Hymn Studio via httpsCallable. Deploy: `npm --prefix functions run deploy`.
 *
 * Roles: owner > admin > editor / moderator (the auth claim `role`); composer and listener live on the profile.
 * - Only OWNER_EMAIL (the church's main account) can ever hold the owner role.
 * - Owners and admins manage the team: change roles, invite admins by email, delete accounts.
 *   Nobody but an owner can change or delete an owner.
 */
import { initializeApp } from "firebase-admin/app"
import { getAuth, type DecodedIdToken } from "firebase-admin/auth"
import { FieldPath, FieldValue, getFirestore, type DocumentData } from "firebase-admin/firestore"
import { getStorage } from "firebase-admin/storage"
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https"
import { onDocumentWritten } from "firebase-functions/v2/firestore"
import { logger } from "firebase-functions/v2"
import { onSchedule } from "firebase-functions/v2/scheduler"

initializeApp()
const db = getFirestore()

const ROLES = ["listener", "composer", "moderator", "editor", "admin", "owner"] as const
type Role = (typeof ROLES)[number]
const ADMIN_ROLES: Role[] = ["moderator", "editor", "admin", "owner"]
/** Roles that can be given by email invite (Team page and Studio access). */
const INVITE_ROLES: Role[] = ["composer", "moderator", "editor", "admin"]

// The church's main account: the only account that may be owner, and nobody can demote or delete it.
const OWNER_EMAIL = "anthonybarrera@iglesiadecristoenelgin.com"
const PROTECTED_EMAILS = [OWNER_EMAIL]

/** Every callable: one region, and at most 5 instances so a flood of rejected calls can't run up a bill. */
const CALL_OPTIONS = { region: "us-central1", maxInstances: 5 }

const normalizeEmail = (e: string) => e.trim().toLowerCase()
const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

async function refuseIfProtected(uid: string, action: string) {
  const email = (await getAuth().getUser(uid).catch(() => null))?.email?.toLowerCase()
  if (email && PROTECTED_EMAILS.includes(email)) {
    throw new HttpsError("failed-precondition", `${email} always keeps full access, so you can't ${action} it.`)
  }
}

/** Owners and admins manage the team. */
function requireManager(req: CallableRequest) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const role = req.auth.token.role
  if (role !== "owner" && role !== "admin") throw new HttpsError("permission-denied", "Only owners and admins can do this.")
  return req.auth
}

/** Admins can't touch an owner; only an owner can. */
async function refuseIfOwnerTarget(caller: { token: DecodedIdToken }, uid: string, action: string) {
  if (caller.token.role === "owner") return
  const target = await getAuth().getUser(uid).catch(() => null)
  if (target?.customClaims?.role === "owner") throw new HttpsError("permission-denied", `Only an owner can ${action} an owner.`)
}

const actorName = (caller: { uid: string; token: DecodedIdToken }) => (caller.token.name as string) ?? caller.token.email ?? caller.uid

async function audit(actorUid: string, name: string, action: string, target: string) {
  await db.collection("auditLog").add({ actorUid, actorName: name, action, target, at: FieldValue.serverTimestamp() })
}

/** Writes the role to the auth claim (admin roles only) and the profile. Keeps an existing composer flag. */
async function applyRole(uid: string, role: Role) {
  const auth = getAuth()
  const user = await auth.getUser(uid)
  if (role === "owner" && user.email?.toLowerCase() !== OWNER_EMAIL) {
    throw new HttpsError("failed-precondition", "Only the church account can be owner.")
  }
  const claims = { ...(user.customClaims ?? {}) }
  // Only admin roles live in the auth claim; listener/composer are app-level and stored on the profile.
  if (ADMIN_ROLES.includes(role)) claims.role = role
  else delete claims.role
  // Composer access: given with the composer role, kept when someone moves up to a team role (they can still
  // upload), and removed when they go back to listener.
  claims.composer = role === "composer" || (role !== "listener" && claims.composer === true)
  await auth.setCustomUserClaims(uid, claims)
  const profile = db.collection("users").doc(uid)
  await profile.set({ role, roleUpdatedAt: FieldValue.serverTimestamp() }, { merge: true })
  // No longer a composer: take down their public composer page.
  if (!claims.composer) await db.collection("composers").doc(uid).delete()
  return (await profile.get()).get("handle") as string | undefined
}

export const setUserRole = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const { uid, role } = (req.data ?? {}) as { uid?: string; role?: Role }
  if (!uid || !role || !ROLES.includes(role)) throw new HttpsError("invalid-argument", "Expected { uid, role }.")
  if (uid === caller.uid) throw new HttpsError("failed-precondition", "You can't change your own role.")
  if (role === "owner" && caller.token.role !== "owner") throw new HttpsError("permission-denied", "Only an owner can make someone an owner.")
  if (role !== "owner") await refuseIfProtected(uid, "lower the role of")
  await refuseIfOwnerTarget(caller, uid, "change the role of")

  const handle = await applyRole(uid, role)
  await audit(caller.uid, actorName(caller), `Set role to ${role}`, `@${handle ?? uid}`)
  return { ok: true }
})

export const deleteUser = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const { uid } = (req.data ?? {}) as { uid?: string }
  if (!uid) throw new HttpsError("invalid-argument", "Expected { uid }.")
  if (uid === caller.uid) throw new HttpsError("failed-precondition", "You can't delete your own account here.")
  await refuseIfProtected(uid, "delete")
  await refuseIfOwnerTarget(caller, uid, "delete")

  const profile = db.collection("users").doc(uid)
  const handle = (await profile.get()).get("handle") ?? uid
  await getAuth().deleteUser(uid).catch((e: { code?: string }) => {
    if (e.code !== "auth/user-not-found") throw e
  })
  await profile.delete()
  await leaveStudioProjects(uid)
  await audit(caller.uid, actorName(caller), "Deleted account", `@${handle}`)
  return { ok: true }
})

/**
 * Self-service account deletion from the mobile app (required by the App Store and Google Play). Deletes the caller's
 * profile, releases their @handle and deletes their Firebase Auth user. Team accounts (an admin role in the auth
 * claim) and the church account are refused: an owner removes those from the admin. Hymns a composer uploaded are
 * left as they are, as the app tells them; the church removes them on request.
 */
export const deleteMyAccount = onCall(CALL_OPTIONS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const uid = req.auth.uid
  await refuseIfProtected(uid, "delete")
  if (req.auth.token.role) {
    throw new HttpsError("failed-precondition", "Team accounts are removed by an owner from the Exalto admin.")
  }

  const profile = db.collection("users").doc(uid)
  const handle = ((await profile.get()).get("handle") as string | undefined) || ""
  if (handle) {
    const claim = db.collection("handles").doc(handle)
    if ((await claim.get()).get("uid") === uid) await claim.delete()
  }
  await db.recursiveDelete(profile.collection("playlists"))
  await profile.delete()
  await db.collection("composers").doc(uid).delete()
  await db.collection("composerRequests").doc(uid).delete()
  await leaveStudioProjects(uid)
  await getAuth().deleteUser(uid).catch((e: { code?: string }) => {
    if (e.code !== "auth/user-not-found") throw e
  })
  await audit(uid, handle ? `@${handle}` : uid, "Deleted own account", `@${handle || uid}`)
  return { ok: true }
})

/**
 * Invites someone to the Exalto team by Google email (`members/{email}`). If they already have an account the
 * role applies now; otherwise it applies the first time they sign in to the admin or Hymn Studio (acceptInvite).
 */
export const inviteMember = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const { email: raw, role } = (req.data ?? {}) as { email?: string; role?: Role }
  const email = normalizeEmail(raw ?? "")
  if (!isEmail(email)) throw new HttpsError("invalid-argument", "Enter a valid email address.")
  if (!role || !INVITE_ROLES.includes(role)) throw new HttpsError("invalid-argument", `You can invite people as: ${INVITE_ROLES.join(", ")}.`)
  if (PROTECTED_EMAILS.includes(email)) throw new HttpsError("failed-precondition", `${email} is the church account and is always owner.`)
  if (email === caller.token.email?.toLowerCase()) throw new HttpsError("failed-precondition", "You can't invite yourself.")

  const existing = await getAuth().getUserByEmail(email).catch(() => null)
  if (existing) await refuseIfOwnerTarget(caller, existing.uid, "change the role of")
  const member = db.collection("members").doc(email)
  await member.set({
    email,
    role,
    status: existing ? "active" : "invited",
    invitedBy: caller.uid,
    invitedByName: actorName(caller),
    invitedAt: FieldValue.serverTimestamp(),
    ...(existing ? { uid: existing.uid, acceptedAt: FieldValue.serverTimestamp() } : {}),
  })
  if (existing) await applyRole(existing.uid, role)
  await audit(caller.uid, actorName(caller), `Invited as ${role}`, email)
  return { ok: true, status: existing ? "active" : "invited" }
})

/** Cancels an invite that hasn't been used yet. People already on the team are changed with setUserRole. */
export const revokeInvite = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const email = normalizeEmail(((req.data ?? {}) as { email?: string }).email ?? "")
  if (!isEmail(email)) throw new HttpsError("invalid-argument", "Expected { email }.")
  const member = db.collection("members").doc(email)
  const snap = await member.get()
  if (!snap.exists || snap.get("status") !== "invited") throw new HttpsError("failed-precondition", "There's no pending invite for that email.")
  await member.delete()
  await audit(caller.uid, actorName(caller), "Cancelled invite", email)
  return { ok: true }
})

/** Called by the admin and Studio after sign-in: applies a pending invite for the caller's verified email. */
export const acceptInvite = onCall(CALL_OPTIONS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const email = req.auth.token.email?.toLowerCase()
  if (!email || req.auth.token.email_verified !== true) return { role: null }
  const member = db.collection("members").doc(email)
  const snap = await member.get()
  if (!snap.exists || snap.get("status") !== "invited") return { role: null }
  const role = snap.get("role") as Role
  if (!INVITE_ROLES.includes(role)) return { role: null }
  await applyRole(req.auth.uid, role)
  await member.update({ status: "active", uid: req.auth.uid, acceptedAt: FieldValue.serverTimestamp() })
  await audit(req.auth.uid, (req.auth.token.name as string) ?? email, `Joined the team as ${role}`, email)
  return { role }
})

/**
 * The sign-in email of one account, for picking an existing person as a tester (admin → Features → Testers).
 * Profiles made in the mobile app don't keep the email, so it comes from Firebase Auth. Owners and admins only.
 * `verified`: whether the apps can match the person's tester entry (the rules need a verified email).
 */
export const getUserEmail = onCall(CALL_OPTIONS, async (req) => {
  requireManager(req)
  const { uid } = (req.data ?? {}) as { uid?: string }
  if (!uid || typeof uid !== "string") throw new HttpsError("invalid-argument", "Expected { uid }.")
  const user = await getAuth().getUser(uid).catch(() => null)
  if (!user) throw new HttpsError("not-found", "This account no longer exists.")
  return { email: user.email?.toLowerCase() ?? null, verified: user.emailVerified === true }
})

// ---- Shared Hymn Studio projects (`studioProjects/{id}`, see firestore.rules). Studio creates the project and
// syncs its hymns; who is in it changes only here, so an invite can be checked and no email ever reaches a client.

const MAX_PROJECT_MEMBERS = 20

/** Same test as Studio's sign-in: a content role, an approved composer, or an entry on the Studio access list. */
async function hasStudioAccess(uid: string) {
  const user = await getAuth().getUser(uid).catch(() => null)
  if (!user || user.disabled) return false
  const claims = user.customClaims ?? {}
  if (["owner", "admin", "editor"].includes(claims.role) || claims.composer === true) return true
  const email = user.email?.toLowerCase()
  if (!email || !user.emailVerified) return false
  return (await db.collection("studioAccess").doc(email).get()).exists
}

/** The project, if the caller owns it. */
async function ownedProject(req: CallableRequest, projectId: unknown) {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  if (typeof projectId !== "string" || !/^[A-Za-z0-9_-]{1,60}$/.test(projectId)) throw new HttpsError("invalid-argument", "Expected { projectId }.")
  const ref = db.collection("studioProjects").doc(projectId)
  const snap = await ref.get()
  // (the same answer whether it doesn't exist or isn't theirs)
  if (!snap.exists || snap.get("ownerUid") !== req.auth.uid) throw new HttpsError("permission-denied", "Only the project's owner can do this.")
  return { ref, snap, auth: req.auth }
}

async function deleteProject(ref: FirebaseFirestore.DocumentReference) {
  await getStorage().bucket().deleteFiles({ prefix: `studioProjects/${ref.id}/` })
  await db.recursiveDelete(ref)
}

/** Takes someone out of a project and frees any hymn they had locked. */
async function removeMember(ref: FirebaseFirestore.DocumentReference, uid: string) {
  await ref.update({ memberUids: FieldValue.arrayRemove(uid), [`members.${uid}`]: FieldValue.delete() })
  const locked = await ref.collection("hymns").where("lock.uid", "==", uid).get()
  await Promise.all(locked.docs.map((d) => d.ref.update({ lock: null })))
}

/** An account is being deleted: the shared projects it owns go with it (members keep their own copies); it leaves the rest. */
async function leaveStudioProjects(uid: string) {
  const projects = await db.collection("studioProjects").where("memberUids", "array-contains", uid).get()
  for (const p of projects.docs) {
    if (p.get("ownerUid") === uid) await deleteProject(p.ref)
    else await removeMember(p.ref, uid)
  }
}

/**
 * Adds someone to a shared Studio project, found by @handle or by sign-in email. Only the project's owner, and
 * only people who can open Hymn Studio. Returns their name and @handle for the member list, never their email;
 * "no such person" and "no Studio access" give the same answer, so this can't be used to test which emails have accounts.
 */
export const shareStudioProject = onCall(CALL_OPTIONS, async (req) => {
  const { ref, snap, auth } = await ownedProject(req, (req.data ?? {}).projectId)
  const raw = (req.data ?? {}).who
  const who = typeof raw === "string" ? raw.trim().toLowerCase() : ""
  if (!who || who.length > 200) throw new HttpsError("invalid-argument", "Enter an @handle or an email.")

  let uid: string | null = null
  if (isEmail(who)) uid = (await getAuth().getUserByEmail(who).catch(() => null))?.uid ?? null
  else {
    const handle = who.replace(/^@/, "")
    if (/^[a-z0-9_.]{3,20}$/.test(handle)) uid = ((await db.collection("handles").doc(handle).get()).get("uid") as string | undefined) ?? null
  }
  if (uid === auth.uid) throw new HttpsError("failed-precondition", "You're already in this project.")
  if (!uid || !(await hasStudioAccess(uid))) throw new HttpsError("not-found", "Nobody with Hymn Studio access matches that.")

  const profile = await db.collection("users").doc(uid).get()
  const member = {
    name: String(profile.get("displayName") || (await getAuth().getUser(uid)).displayName || "Studio user").slice(0, 80),
    handle: String(profile.get("handle") || "").slice(0, 20),
  }
  const memberUids = (snap.get("memberUids") as string[] | undefined) ?? []
  if (memberUids.includes(uid)) return { ok: true, uid, ...member, already: true }
  if (memberUids.length >= MAX_PROJECT_MEMBERS) throw new HttpsError("resource-exhausted", `A project can have up to ${MAX_PROJECT_MEMBERS} people.`)
  await ref.update({
    memberUids: FieldValue.arrayUnion(uid),
    [`members.${uid}`]: { ...member, role: "editor", addedBy: auth.uid, addedAt: FieldValue.serverTimestamp() },
  })
  return { ok: true, uid, ...member, already: false }
})

/** The owner removes a member, or a member leaves ({ uid } omitted or their own). The owner can't leave: they stop sharing instead. */
export const removeStudioProjectMember = onCall(CALL_OPTIONS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const { projectId, uid: target } = (req.data ?? {}) as { projectId?: string; uid?: string }
  if (typeof projectId !== "string" || !/^[A-Za-z0-9_-]{1,60}$/.test(projectId)) throw new HttpsError("invalid-argument", "Expected { projectId }.")
  const uid = typeof target === "string" && target ? target : req.auth.uid
  const ref = db.collection("studioProjects").doc(projectId)
  const snap = await ref.get()
  const memberUids = (snap.get("memberUids") as string[] | undefined) ?? []
  if (!snap.exists || !memberUids.includes(req.auth.uid)) throw new HttpsError("permission-denied", "You're not in this project.")
  const owner = snap.get("ownerUid") as string
  if (uid !== req.auth.uid && owner !== req.auth.uid) throw new HttpsError("permission-denied", "Only the project's owner can remove someone else.")
  if (uid === owner) throw new HttpsError("failed-precondition", "The owner can't leave a project; stop sharing it instead.")
  if (memberUids.includes(uid)) await removeMember(ref, uid)
  return { ok: true }
})

/** The owner stops sharing: the shared copy (project, hymn docs and files) is deleted. Everyone keeps what is on their computer. */
export const deleteStudioProject = onCall(CALL_OPTIONS, async (req) => {
  const { ref } = await ownedProject(req, (req.data ?? {}).projectId)
  await deleteProject(ref)
  return { ok: true }
})

/**
 * Nightly totals for the admin Dashboard's trend charts: one doc per day, `stats/{YYYY-MM-DD}` (Chicago time).
 * Only counts, never who. Run by Cloud Scheduler (no public URL, nothing to invoke from the apps). Costs about
 * 7 reads a night; the admin reads up to 90 of these docs per Dashboard load. Readable by admin roles only.
 */
export const dailyStats = onSchedule(
  { schedule: "every day 03:00", timeZone: "America/Chicago", region: "us-central1", maxInstances: 1 },
  async () => {
    const day = 24 * 60 * 60 * 1000
    const since = (days: number) => new Date(Date.now() - days * day)
    const n = async (q: FirebaseFirestore.Query) => (await q.count().get()).data().count
    const users = db.collection("users")
    const hymns = db.collection("hymns")
    const [usersTotal, active7, active30, hymnsTotal, published] = await Promise.all([
      n(users),
      n(users.where("lastActiveAt", ">=", since(7))),
      n(users.where("lastActiveAt", ">=", since(30))),
      n(hymns),
      n(hymns.where("status", "==", "published")),
    ])
    // The date the numbers describe: "yesterday" in Chicago, since this runs just after midnight there.
    const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(since(1))
    await db.collection("stats").doc(date).set({
      date,
      users: usersTotal,
      active7,
      active30,
      hymns: hymnsTotal,
      published,
      at: FieldValue.serverTimestamp(),
    })
  },
)

/**
 * The app catalog: every published hymn, copied into a few `catalog/hymns-NN` docs so the mobile and web app can
 * load the whole hymnal in ~16 reads instead of one read per hymn, and `catalog/meta` with each chunk's version so
 * a launch with nothing new costs 1 read. Kept up to date here, from every write to `hymns` (admin, Studio and the
 * app's editor alike), so none of them write it. Read by exalto/src/context/hymns-context.tsx.
 *
 * Chunk docs: `{ hymns: { [hymnId]: <hymn fields> }, updatedAt }`. Meta: `{ chunks: { [chunkId]: version }, updatedAt }`.
 * A hymn always lands in the same chunk (a hash of its id). Changing CATALOG_CHUNKS needs `rebuildCatalog` afterwards.
 */
const CATALOG_CHUNKS = 16
/** Kept out of the catalog: bookkeeping the app doesn't show. */
const CATALOG_SKIP = new Set(["status", "createdAt", "createdBy", "updatedAt", "updatedBy"])
const catalog = db.collection("catalog")
const catalogMeta = catalog.doc("meta")

function chunkOf(hymnId: string) {
  // FNV-1a: stable across deploys and runtimes.
  let h = 0x811c9dc5
  for (let i = 0; i < hymnId.length; i++) h = Math.imul(h ^ hymnId.charCodeAt(i), 0x01000193)
  return `hymns-${String((h >>> 0) % CATALOG_CHUNKS).padStart(2, "0")}`
}

function catalogEntry(d: DocumentData) {
  return Object.fromEntries(Object.entries(d).filter(([k]) => !CATALOG_SKIP.has(k)))
}

export const syncHymnToCatalog = onDocumentWritten(
  { document: "hymns/{hymnId}", region: "us-central1", maxInstances: 10, retry: true },
  async (event) => {
    const id = event.params.hymnId
    // Read the hymn as it is now rather than trusting the event: events can arrive out of order.
    const now = await db.collection("hymns").doc(id).get()
    const published = now.exists && now.get("status") === "published"
    const wasPublished = event.data?.before.exists && event.data.before.get("status") === "published"
    if (!published && !wasPublished) return
    const chunk = chunkOf(id)
    const value = published ? catalogEntry(now.data()!) : FieldValue.delete()
    const batch = db.batch()
    batch.update(catalog.doc(chunk), new FieldPath("hymns", id), value, "updatedAt", FieldValue.serverTimestamp())
    batch.set(catalogMeta, { chunks: { [chunk]: FieldValue.increment(1) }, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
    try {
      await batch.commit()
    } catch (e) {
      // 5 = NOT_FOUND: the catalog hasn't been built yet (rebuildCatalog makes every chunk). Don't start a partial
      // one: the app would take it for the whole hymnal. Until the rebuild, the app reads `hymns` as before.
      if ((e as { code?: number }).code !== 5) throw e
      logger.warn("Catalog chunk missing; run rebuildCatalog", { chunk, hymnId: id })
    }
  },
)

/**
 * Rebuilds the whole catalog from `hymns` (one read per published hymn). Run once after the first deploy, and as a
 * repair if the catalog ever looks wrong. Admin → Hymns → "Rebuild app catalog". Owners and admins only.
 */
export const rebuildCatalog = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const snap = await db.collection("hymns").where("status", "==", "published").get()
  const chunks = new Map<string, Record<string, DocumentData>>()
  for (let i = 0; i < CATALOG_CHUNKS; i++) chunks.set(`hymns-${String(i).padStart(2, "0")}`, {})
  for (const d of snap.docs) chunks.get(chunkOf(d.id))![d.id] = catalogEntry(d.data())
  const batch = db.batch()
  for (const [chunk, hymns] of chunks) batch.set(catalog.doc(chunk), { hymns, updatedAt: FieldValue.serverTimestamp() })
  // Chunks left from a larger CATALOG_CHUNKS drop out of meta, so the app forgets them.
  const old = ((await catalogMeta.get()).get("chunks") ?? {}) as Record<string, number>
  const versions = Object.fromEntries([...chunks.keys()].map((c) => [c, (old[c] ?? 0) + 1]))
  batch.set(catalogMeta, { chunks: versions, updatedAt: FieldValue.serverTimestamp(), rebuiltAt: FieldValue.serverTimestamp() })
  await batch.commit()
  const sizes = [...chunks.values()].map((h) => JSON.stringify(h).length)
  logger.info("Catalog rebuilt", { hymns: snap.size, largestChunkBytes: Math.max(...sizes) })
  await audit(caller.uid, actorName(caller), "catalog.rebuild", `${snap.size} hymns`)
  return { hymns: snap.size, largestChunkBytes: Math.max(...sizes) }
})
