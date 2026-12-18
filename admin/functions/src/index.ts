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
import { getAuth, type DecodedIdToken, type UserRecord } from "firebase-admin/auth"
import { FieldPath, FieldValue, getFirestore, Timestamp, type DocumentData } from "firebase-admin/firestore"
import { getStorage } from "firebase-admin/storage"
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https"
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore"
import { logger } from "firebase-functions/v2"
import { SMTP_PASSWORD, sendVerificationEmail, sendWelcome, type Locale } from "./email.js"
import { onSchedule } from "firebase-functions/v2/scheduler"
import { Expo, type ExpoPushMessage } from "expo-server-sdk"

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
  await releasePushTokens(uid)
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
  await releasePushTokens(uid)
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

// ---- Email verification on profiles (`users/{uid}.emailVerified` + `emailVerifiedAt`). Clients can't write these
// (firestore.rules); they're copied here from Firebase Auth, which is the only source of truth. Google and Apple
// accounts count as verified: those providers vouch for the address. `emailVerifiedAt` is when Exalto first saw the
// account verified, not the moment the link was clicked (Auth doesn't record that).

const isVerified = (u: UserRecord) => u.emailVerified === true || u.providerData.some((p) => p.providerId !== "password")

/** The fields to write for this account, or null when the profile already says the same thing. */
function verificationUpdate(u: UserRecord, current: DocumentData | undefined): DocumentData | null {
  const verified = isVerified(u)
  if (current?.emailVerified === verified && (!verified || current?.emailVerifiedAt)) return null
  return {
    emailVerified: verified,
    emailVerifiedAt: verified ? (current?.emailVerifiedAt ?? FieldValue.serverTimestamp()) : null,
  }
}

/**
 * Called by the mobile app after the person taps "I've verified" (and whenever its profile disagrees with Auth).
 * Updates only the caller's own existing profile; returns what Auth says.
 */
export const syncEmailVerified = onCall(CALL_OPTIONS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const user = await getAuth().getUser(req.auth.uid)
  const ref = db.collection("users").doc(req.auth.uid)
  const snap = await ref.get()
  // No profile yet: the app creates it, and stampEmailVerified fills these in then.
  if (snap.exists) {
    const update = verificationUpdate(user, snap.data())
    if (update) await ref.update(update)
  }
  return { emailVerified: isVerified(user) }
})

/** New profiles (mobile app, Studio, old app versions) get the field straight away. */
export const stampEmailVerified = onDocumentCreated(
  { document: "users/{uid}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    const user = await getAuth().getUser(event.params.uid).catch(() => null)
    if (!user || !event.data) return
    const update = verificationUpdate(user, event.data.data())
    if (update) await event.data.ref.update(update)
  },
)

/**
 * Walks every Firebase Auth account and writes `emailVerified` on the profiles that exist (no profile is created).
 * Run once after the first deploy, then any time as a repair. Admin → Users → "Sync verification". Owners and admins.
 */
export const backfillEmailVerified = onCall({ ...CALL_OPTIONS, timeoutSeconds: 540 }, async (req) => {
  const caller = requireManager(req)
  const users = db.collection("users")
  let pageToken: string | undefined
  let accounts = 0, updated = 0, verified = 0
  do {
    const page = await getAuth().listUsers(1000, pageToken)
    pageToken = page.pageToken
    const records = page.users
    accounts += records.length
    verified += records.filter(isVerified).length
    for (let i = 0; i < records.length; i += 300) {
      const slice = records.slice(i, i + 300)
      const snaps = await db.getAll(...slice.map((u) => users.doc(u.uid)), { fieldMask: ["emailVerified", "emailVerifiedAt"] })
      const batch = db.batch()
      let writes = 0
      snaps.forEach((snap, j) => {
        if (!snap.exists) return
        const update = verificationUpdate(slice[j], snap.data())
        if (!update) return
        batch.update(snap.ref, update)
        writes++
      })
      if (writes) await batch.commit()
      updated += writes
    }
  } while (pageToken)
  logger.info("Email verification backfilled", { accounts, verified, updated })
  await audit(caller.uid, actorName(caller), "users.backfillEmailVerified", `${updated} profiles updated`)
  return { accounts, verified, updated }
})

/**
 * The mobile and web app's "send me the verification email" (right after sign-up, and its Resend button). Sends
 * Exalto's own email (./email.ts) in the app's language. At most once a minute per account.
 */
export const sendMyVerificationEmail = onCall({ ...CALL_OPTIONS, secrets: [SMTP_PASSWORD] }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const uid = req.auth.uid
  const locale: Locale = (req.data as { locale?: string } | null)?.locale === "en" ? "en" : "es"
  const user = await getAuth().getUser(uid)
  if (isVerified(user)) return { sent: false, reason: "verified" }
  if (!user.email) throw new HttpsError("failed-precondition", "This account has no email address.")
  const ref = db.collection("users").doc(uid)
  const snap = await ref.get()
  const last = (snap.get("verifyEmailSentAt") as Timestamp | undefined)?.toMillis() ?? 0
  if (Date.now() - last < 60_000) throw new HttpsError("resource-exhausted", "An email was sent less than a minute ago.")
  try {
    await sendVerificationEmail(uid, locale)
  } catch (e) {
    logger.warn("Verification email failed", { uid, message: e instanceof Error ? e.message : String(e) })
    throw new HttpsError("internal", "The verification email couldn't be sent.")
  }
  // Only on an existing profile: a doc made here would skip the app's own profile setup (ensureProfile).
  if (snap.exists) await ref.update({ verifyEmailSentAt: FieldValue.serverTimestamp() })
  return { sent: true }
})

/**
 * The welcome email, sent once by the app right after a new account's first sign-in (email sign-up: with the confirm
 * button; Google / Apple: just the welcome). Only for accounts made in the last hour, and once per account:
 * `welcomeEmails/{uid}` (functions only, no client access) records that it went out.
 */
export const sendWelcomeEmail = onCall({ ...CALL_OPTIONS, secrets: [SMTP_PASSWORD] }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  const uid = req.auth.uid
  const locale: Locale = (req.data as { locale?: string } | null)?.locale === "en" ? "en" : "es"
  const user = await getAuth().getUser(uid)
  if (!user.email) return { sent: false, reason: "no-email" }
  if (Date.now() - Date.parse(user.metadata.creationTime) > 60 * 60_000) return { sent: false, reason: "not-new" }
  const marker = db.collection("welcomeEmails").doc(uid)
  try {
    await marker.create({ at: FieldValue.serverTimestamp(), locale })
  } catch {
    return { sent: false, reason: "already-sent" }
  }
  try {
    const { withConfirm } = await sendWelcome(uid, locale)
    if (withConfirm) {
      const ref = db.collection("users").doc(uid)
      if ((await ref.get()).exists) await ref.update({ verifyEmailSentAt: FieldValue.serverTimestamp() })
    }
    return { sent: true, withConfirm }
  } catch (e) {
    await marker.delete().catch(() => {}) // Let a retry send it.
    logger.warn("Welcome email failed", { uid, message: e instanceof Error ? e.message : String(e) })
    throw new HttpsError("internal", "The welcome email couldn't be sent.")
  }
})

/** Don't email the same person again within this time; new sign-ups already got one from the app. */
const VERIFY_RESEND_GAP_MS = 7 * 24 * 60 * 60 * 1000
const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000
/** Per run, to stay well inside Firebase's daily email limit. Run again for the rest. */
const MAX_VERIFY_SENDS = 200

/**
 * Batch "verify your email" for email/password accounts that still aren't verified (e.g. made before sign-up sent
 * the link). Skips disabled accounts, accounts without a profile, accounts under a day old and anyone emailed in the
 * last 7 days (`users/{uid}.verifyEmailSentAt`). `{ dryRun: true }` only counts. Language from the person's
 * phone (pushTokens locale), else Spanish. Admin → Users → "Resend verification". Owners and admins.
 *
 * `{ uid }` sends to that one account (Users → row menu → "Resend verification email"), skipping the day/7-day
 * rules but not more than once a minute. Returns `{ sent: 1 }`, or `{ sent: 0, reason }` when there's nothing to send.
 */
const localeOf = async (uid: string): Promise<Locale> =>
  (await pushTokens.where("uid", "==", uid).select("locale").limit(1).get()).docs[0]?.get("locale") === "en" ? "en" : "es"

export const resendVerificationEmails = onCall({ ...CALL_OPTIONS, timeoutSeconds: 540, secrets: [SMTP_PASSWORD] }, async (req) => {
  const caller = requireManager(req)
  const { dryRun: dry, uid: one } = (req.data ?? {}) as { dryRun?: boolean; uid?: string }
  const dryRun = dry === true
  const users = db.collection("users")
  const now = Date.now()

  if (typeof one === "string" && one) {
    const u = await getAuth().getUser(one).catch(() => null)
    if (!u) throw new HttpsError("not-found", "This account no longer exists.")
    if (isVerified(u)) {
      const update = verificationUpdate(u, (await users.doc(one).get()).data())
      if (update) await users.doc(one).update(update).catch(() => {})
      return { sent: 0, reason: "verified" }
    }
    if (!u.email) return { sent: 0, reason: "no-email" }
    if (u.disabled) return { sent: 0, reason: "disabled" }
    const ref = users.doc(one)
    const last = ((await ref.get()).get("verifyEmailSentAt") as Timestamp | undefined)?.toMillis() ?? 0
    if (now - last < 60_000) return { sent: 0, reason: "just-sent" }
    try {
      await sendVerificationEmail(one, await localeOf(one))
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      logger.warn("Verification email failed", { uid: one, message })
      throw new HttpsError(/QUOTA|TOO_MANY|limit exceeded|5\.4\.5/i.test(message) ? "resource-exhausted" : "internal", `The email wasn't sent: ${message}`)
    }
    const profile = await ref.get()
    if (profile.exists) await ref.update({ verifyEmailSentAt: FieldValue.serverTimestamp() })
    const handle = (profile.get("handle") as string | undefined) || one
    await audit(caller.uid, actorName(caller), "Resent verification email", `@${handle}`)
    return { sent: 1 }
  }
  const eligible: UserRecord[] = []
  let pageToken: string | undefined
  do {
    const page = await getAuth().listUsers(1000, pageToken)
    pageToken = page.pageToken
    const candidates = page.users.filter(
      (u) => u.email && !u.disabled && !isVerified(u) && now - Date.parse(u.metadata.creationTime) > NEW_ACCOUNT_MS,
    )
    for (let i = 0; i < candidates.length; i += 300) {
      const slice = candidates.slice(i, i + 300)
      const snaps = await db.getAll(...slice.map((u) => users.doc(u.uid)), { fieldMask: ["verifyEmailSentAt"] })
      snaps.forEach((snap, j) => {
        const last = (snap.get("verifyEmailSentAt") as Timestamp | undefined)?.toMillis() ?? 0
        if (snap.exists && now - last > VERIFY_RESEND_GAP_MS) eligible.push(slice[j])
      })
    }
  } while (pageToken)

  if (dryRun) return { eligible: eligible.length, perRun: MAX_VERIFY_SENDS }

  let sent = 0, failed = 0
  for (const u of eligible.slice(0, MAX_VERIFY_SENDS)) {
    try {
      await sendVerificationEmail(u.uid, await localeOf(u.uid))
      await users.doc(u.uid).update({ verifyEmailSentAt: FieldValue.serverTimestamp() })
      sent++
    } catch (e) {
      failed++
      const message = e instanceof Error ? e.message : String(e)
      logger.warn("Verification email failed", { uid: u.uid, message })
      if (/QUOTA|TOO_MANY|limit exceeded|4\.7\.0|5\.4\.5/i.test(message)) break // Daily sending limit: stop and try again tomorrow.
    }
  }
  const remaining = eligible.length - sent - failed
  logger.info("Verification emails sent", { sent, failed, remaining })
  await audit(caller.uid, actorName(caller), "users.resendVerification", `${sent} emails sent`)
  return { sent, failed, remaining }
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
  const pick = (req.data ?? {}).uid
  const who = typeof raw === "string" ? raw.trim().toLowerCase() : ""
  const picked = typeof pick === "string" && /^[A-Za-z0-9]{1,128}$/.test(pick) ? pick : null
  if (!picked && (!who || who.length > 200)) throw new HttpsError("invalid-argument", "Enter an @handle or an email.")

  // picked: a uid chosen from listStudioPeople's list (still checked below)
  let uid: string | null = picked
  if (!picked && isEmail(who)) uid = (await getAuth().getUserByEmail(who).catch(() => null))?.uid ?? null
  else if (!picked) {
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

/**
 * The people a project owner can add: everyone who can open Hymn Studio (roles, composers, the studioAccess list),
 * minus the caller. Only name, @handle and uid, never emails. Only for callers who have Studio access themselves.
 * Reads every Auth user once (fine at this app's size) plus one users doc per person listed.
 */
export const listStudioPeople = onCall(CALL_OPTIONS, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.")
  if (!(await hasStudioAccess(req.auth.uid))) throw new HttpsError("permission-denied", "Hymn Studio access needed.")
  const allowed = new Set((await db.collection("studioAccess").select().get()).docs.map((d) => d.id.toLowerCase()))
  const found: { uid: string; authName: string }[] = []
  let pageToken: string | undefined
  do {
    const page = await getAuth().listUsers(1000, pageToken)
    for (const u of page.users) {
      if (u.disabled || u.uid === req.auth.uid) continue
      const claims = u.customClaims ?? {}
      const email = u.email?.toLowerCase()
      const ok =
        ["owner", "admin", "editor"].includes(claims.role) || claims.composer === true || (!!email && u.emailVerified && allowed.has(email))
      if (ok) found.push({ uid: u.uid, authName: u.displayName ?? "" })
    }
    pageToken = page.pageToken
  } while (pageToken)
  const profiles = found.length ? await db.getAll(...found.map((f) => db.collection("users").doc(f.uid))) : []
  const people = found.map((f, i) => ({
    uid: f.uid,
    name: String(profiles[i]?.get("displayName") || f.authName || "Studio user").slice(0, 80),
    handle: String(profiles[i]?.get("handle") || "").slice(0, 20),
  }))
  people.sort((a, b) => a.name.localeCompare(b.name))
  return { people: people.slice(0, 500) }
})

/**
 * Every Exalto account for the admin's Studio access page: name, @handle, sign-in email and whether it can already
 * open Hymn Studio (team role, composer, or on the studioAccess list). Owners and admins only. Reads every Auth user
 * once plus one users doc per account (fine at this app's size); the page searches the result on the client.
 */
export const listExaltoUsers = onCall(CALL_OPTIONS, async (req) => {
  requireManager(req)
  const allowed = new Set((await db.collection("studioAccess").select().get()).docs.map((d) => d.id.toLowerCase()))
  const found: UserRecord[] = []
  let pageToken: string | undefined
  do {
    const page = await getAuth().listUsers(1000, pageToken)
    found.push(...page.users.filter((u) => !u.disabled))
    pageToken = page.pageToken
  } while (pageToken)
  const profiles = found.length ? await db.getAll(...found.map((u) => db.collection("users").doc(u.uid))) : []
  const users = found.map((u, i) => {
    const claims = u.customClaims ?? {}
    const email = u.email?.toLowerCase() ?? null
    const role = typeof claims.role === "string" ? claims.role : null
    const access: "role" | "composer" | "list" | null = ["owner", "admin", "editor"].includes(role ?? "")
      ? "role"
      : claims.composer === true
        ? "composer"
        : email && allowed.has(email)
          ? "list"
          : null
    return {
      uid: u.uid,
      name: String(profiles[i]?.get("displayName") || u.displayName || "").slice(0, 80),
      handle: String(profiles[i]?.get("handle") || "").slice(0, 20),
      email,
      verified: isVerified(u),
      role,
      access,
      createdAt: u.metadata.creationTime ? Date.parse(u.metadata.creationTime) : null,
    }
  })
  users.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
  return { users }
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

/**
 * Most liked hymns (admin Dashboard): `likeCounts/summary` = `{ hymns: { [hymnId]: count }, accounts, updatedAt }`,
 * so the Dashboard reads one doc instead of every user. Kept in step from each `users/{uid}` write by adding or
 * taking away only what changed in that person's `favorites`. Profiles are written often (lastActiveAt), but a write
 * that doesn't touch favorites returns before any Firestore call.
 *
 * No retries: a retried increment would count twice. If the counts ever drift, `recountLikes` starts them over.
 */
const likeSummary = db.collection("likeCounts").doc("summary")
const favoritesOf = (d: DocumentData | undefined) =>
  new Set(Array.isArray(d?.favorites) ? (d.favorites as unknown[]).filter((x): x is string => typeof x === "string" && x !== "") : [])

export const syncLikeCounts = onDocumentWritten(
  { document: "users/{uid}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    const before = favoritesOf(event.data?.before.data())
    const after = favoritesOf(event.data?.after.data())
    const added = [...after].filter((id) => !before.has(id))
    const removed = [...before].filter((id) => !after.has(id))
    if (!added.length && !removed.length) return
    const changes: unknown[] = []
    for (const id of added) changes.push(new FieldPath("hymns", id), FieldValue.increment(1))
    for (const id of removed) changes.push(new FieldPath("hymns", id), FieldValue.increment(-1))
    const accounts = (after.size > 0 ? 1 : 0) - (before.size > 0 ? 1 : 0)
    if (accounts) changes.push("accounts", FieldValue.increment(accounts))
    try {
      const [first, firstValue, ...rest] = changes
      await likeSummary.update(first as FieldPath, firstValue, ...rest, "updatedAt", FieldValue.serverTimestamp())
    } catch (e) {
      // 5 = NOT_FOUND: not counted yet. recountLikes makes the doc; until then there's nothing to keep in step.
      if ((e as { code?: number }).code !== 5) throw e
      logger.warn("likeCounts/summary missing; run recountLikes")
    }
  },
)

/** Counts every account's likes from scratch (one read per user). Admin Dashboard → Most liked → Recount. */
export const recountLikes = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const snap = await db.collection("users").select("favorites").get()
  const hymns: Record<string, number> = {}
  let accounts = 0
  for (const d of snap.docs) {
    const favs = favoritesOf(d.data())
    if (favs.size) accounts++
    for (const id of favs) hymns[id] = (hymns[id] ?? 0) + 1
  }
  await likeSummary.set({ hymns, accounts, updatedAt: FieldValue.serverTimestamp(), recountedAt: FieldValue.serverTimestamp() })
  await audit(caller.uid, actorName(caller), "likes.recount", `${accounts} accounts`)
  return { accounts, hymns: Object.keys(hymns).length }
})

// ── Push notifications ──────────────────────────────────────────────────────────────────────────────────────────
//
// Devices register in `pushTokens/{expoPushToken}` → { token, platform, locale, uid|null, updatedAt } (written by the
// mobile app, exalto/src/lib/push.ts; nobody can read them from a client). Announcements go out through the Expo push
// service (APNs + FCM v1 with the credentials uploaded to EAS).
//
// Each announcement is one `pushSends/{id}` doc (the admin's history), with `status`:
//   scheduled → (runPushQueue claims it) sending → sent, or scheduled → cancelled.
// While scheduled it carries `dueAt`; the field is removed when it's claimed or cancelled, so "what's due" is a single
// range query and the admin lists pending ones with orderBy("dueAt"). Ticket ids wait in `pushSends/{id}/receipts/*`
// until runPushQueue reads the receipts and deletes tokens Expo says are no longer registered.

const expo = new Expo()
/** Android channel the app creates (PUSH_CHANNEL in exalto/src/lib/push.ts). */
const PUSH_CHANNEL = "announcements"
const pushTokens = db.collection("pushTokens")
const pushSends = db.collection("pushSends")
/** How far ahead an announcement can be scheduled. */
const MAX_SCHEDULE_MS = 90 * 24 * 60 * 60 * 1000

/** `hymnId` or `hymnalId`: what opens when the notification is tapped (a hymn wins if both are set). */
type PushContent = { title: string; body: string; titleEn: string | null; bodyEn: string | null; hymnId: string | null; hymnalId?: string | null }

/** Deleting an account keeps announcements coming to its devices, no longer tied to it. */
async function releasePushTokens(uid: string) {
  const snap = await pushTokens.where("uid", "==", uid).get()
  await Promise.all(snap.docs.map((d) => d.ref.update({ uid: null })))
}

const cleanText = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "")

async function publishedHymn(id: string) {
  const hymn = await db.collection("hymns").doc(id).get()
  return hymn.exists && hymn.get("status") === "published"
}

/** Built-in hymnals (admin/src/lib/hymnals.ts) the app shows even without a `hymnals` doc. */
const BUILT_IN_HYMNALS = ["idc-himnario", "canticos-espirituales", "community"]

/** A hymnal the app shows: its doc isn't hidden, or it's a built-in one with no doc yet. */
async function visibleHymnal(id: string) {
  const h = await db.collection("hymnals").doc(id).get()
  return h.exists ? h.get("visible") !== false : BUILT_IN_HYMNALS.includes(id)
}

/** A registered device, as `deliver` hands it to the function that writes its message. */
type PushDevice = { token: string; locale: "es" | "en"; uid: string | null }
type PushMessage = { title: string; body: string; hymnId: string | null; hymnalId?: string | null }

/** The same announcement for everyone, in English on devices set to English when it was written in English. */
const sameFor = (content: PushContent) => (d: PushDevice): PushMessage => {
  const en = d.locale === "en" && content.titleEn && content.bodyEn
  return { title: en ? content.titleEn! : content.title, body: en ? content.bodyEn! : content.body, hymnId: content.hymnId, hymnalId: content.hymnalId ?? null }
}

/**
 * Sends to every registered device (or one account's), stores the tickets and the counts on the send doc.
 * `messageFor` writes each device's message, or returns null to skip the device.
 */
async function deliver(send: FirebaseFirestore.DocumentReference, messageFor: (d: PushDevice) => PushMessage | null, onlyUid: string | null) {
  const snap = await (onlyUid ? pushTokens.where("uid", "==", onlyUid) : pushTokens).select("locale", "uid").get()
  const messages: ExpoPushMessage[] = []
  for (const d of snap.docs) {
    const token = d.id
    if (!Expo.isExpoPushToken(token)) continue
    const uid = d.get("uid")
    const m = messageFor({ token, locale: d.get("locale") === "en" ? "en" : "es", uid: typeof uid === "string" ? uid : null })
    if (!m) continue
    messages.push({
      to: token,
      title: m.title,
      body: m.body,
      // App 3.2 and later open these; older ones ignore hymnalId.
      data: m.hymnId ? { hymnId: m.hymnId } : m.hymnalId ? { hymnalId: m.hymnalId } : {},
      sound: "default",
      channelId: PUSH_CHANNEL,
      priority: "high",
    })
  }

  let sent = 0
  let failed = 0
  let removed = 0
  const tickets: Record<string, string> = {} // ticket id → token, for the receipts
  for (const chunk of expo.chunkPushNotifications(messages)) {
    try {
      const results = await expo.sendPushNotificationsAsync(chunk)
      for (let i = 0; i < results.length; i++) {
        const r = results[i]
        const token = chunk[i].to as string
        if (r.status === "ok") {
          sent++
          tickets[r.id] = token
        } else {
          failed++
          if (r.details?.error === "DeviceNotRegistered") {
            await pushTokens.doc(token).delete()
            removed++
          } else logger.warn("push ticket error", r.details?.error ?? r.message)
        }
      }
    } catch (e) {
      failed += chunk.length
      logger.error("push chunk failed", e)
    }
  }

  const ids = Object.keys(tickets)
  for (let i = 0; i < ids.length; i += 1000) {
    const part = Object.fromEntries(ids.slice(i, i + 1000).map((id) => [id, tickets[id]]))
    await send.collection("receipts").doc(String(i / 1000)).set({ tickets: part })
  }
  await send.update({
    status: "sent",
    devices: messages.length,
    sent,
    failed,
    removed,
    pendingReceipts: ids.length > 0,
    sentAt: FieldValue.serverTimestamp(),
  })
  return { devices: messages.length, sent, failed, removed }
}

/**
 * Admin → Notifications: sends an announcement to every registered device now, or schedules it (`sendAt`, epoch ms,
 * up to 90 days ahead; runPushQueue sends it within about 5 minutes of that time). With `onlyMe` it goes right away
 * to the caller's own signed-in devices, to try it first; with `toTesters` it goes right away to everyone on the
 * testers list (admin → System → Features → Testers, any feature), signed in on a device with announcements on. Spanish text is required; devices set to English get the
 * English text when it's given. An optional published hymn, or else a visible hymnal, opens when it's tapped.
 * Owners and admins only.
 */
export const sendPush = onCall({ ...CALL_OPTIONS, timeoutSeconds: 540 }, async (req) => {
  const caller = requireManager(req)
  const data = (req.data ?? {}) as Record<string, unknown>
  const content: PushContent = {
    title: cleanText(data.title, 65),
    body: cleanText(data.body, 240),
    titleEn: cleanText(data.titleEn, 65) || null,
    bodyEn: cleanText(data.bodyEn, 240) || null,
    hymnId: null,
    hymnalId: null,
  }
  const onlyMe = data.onlyMe === true
  const toTesters = !onlyMe && data.toTesters === true
  if (!content.title || !content.body) throw new HttpsError("invalid-argument", "Write a title and a message.")
  if (Boolean(content.titleEn) !== Boolean(content.bodyEn)) throw new HttpsError("invalid-argument", "Write both the English title and message, or neither.")

  if (data.hymnId != null && data.hymnId !== "") {
    if (typeof data.hymnId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(data.hymnId)) throw new HttpsError("invalid-argument", "Unknown hymn.")
    if (!(await publishedHymn(data.hymnId))) throw new HttpsError("failed-precondition", "That hymn isn't published, so the app can't open it.")
    content.hymnId = data.hymnId
  } else if (data.hymnalId != null && data.hymnalId !== "") {
    if (typeof data.hymnalId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(data.hymnalId)) throw new HttpsError("invalid-argument", "Unknown hymnal.")
    if (!(await visibleHymnal(data.hymnalId))) throw new HttpsError("failed-precondition", "That hymnal is hidden or doesn't exist, so the app can't open it.")
    content.hymnalId = data.hymnalId
  }

  let sendAt: number | null = null
  if (data.sendAt != null) {
    if (onlyMe || toTesters) throw new HttpsError("invalid-argument", "A test goes out right away; it can't be scheduled.")
    if (typeof data.sendAt !== "number" || !Number.isFinite(data.sendAt)) throw new HttpsError("invalid-argument", "Pick a valid date and time.")
    if (data.sendAt < Date.now() + 60 * 1000) throw new HttpsError("invalid-argument", "Pick a time at least a minute from now, or send it now.")
    if (data.sendAt > Date.now() + MAX_SCHEDULE_MS) throw new HttpsError("invalid-argument", "Announcements can be scheduled up to 90 days ahead.")
    sendAt = data.sendAt
  }

  if (onlyMe && (await pushTokens.where("uid", "==", caller.uid).limit(1).get()).empty) {
    throw new HttpsError("failed-precondition", "None of your devices has announcements on. Turn them on in the app's Settings while signed in with this account.")
  }

  let testers: Set<string> | null = null
  if (toTesters) {
    testers = await allTesterUids()
    if (!testers.size) throw new HttpsError("failed-precondition", "Nobody on the testers list has signed in to Exalto yet.")
  }

  const send = pushSends.doc()
  const base = {
    ...content,
    onlyMe,
    ...(toTesters ? { audience: "testers" } : {}),
    createdBy: caller.uid,
    createdByName: actorName(caller),
    createdAt: FieldValue.serverTimestamp(),
  }
  if (sendAt) {
    const when = Timestamp.fromMillis(sendAt)
    await send.set({ ...base, status: "scheduled", scheduledFor: when, dueAt: when })
    await audit(caller.uid, actorName(caller), "Scheduled notification", `${content.title} (${when.toDate().toISOString()})`)
    return { id: send.id, scheduled: true, devices: 0, sent: 0, failed: 0, removed: 0 }
  }

  await send.set({ ...base, status: "sending" })
  const message = sameFor(content)
  const counts = await deliver(send, testers ? (d) => (d.uid && testers.has(d.uid) ? message(d) : null) : message, onlyMe ? caller.uid : null)
  if (!onlyMe && !toTesters) await postAnnouncement(send.id, content) // In-app Updates inbox.
  const action = onlyMe ? "Sent test notification" : toTesters ? "Sent notification to testers" : "Sent notification"
  await audit(caller.uid, actorName(caller), action, `${content.title} (${counts.devices} devices)`)
  return { id: send.id, scheduled: false, ...counts }
})

/** Cancels a scheduled announcement that hasn't gone out yet. Owners and admins only. */
export const cancelPush = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const { id } = (req.data ?? {}) as { id?: unknown }
  if (typeof id !== "string" || !/^[A-Za-z0-9]{1,40}$/.test(id)) throw new HttpsError("invalid-argument", "Expected { id }.")
  const ref = pushSends.doc(id)
  const title = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref)
    if (!snap.exists || snap.get("status") !== "scheduled") throw new HttpsError("failed-precondition", "It isn't scheduled anymore (already sent or cancelled).")
    tx.update(ref, { status: "cancelled", dueAt: FieldValue.delete(), cancelledBy: actorName(caller), cancelledAt: FieldValue.serverTimestamp() })
    return snap.get("title") as string
  })
  await audit(caller.uid, actorName(caller), "Cancelled scheduled notification", title)
  return { ok: true }
})

/**
 * Every 5 minutes: sends scheduled announcements that are due, then reads the Expo push receipts of recent sends
 * (ready about 15 minutes after a send, kept by Expo for a day) and deletes tokens of devices that uninstalled the
 * app or turned notifications off at the system level. One scheduled job for both, to stay within Cloud Scheduler's
 * free jobs (with dailyStats).
 */
export const runPushQueue = onSchedule(
  { schedule: "every 5 minutes", region: "us-central1", maxInstances: 1, timeoutSeconds: 540 },
  async () => {
    const now = Date.now()

    // Due scheduled announcements. Claiming removes `dueAt` in a transaction, so a cancel and a send can't both win.
    const due = await pushSends.where("dueAt", "<=", Timestamp.fromMillis(now)).get()
    for (const doc of due.docs) {
      const content = await db.runTransaction(async (tx) => {
        const snap = await tx.get(doc.ref)
        if (snap.get("status") !== "scheduled") return null
        tx.update(doc.ref, { status: "sending", dueAt: FieldValue.delete() })
        return snap.data() as PushContent
      })
      if (!content) continue
      const hymnId = content.hymnId && (await publishedHymn(content.hymnId)) ? content.hymnId : null
      if (content.hymnId && !hymnId) logger.warn("scheduled push: hymn no longer published, sending without it", content.hymnId)
      const hymnalId = content.hymnalId && (await visibleHymnal(content.hymnalId)) ? content.hymnalId : null
      if (content.hymnalId && !hymnalId) logger.warn("scheduled push: hymnal hidden or gone, sending without it", content.hymnalId)
      const counts = await deliver(doc.ref, sameFor({ ...content, hymnId, hymnalId }), null)
      await postAnnouncement(doc.id, { ...content, hymnId, hymnalId }) // In-app Updates inbox.
      await audit(doc.get("createdBy") ?? "system", doc.get("createdByName") ?? "Scheduled", "Sent scheduled notification", `${content.title} (${counts.devices} devices)`)
    }

    // Hymns published since the last run.
    const queued = await newHymnPushes.where("status", "==", "queued").get()
    if (!queued.empty) await sendNewHymns(queued.docs)

    // Receipts.
    const pending = await pushSends.where("pendingReceipts", "==", true).get()
    for (const send of pending.docs) {
      const at = send.get("sentAt")?.toMillis?.() ?? 0
      if (now - at < 15 * 60 * 1000) continue
      let removed = 0
      let failed = 0
      const parts = await send.ref.collection("receipts").get()
      // Older than a day: Expo has dropped the receipts, so there's nothing left to learn.
      if (now - at < 23 * 60 * 60 * 1000) {
        for (const part of parts.docs) {
          const tickets = (part.get("tickets") ?? {}) as Record<string, string>
          for (const ids of expo.chunkPushNotificationReceiptIds(Object.keys(tickets))) {
            try {
              const receipts = await expo.getPushNotificationReceiptsAsync(ids)
              for (const [id, r] of Object.entries(receipts)) {
                if (r.status !== "error") continue
                failed++
                if (r.details?.error === "DeviceNotRegistered") {
                  await pushTokens.doc(tickets[id]).delete()
                  removed++
                } else logger.warn("push receipt error", r.details?.error ?? r.message)
              }
            } catch (e) {
              logger.error("push receipts failed", e)
              return // Try the rest on the next run.
            }
          }
        }
      }
      await Promise.all(parts.docs.map((d) => d.ref.delete()))
      await send.ref.update({
        pendingReceipts: false,
        receiptsCheckedAt: FieldValue.serverTimestamp(),
        failed: FieldValue.increment(failed),
        removed: FieldValue.increment(removed),
        sent: FieldValue.increment(-failed),
      })
    }
  },
)

// ── Automatic "new hymn" notifications ─────────────────────────────────────────────────────────────────────────────
//
// The first time a hymn becomes published (by an admin, editor or composer, from any app), queueNewHymnPush adds
// `newHymnPushes/{hymnId}` → { status: "queued", queuedAt }. The next runPushQueue (every 5 minutes) sends everything
// queued as one notification, so a batch of hymns published together doesn't send one each, then marks the entries
// "sent" or "skipped". An entry is never removed, so a hymn is announced at most once, even if it's unpublished and
// published again. Nobody can read or write `newHymnPushes` from a client.
//
// Who gets it depends on the `newHymnPush` feature switch (admin → Features): on, everyone with announcements on;
// off, only testers whose entry allows newHymnPush, to try it first. A composer's hymn, or one in a community hymnal,
// goes only to signed-in people who can see community hymns (the communityHymns switch, or a tester allowed it),
// since nobody else can open it.
//
// "Notify all app users" (the switch in Studio's Upload to Exalto and the admin's hymn editor, owners and admins only)
// calls notifyHymnUsers, which marks the entry `everyone: true`: it goes to everyone even while the switch is off, and
// an already announced or long-published hymn is queued again as an update ("Himno actualizado: …"). A hymn that isn't
// published yet waits as `status: "onPublish"` until queueNewHymnPush sees it published. Entry fields:
//   status: onPublish | queued | sending | sent | skipped; everyone?: true; kind?: "new" | "updated";
//   announced?: true (announced before, so taking it down before an update goes out keeps it as announced).

const newHymnPushes = db.collection("newHymnPushes")

export const queueNewHymnPush = onDocumentWritten(
  { document: "hymns/{hymnId}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    const before = event.data?.before
    const after = event.data?.after
    if (after?.get("status") !== "published") return
    if (before?.exists && before.get("status") === "published") return
    const ref = newHymnPushes.doc(event.params.hymnId)
    await db.runTransaction(async (tx) => {
      const entry = await tx.get(ref)
      if (!entry.exists) tx.create(ref, { status: "queued", kind: "new", queuedAt: FieldValue.serverTimestamp() })
      // Waiting for this publish because someone asked to notify everyone.
      else if (entry.get("status") === "onPublish")
        tx.update(ref, { status: "queued", kind: entry.get("announced") ? "updated" : "new", queuedAt: FieldValue.serverTimestamp() })
      // Otherwise announced (or skipped) before: not again on its own.
    })
  },
)

/**
 * "Notify all app users" for hymns just uploaded or saved: `{ hymns: [{ id, isNew }] }` (up to 200), `isNew` when this
 * save is the hymn's first publish (or it's a new draft). Published hymns are queued for the next runPushQueue (within
 * about 5 minutes, together with anything else queued, one per hymn); unpublished ones wait for their publish. Goes to
 * everyone with announcements on, whatever the newHymnPush switch says. Owners and admins only.
 */
export const notifyHymnUsers = onCall(CALL_OPTIONS, async (req) => {
  const caller = requireManager(req)
  const list = (req.data as { hymns?: unknown } | null)?.hymns
  if (!Array.isArray(list) || !list.length || list.length > 200) throw new HttpsError("invalid-argument", "Expected { hymns: [{ id, isNew }] }.")
  const asked = new Map<string, boolean>()
  for (const item of list) {
    const { id, isNew } = (item ?? {}) as { id?: unknown; isNew?: unknown }
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new HttpsError("invalid-argument", "Unknown hymn.")
    asked.set(id, isNew === true)
  }
  const hymnDocs = await db.getAll(...[...asked.keys()].map((id) => db.collection("hymns").doc(id)))
  const missing = hymnDocs.filter((d) => !d.exists)
  if (missing.length) throw new HttpsError("not-found", "That hymn isn't in Exalto.")

  let queued = 0
  let waiting = 0
  for (const hymn of hymnDocs) {
    const ref = newHymnPushes.doc(hymn.id)
    const published = hymn.get("status") === "published"
    const result = await db.runTransaction(async (tx) => {
      const entry = await tx.get(ref)
      const status = entry.get("status") as string | undefined
      const now = FieldValue.serverTimestamp()
      // Already waiting to go out: just make sure it goes to everyone.
      if (status === "queued" || status === "sending") {
        if (status === "queued") tx.update(ref, { everyone: true })
        return "queued"
      }
      const announced = entry.exists && status !== "onPublish" ? true : entry.get("announced") === true
      if (!published) {
        tx.set(ref, { status: "onPublish", everyone: true, ...(announced ? { announced: true } : {}), requestedAt: now })
        return "waiting"
      }
      const kind = announced || !asked.get(hymn.id) ? "updated" : "new"
      tx.set(ref, { status: "queued", everyone: true, kind, ...(announced ? { announced: true } : {}), queuedAt: now })
      return "queued"
    })
    if (result === "queued") queued++
    else waiting++
  }
  const titles = hymnDocs.map((d) => `"${String(d.get("title") || "").trim() || d.id}"`)
  await audit(caller.uid, actorName(caller), "Asked to notify all app users", clip(titles.join(", "), 300))
  return { queued, waiting }
})

const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`)

/** A list of titles in a sentence: "A, B y C", or "A, B, C y 4 más" past five. */
function titleList(titles: string[], en: boolean) {
  const and = en ? "and" : "y"
  const shown = titles.length > 5 ? titles.slice(0, 4) : titles
  const rest = titles.length - shown.length
  const items = rest ? [...shown, en ? `${rest} more` : `${rest} más`] : shown
  return items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} ${and} ${items[items.length - 1]}`
}

type AnnouncedHymn = { id: string; title: string; updated: boolean }

/**
 * The notification for newly published (or, when someone asked to notify everyone, updated) hymns. One new hymn: the
 * "New hymn" template in admin/src/lib/push-templates.ts; one updated hymn: the "Updated hymn" one (keep the wording
 * in step). Tapping it opens the hymn. Several: one notification listing them.
 */
function newHymnContent(hymns: AnnouncedHymn[], en: boolean): PushMessage {
  if (hymns.length === 1) {
    const [h] = hymns
    if (h.updated)
      return en
        ? { title: clip(`Updated hymn: ${h.title}`, 65), body: "This hymn has been updated in Exalto. Open it to see what's new.", hymnId: h.id }
        : { title: clip(`Himno actualizado: ${h.title}`, 65), body: "Este himno se actualizó en Exalto. Ábrelo para ver lo nuevo.", hymnId: h.id }
    return en
      ? { title: clip(`New hymn: ${h.title}`, 65), body: "Now available in Exalto. Open it to see the lyrics and listen.", hymnId: h.id }
      : { title: clip(`Nuevo himno: ${h.title}`, 65), body: "Ya está disponible en Exalto. Ábrelo para ver la letra y escucharlo.", hymnId: h.id }
  }
  const list = titleList(hymns.map((h) => `\u201c${h.title}\u201d`), en)
  const n = hymns.length
  const updated = hymns.filter((h) => h.updated).length
  if (updated === n)
    return en
      ? { title: `${n} updated hymns`, body: clip(`Updated in Exalto: ${list}.`, 240), hymnId: null }
      : { title: `${n} himnos actualizados`, body: clip(`Se actualizaron en Exalto: ${list}.`, 240), hymnId: null }
  if (updated)
    return en
      ? { title: `${n} new and updated hymns`, body: clip(`Now available in Exalto: ${list}.`, 240), hymnId: null }
      : { title: `${n} himnos nuevos y actualizados`, body: clip(`Ya están disponibles en Exalto: ${list}.`, 240), hymnId: null }
  return en
    ? { title: `${n} new hymns`, body: clip(`Now available in Exalto: ${list}.`, 240), hymnId: null }
    : { title: `${n} himnos nuevos`, body: clip(`Ya están disponibles en Exalto: ${list}.`, 240), hymnId: null }
}

/** Account ids of testers whose entry allows `feature` (testers are kept by email). */
async function testerUids(testers: DocumentData[], feature: string) {
  const emails = testers.filter((t) => t.features?.[feature] === true && typeof t.email === "string").map((t) => t.email as string)
  const uids = new Set<string>()
  for (let i = 0; i < emails.length; i += 100) {
    const { users } = await getAuth().getUsers(emails.slice(i, i + 100).map((email) => ({ email })))
    for (const u of users) uids.add(u.uid)
  }
  return uids
}

/** Account ids of everyone on the testers list, whatever features their entry allows. */
async function allTesterUids() {
  const testers = (await db.collection("testers").get()).docs.map((d) => d.data())
  return testerUids(testers.map((t) => ({ ...t, features: { any: true } })), "any")
}

async function sendNewHymns(entries: FirebaseFirestore.QueryDocumentSnapshot[]) {
  // Claim them first, so a crash part-way through can't announce them twice.
  const claim = db.batch()
  for (const e of entries) claim.update(e.ref, { status: "sending" })
  await claim.commit()
  // Still published (it may have been taken down in the meantime), oldest first.
  const docs = await db.getAll(...entries.map((e) => db.collection("hymns").doc(e.id)))
  const order = new Map(entries.map((e, i) => [e.id, i]))
  const live = docs.filter((d) => d.exists && d.get("status") === "published").sort((a, b) => order.get(a.id)! - order.get(b.id)!)
  const liveIds = new Set(live.map((d) => d.id))
  const finish = async (status: "sent" | "skipped", sendId: string | null, skipped = new Set<string>()) => {
    const batch = db.batch()
    for (const e of entries) {
      // Taken down before it was announced: forget it, so publishing it again announces it then. One announced
      // before (an update was asked for) stays announced.
      if (!liveIds.has(e.id)) {
        if (e.get("announced") === true) batch.update(e.ref, { status: "sent", everyone: FieldValue.delete(), kind: FieldValue.delete() })
        else batch.delete(e.ref)
      } else batch.update(e.ref, { status: skipped.has(e.id) ? "skipped" : status, sendId, everyone: FieldValue.delete(), doneAt: FieldValue.serverTimestamp() })
    }
    await batch.commit()
  }
  if (!live.length) return finish("skipped", null)

  const hymnalIds = [...new Set(live.map((d) => d.get("hymnalId")).filter((x): x is string => typeof x === "string" && x !== ""))]
  const hymnals = hymnalIds.length ? await db.getAll(...hymnalIds.map((id) => db.collection("hymnals").doc(id))) : []
  // As the app shows them: a hidden hymnal's hymns don't show at all. Without a doc, a hymnal is one of the built-in
  // ones (admin/src/lib/hymnals.ts), of which only "community" is a community hymnal.
  const hidden = new Set(hymnals.filter((h) => h.exists && h.get("visible") === false).map((h) => h.id))
  const communityHymnals = new Set(hymnals.filter((h) => (h.exists ? h.get("kind") === "community" : h.id === "community")).map((h) => h.id))
  const entryOf = new Map(entries.map((e) => [e.id, e]))
  const hymns = live.filter((d) => !hidden.has(d.get("hymnalId"))).map((d) => ({
    id: d.id,
    title: String(d.get("title") || "").trim() || "Sin título",
    community: Boolean(d.get("ownerUid")) || communityHymnals.has(d.get("hymnalId")),
    // An owner or admin asked to notify all app users (notifyHymnUsers).
    everyone: entryOf.get(d.id)?.get("everyone") === true,
    updated: entryOf.get(d.id)?.get("kind") === "updated",
  }))
  if (!hymns.length) return finish("skipped", null)

  const switches = (await db.collection("config").doc("features").get()).data() ?? {}
  const forEveryone = switches.newHymnPush === true
  const communityForEveryone = switches.communityHymns === true
  const testers = (await db.collection("testers").get()).docs.map((d) => d.data())
  const early = forEveryone ? null : await testerUids(testers, "newHymnPush")
  const anyForEveryone = hymns.some((h) => h.everyone)
  if (early && early.size === 0 && !anyForEveryone) {
    logger.info("new hymns: switch off and no testers have it; not announced", { hymns: hymns.length })
    return finish("skipped", null)
  }
  const seesCommunity = communityForEveryone ? null : await testerUids(testers, "communityHymns")

  const visibleTo = (d: PushDevice) => {
    // While the switch is off, people who aren't testers get only the hymns someone asked to notify everyone about.
    const all = !early || (d.uid != null && early.has(d.uid))
    // Community hymns are for signed-in people only, and only when they can see them.
    const community = Boolean(d.uid) && (!seesCommunity || seesCommunity.has(d.uid!))
    return hymns.filter((h) => (all || h.everyone) && (!h.community || community))
  }
  // The history shows what someone who can see every hymn got.
  const shown = newHymnContent(hymns, false)
  const shownEn = newHymnContent(hymns, true)
  const send = pushSends.doc()
  await send.set({
    title: shown.title,
    body: shown.body,
    titleEn: shownEn.title,
    bodyEn: shownEn.body,
    hymnId: shown.hymnId,
    hymnIds: hymns.map((h) => h.id),
    onlyMe: false,
    auto: "newHymns",
    audience: early && !anyForEveryone ? "testers" : "everyone",
    ...(anyForEveryone ? { requested: true } : {}),
    status: "sending",
    createdBy: "system",
    createdByName: "Exalto (automatic)",
    createdAt: FieldValue.serverTimestamp(),
  })
  const counts = await deliver(
    send,
    (d) => {
      const seen = visibleTo(d)
      return seen.length ? newHymnContent(seen, d.locale === "en") : null
    },
    null,
  )
  // Switch off and no testers have it: the hymns nobody asked to notify everyone about reached nobody.
  await finish("sent", send.id, early && early.size === 0 ? new Set(hymns.filter((h) => !h.everyone).map((h) => h.id)) : undefined)
  await audit("system", "Exalto (automatic)", "Sent automatic notification", `${shown.title} (${early && !anyForEveryone ? "testers, " : ""}${counts.devices} devices)`)
}

// ── In-app updates (the bell in the app) ───────────────────────────────────────────────────────────────────────────
//
// `updates/{id}`: what the app's Updates inbox lists, readable by everyone, written only by these functions. One doc
// per event, never one per person: the app asks for announcements plus the composers it follows
// (`users/{uid}.followingComposers`, `in` queries of up to 30 each), newer than what it already has cached.
//   Every doc: type "announcement" | "composerHymn", createdAt.
//   announcement (id `a-{pushSends id}`): title, body, titleEn|null, bodyEn|null, hymnId|null, hymnalId|null, sendId.
//     Posted when an announcement goes out to everyone (sendPush now, or runPushQueue when a scheduled one is due),
//     so people with push off see it too. Tests (only me, testers) and the automatic "new hymn" pushes aren't posted.
//   composerHymn (id `h-{hymnId}-{change}`): composerUid, composerName, hymnId, hymnTitle, hymnalId|null,
//     change "new" | "recording". Posted by recordComposerUpdate when a composer's hymn (`ownerUid`) is first published,
//     or a published one gets its first recording. The fixed id means each happens at most once per hymn.
// The app hides an entry whose hymn it can't show (unpublished since, community hymns off), so nothing here is
// removed when a hymn changes. Owners and admins can delete an entry (rules).

const updates = db.collection("updates")

/** Posts an announcement that went out to everyone. Never fails the send it belongs to. */
async function postAnnouncement(sendId: string, content: PushContent) {
  try {
    await updates.doc(`a-${sendId}`).set({
      type: "announcement",
      title: content.title,
      body: content.body,
      titleEn: content.titleEn ?? null,
      bodyEn: content.bodyEn ?? null,
      hymnId: content.hymnId ?? null,
      hymnalId: content.hymnalId ?? null,
      sendId,
      createdAt: FieldValue.serverTimestamp(),
    })
  } catch (e) {
    logger.error("couldn't post announcement to updates", { sendId, e })
  }
}

const hasRecording = (d: DocumentData | undefined) => Boolean(d?.audioUri || d?.acapellaUri)

export const recordComposerUpdate = onDocumentWritten(
  { document: "hymns/{hymnId}", region: "us-central1", maxInstances: 10 },
  async (event) => {
    const before = event.data?.before.data()
    const after = event.data?.after.data()
    if (after?.status !== "published") return
    const ownerUid = after.ownerUid
    if (typeof ownerUid !== "string" || !ownerUid) return
    const change = before?.status !== "published" ? "new" : hasRecording(after) && !hasRecording(before) ? "recording" : null
    if (!change) return
    const hymnalId = typeof after.hymnalId === "string" && after.hymnalId ? after.hymnalId : null
    if (hymnalId && !(await visibleHymnal(hymnalId))) return
    const hymnId = event.params.hymnId
    const ref = updates.doc(`h-${hymnId}-${change}`)
    if ((await ref.get()).exists) return
    const composer = await db.collection("composers").doc(ownerUid).get()
    try {
      await ref.create({
        type: "composerHymn",
        composerUid: ownerUid,
        composerName: cleanText(composer.get("displayName"), 60) || cleanText(after.author, 60),
        hymnId,
        hymnTitle: cleanText(after.title, 120),
        hymnalId,
        change,
        createdAt: FieldValue.serverTimestamp(),
      })
    } catch (e) {
      // 6 = ALREADY_EXISTS: another event for the same hymn got there first.
      if ((e as { code?: number }).code !== 6) throw e
    }
  },
)

// ── Store versions (the app's "new version in the store" banner) ───────────────────────────────────────────────────
//
// config/features holds latestIos / latestAndroid / minVersion (admin → System → Features → App versions). Instead of
// typing the latest versions in, syncStoreVersions reads what's live in each store every hour and raises them (never
// lowers: a manual entry or a store's slow cache can't take the banner away). minVersion stays manual.
// - App Store: Apple's public lookup, no account needed.
// - Google Play: the Play Developer API's production track, the newest release that has finished rolling out to
//   everyone. It signs in as the functions' own service account (no key): that account needs view access to the app
//   in Play Console (Users and permissions), and the Google Play Android Developer API must be on in this project.
// What each check found is kept in config/storeSync (admins read it; only functions write it).

const APP_STORE_ID = "1519796034" // exalto/eas.json submit.ios.ascAppId
const ANDROID_PACKAGE = "com.iglesiadecristoenelgin.idchimnos" // exalto/app.json android.package
const storeSync = db.collection("config").doc("storeSync")
const VERSION_RE = /^\d{1,3}(\.\d{1,3}){0,2}$/

function compareVersions(a: string, b: string) {
  const pa = a.split(".").map(Number)
  const pb = b.split(".").map(Number)
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d < 0 ? -1 : 1
  }
  return 0
}

async function appStoreVersion(): Promise<string> {
  const res = await fetch(`https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=us&t=${Date.now()}`)
  if (!res.ok) throw new Error(`App Store lookup answered ${res.status}`)
  const body = (await res.json()) as { results?: { version?: unknown }[] }
  const v = body.results?.[0]?.version
  if (typeof v !== "string" || !VERSION_RE.test(v)) throw new Error("The App Store lookup didn't return a version.")
  return v
}

/** An access token for the Play Developer API, as the functions' own service account (Cloud Run metadata server). */
async function playToken(): Promise<string> {
  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/androidpublisher",
    { headers: { "Metadata-Flavor": "Google" } },
  )
  if (!res.ok) throw new Error(`Couldn't get a Google sign-in for Play (${res.status}).`)
  return ((await res.json()) as { access_token: string }).access_token
}

async function googlePlayVersion(): Promise<string> {
  const token = await playToken()
  const api = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${ANDROID_PACKAGE}/edits`
  const call = async (url: string, method = "GET") => {
    const res = await fetch(url, { method, headers: { Authorization: `Bearer ${token}` } })
    if (!res.ok) {
      const text = await res.text().catch(() => "")
      if (res.status === 401 || res.status === 403)
        throw new Error("Google Play refused: give the functions' service account view access in Play Console, and turn on the Google Play Android Developer API.")
      throw new Error(`Google Play answered ${res.status}: ${text.slice(0, 200)}`)
    }
    return res.status === 204 ? null : res.json()
  }
  const edit = (await call(api, "POST")) as { id: string }
  try {
    const track = (await call(`${api}/${edit.id}/tracks/production`)) as { releases?: { name?: string; status?: string }[] }
    // Release names default to "versionCode (versionName)"; take the last x.y.z in the name.
    const versions = (track.releases ?? [])
      .filter((r) => r.status === "completed")
      .map((r) => (r.name ?? "").match(/\d{1,3}(?:\.\d{1,3}){1,2}/g)?.pop())
      .filter((v): v is string => Boolean(v && VERSION_RE.test(v)))
    if (!versions.length) throw new Error("No finished production release with a version in its name.")
    return versions.sort(compareVersions).pop()!
  } finally {
    await call(`${api}/${edit.id}`, "DELETE").catch(() => {})
  }
}

/** Checks both stores and raises latestIos / latestAndroid when a store has something newer. */
async function syncStoreVersionsNow() {
  const [ios, android] = await Promise.allSettled([appStoreVersion(), googlePlayVersion()])
  const features = await db.collection("config").doc("features").get()
  const update: Record<string, unknown> = {}
  const raised: string[] = []
  const status = (r: PromiseSettledResult<string>, key: "latestIos" | "latestAndroid", store: string) => {
    if (r.status === "rejected") return { ok: false, error: String((r.reason as Error)?.message ?? r.reason).slice(0, 300) }
    const now = typeof features.get(key) === "string" ? (features.get(key) as string) : ""
    if (!now || !VERSION_RE.test(now) || compareVersions(r.value, now) > 0) {
      update[key] = r.value
      raised.push(`${store} ${r.value}`)
    }
    return { ok: true, version: r.value }
  }
  const result = { ios: status(ios, "latestIos", "App Store"), android: status(android, "latestAndroid", "Google Play") }
  if (raised.length) {
    await db.collection("config").doc("features").set(
      { ...update, appVersionBy: "Automatic (from the stores)", appVersionAt: FieldValue.serverTimestamp(), updatedBy: "system" },
      { merge: true },
    )
    await audit("system", "Exalto (automatic)", "Set app versions from the stores", raised.join(" · "))
  }
  await storeSync.set({ ...result, checkedAt: FieldValue.serverTimestamp() })
  if (!result.ios.ok || !result.android.ok) logger.warn("store version check", result)
  return { ...result, raised }
}

export const syncStoreVersions = onSchedule(
  { schedule: "every 60 minutes", region: "us-central1", maxInstances: 1, timeoutSeconds: 120 },
  async () => {
    await syncStoreVersionsNow()
  },
)

/** Admin → App versions → "Check the stores now". Owners and admins only. */
export const checkStoreVersions = onCall(CALL_OPTIONS, async (req) => {
  requireManager(req)
  return syncStoreVersionsNow()
})
