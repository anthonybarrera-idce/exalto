/**
 * Shared Studio projects against the Firebase emulators: the Firestore and Storage rules and the three Cloud
 * Functions (shareStudioProject, removeStudioProjectMember, deleteStudioProject). Never touches production:
 * it only runs inside `emulators:exec` with a demo project.
 *
 *   cd admin && npm --prefix functions run build && \
 *   firebase emulators:exec --project demo-exalto --only auth,firestore,storage,functions "node ../studio/scripts/share-emulator.test.mjs"
 */
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { test } from "node:test"
import { deleteApp, initializeApp } from "firebase/app"
import { connectAuthEmulator, getAuth, signInWithCustomToken } from "firebase/auth"
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, query, serverTimestamp, setDoc, updateDoc, where } from "firebase/firestore"
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions"
import { connectStorageEmulator, getBytes, getStorage, ref, uploadBytes } from "firebase/storage"

if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  console.error("Run this inside `firebase emulators:exec` (see the top of this file).")
  process.exit(1)
}
const require = createRequire(new URL("../../admin/functions/package.json", import.meta.url))
const admin = { app: require("firebase-admin/app"), auth: require("firebase-admin/auth"), firestore: require("firebase-admin/firestore"), storage: require("firebase-admin/storage") }
const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-exalto"
const BUCKET = `${PROJECT}.appspot.com`
admin.app.initializeApp({ projectId: PROJECT, storageBucket: BUCKET })
const adb = admin.firestore.getFirestore()

/** A signed-in client, like one person's Studio. */
async function person(name, { claims = {}, email, verified = true, handle, listed = false } = {}) {
  const uid = `u-${name}`
  await admin.auth.getAuth().createUser({ uid, email, emailVerified: verified, displayName: name })
  if (Object.keys(claims).length) await admin.auth.getAuth().setCustomUserClaims(uid, claims)
  await adb.collection("users").doc(uid).set({ displayName: name, handle: handle ?? "", email })
  if (handle) await adb.collection("handles").doc(handle).set({ uid })
  if (listed) await adb.collection("studioAccess").doc(email).set({ email })
  const app = initializeApp({ apiKey: "demo", projectId: PROJECT, storageBucket: BUCKET }, name)
  const auth = getAuth(app)
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true })
  const db = getFirestore(app)
  connectFirestoreEmulator(db, "127.0.0.1", 8080)
  const storage = getStorage(app)
  connectStorageEmulator(storage, "127.0.0.1", 9199)
  const functions = getFunctions(app, "us-central1")
  connectFunctionsEmulator(functions, "127.0.0.1", 5001)
  await signInWithCustomToken(auth, await admin.auth.getAuth().createCustomToken(uid))
  return { uid, name, app, auth, db, storage, call: (fn, data) => httpsCallable(functions, fn)(data).then((r) => r.data) }
}
const denied = (p, what) => assert.rejects(p, (e) => /permission|unauthorized|PERMISSION_DENIED/i.test(`${e.code} ${e.message}`), what)
const code = (p, c, what) => assert.rejects(p, (e) => String(e.code).endsWith(c), what)

const owner = await person("Olga", { claims: { role: "editor" }, email: "olga@example.com" })
const composer = await person("Ana", { claims: { composer: true }, email: "ana@example.com", handle: "ana_c" })
const listed = await person("Luis", { email: "luis@example.com", listed: true })
const outsider = await person("Otto", { email: "otto@example.com", handle: "otto" })
const stranger = await person("Sara", { claims: { role: "admin" }, email: "sara@example.com" })

const PID = "proj1"
const projectDoc = (p, name = "Himnos de prueba") => ({
  name,
  ownerUid: p.uid,
  memberUids: [p.uid],
  members: { [p.uid]: { name: p.name, handle: "", role: "owner" } },
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  updatedBy: p.uid,
})
const hymn = (p, slug = "santo") => doc(p.db, "studioProjects", PID, "hymns", slug)
const lock = (p) => ({ uid: p.uid, name: p.name, at: serverTimestamp() })
const about = (p) => ({ title: "Santo", kind: "score", toReview: 0, updatedBy: p.uid, updatedByName: p.name, updatedAt: serverTimestamp() })
const file = (p, name, slug = "santo") => ref(p.storage, `studioProjects/${PID}/${slug}/${name}`)
const json = new TextEncoder().encode('{"ok":true}')

test("creating a project: only with Studio access, only with yourself as the one member", async () => {
  await denied(setDoc(doc(outsider.db, "studioProjects", "nope"), projectDoc(outsider)), "no Studio access")
  await denied(setDoc(doc(owner.db, "studioProjects", "nope"), { ...projectDoc(owner), memberUids: [owner.uid, outsider.uid] }), "extra member")
  await denied(setDoc(doc(owner.db, "studioProjects", "nope"), { ...projectDoc(owner), ownerUid: composer.uid }), "someone else as owner")
  await setDoc(doc(owner.db, "studioProjects", PID), projectDoc(owner))
  // someone on the Studio access list (no role, no composer claim) can create one too
  await setDoc(doc(listed.db, "studioProjects", "listed-own"), projectDoc(listed))
})

test("only members read a project; the owner renames it; nobody edits members directly", async () => {
  await denied(getDoc(doc(stranger.db, "studioProjects", PID)), "an admin who isn't a member")
  const mine = await getDocs(query(collection(owner.db, "studioProjects"), where("memberUids", "array-contains", owner.uid)))
  assert.deepEqual(mine.docs.map((d) => d.id), [PID])
  await updateDoc(doc(owner.db, "studioProjects", PID), { name: "Himnos", updatedAt: serverTimestamp(), updatedBy: owner.uid })
  await denied(updateDoc(doc(owner.db, "studioProjects", PID), { memberUids: [owner.uid, outsider.uid], updatedAt: serverTimestamp(), updatedBy: owner.uid }), "owner adding a member without the function")
  await denied(deleteDoc(doc(owner.db, "studioProjects", PID)), "deleting without the function")
})

test("shareStudioProject: by @handle and by email, only people with Studio access, never returns an email", async () => {
  const byHandle = await owner.call("shareStudioProject", { projectId: PID, who: "@Ana_C" })
  assert.equal(byHandle.uid, composer.uid)
  assert.equal(byHandle.handle, "ana_c")
  const byEmail = await owner.call("shareStudioProject", { projectId: PID, who: " Luis@Example.com " })
  assert.equal(byEmail.uid, listed.uid)
  assert.ok(!JSON.stringify([byHandle, byEmail]).includes("@example.com"), "no email in the answer")
  assert.equal((await owner.call("shareStudioProject", { projectId: PID, who: "ana_c" })).already, true)
  // an account without Studio access and an address nobody has give the same answer
  await code(owner.call("shareStudioProject", { projectId: PID, who: "otto@example.com" }), "not-found")
  await code(owner.call("shareStudioProject", { projectId: PID, who: "@otto" }), "not-found")
  await code(owner.call("shareStudioProject", { projectId: PID, who: "nobody@example.com" }), "not-found")
  await code(composer.call("shareStudioProject", { projectId: PID, who: "sara@example.com" }), "permission-denied", "a member who isn't the owner")
  await code(stranger.call("shareStudioProject", { projectId: PID, who: "sara@example.com" }), "permission-denied", "an admin who isn't in the project")
  const p = (await adb.collection("studioProjects").doc(PID).get()).data()
  assert.deepEqual([...p.memberUids].sort(), [composer.uid, listed.uid, owner.uid].sort())
  assert.equal(p.members[composer.uid].role, "editor")
  assert.ok(!JSON.stringify(p.members).includes("@example.com"), "no email stored in the member list")
  assert.equal((await getDoc(doc(composer.db, "studioProjects", PID))).data().name, "Himnos")
  await denied(updateDoc(doc(composer.db, "studioProjects", PID), { name: "Mío", updatedAt: serverTimestamp(), updatedBy: composer.uid }), "a member renaming")
})

test("first upload: the hymn starts at version 0, locked, and only its lock holder writes files", async () => {
  await denied(setDoc(hymn(stranger), { ...about(stranger), rev: 0, files: [], lock: lock(stranger) }), "not a member")
  await denied(setDoc(hymn(owner), { ...about(owner), rev: 1, files: [], lock: lock(owner) }), "starting at version 1")
  await denied(setDoc(hymn(owner), { ...about(owner), rev: 0, files: [], lock: null }), "starting without the lock")
  await denied(uploadBytes(file(owner, "hymn.json"), json, { contentType: "application/json" }), "a file before the hymn exists")
  await setDoc(hymn(owner), { ...about(owner), rev: 0, files: [], lock: lock(owner) })
  await uploadBytes(file(owner, "hymn.json"), json, { contentType: "application/json" })
  await uploadBytes(file(owner, "pages/page1.png"), json, { contentType: "image/png" })
  await denied(uploadBytes(file(composer, "hymn.json"), json, { contentType: "application/json" }), "a member who doesn't hold the lock")
  await denied(uploadBytes(file(owner, "evil.html"), json, { contentType: "text/html" }), "a file type that doesn't sync")
  await denied(getBytes(file(stranger, "hymn.json")), "a non-member reading a file")
  assert.equal(new TextDecoder().decode(await getBytes(file(composer, "hymn.json"))), '{"ok":true}')
})

test("the download Studio's main process makes (REST with the person's token) works for members only", async () => {
  const url = `http://127.0.0.1:9199/v0/b/${BUCKET}/o/${encodeURIComponent(`studioProjects/${PID}/santo/pages/page1.png`)}?alt=media`
  const ok = await fetch(url, { headers: { Authorization: `Firebase ${await listed.auth.currentUser.getIdToken()}` } })
  assert.equal(ok.status, 200)
  assert.equal(await ok.text(), '{"ok":true}')
  const no = await fetch(url, { headers: { Authorization: `Firebase ${await stranger.auth.currentUser.getIdToken()}` } })
  assert.ok(no.status === 403 || no.status === 401, `non-member got ${no.status}`)
  assert.ok([401, 403].includes((await fetch(url)).status), "no token")
})

test("versions go up one at a time, and not past someone else's lock", async () => {
  const files = [{ name: "hymn.json", size: 11, sha1: "x" }]
  await denied(updateDoc(hymn(composer), { ...about(composer), rev: 1, files, lock: null }), "pushing while the owner holds the lock")
  await denied(updateDoc(hymn(owner), { ...about(owner), rev: 2, files, lock: null }), "skipping a version")
  await denied(updateDoc(hymn(owner), { ...about(owner), updatedBy: composer.uid, rev: 1, files, lock: null }), "signing someone else's name")
  await updateDoc(hymn(owner), { ...about(owner), rev: 1, files, lock: null })
  await denied(updateDoc(hymn(composer), { ...about(composer), rev: 1, files, lock: null }), "a stale Studio saving the same version again")
  await updateDoc(hymn(composer), { ...about(composer), rev: 2, files, lock: lock(composer) })
  const now = (await getDoc(hymn(listed))).data()
  assert.equal(now.rev, 2)
  assert.equal(now.updatedByName, "Ana")
})

test("the editing lock: one person at a time; the owner can take over; anyone can let go of their own", async () => {
  await denied(updateDoc(hymn(listed), { lock: lock(listed) }), "taking a lock someone holds")
  await denied(updateDoc(hymn(listed), { lock: null }), "releasing someone else's lock")
  await denied(updateDoc(hymn(composer), { lock: { uid: listed.uid, name: "Luis", at: serverTimestamp() } }), "locking in someone else's name")
  await denied(updateDoc(hymn(composer), { lock: lock(composer), rev: 7 }), "changing the version with a lock write")
  await updateDoc(hymn(composer), { lock: lock(composer) }) // renewing
  await updateDoc(hymn(owner), { lock: lock(owner) }) // the owner takes over
  await denied(uploadBytes(file(composer, "hymn.json"), json, { contentType: "application/json" }), "writing files after losing the lock")
  await updateDoc(hymn(owner), { lock: null })
  await updateDoc(hymn(listed), { lock: lock(listed) })
  // a lock older than 10 minutes no longer blocks
  await adb.doc(`studioProjects/${PID}/hymns/santo`).update({ "lock.at": admin.firestore.Timestamp.fromMillis(Date.now() - 11 * 60 * 1000) })
  await updateDoc(hymn(composer), { lock: lock(composer) })
  await updateDoc(hymn(composer), { lock: null })
})

test("only the owner removes a hymn from the project", async () => {
  await setDoc(hymn(composer, "gloria"), { ...about(composer), rev: 0, files: [], lock: lock(composer) })
  await uploadBytes(file(composer, "hymn.json", "gloria"), json, { contentType: "application/json" })
  await updateDoc(hymn(composer, "gloria"), { ...about(composer), rev: 1, files: [], lock: null })
  await denied(deleteDoc(hymn(composer, "gloria")), "a member deleting a hymn")
  await denied(setDoc(hymn(composer, "Bad Slug"), { ...about(composer), rev: 0, files: [], lock: lock(composer) }), "a folder name sharing doesn't allow")
})

test("leaving and being removed: access ends at once, and their lock is freed", async () => {
  await updateDoc(hymn(listed), { lock: lock(listed) })
  await code(composer.call("removeStudioProjectMember", { projectId: PID, uid: listed.uid }), "permission-denied", "a member removing another")
  await code(owner.call("removeStudioProjectMember", { projectId: PID }), "failed-precondition", "the owner leaving")
  await code(stranger.call("removeStudioProjectMember", { projectId: PID }), "permission-denied")
  await listed.call("removeStudioProjectMember", { projectId: PID }) // leaves
  await denied(getDoc(doc(listed.db, "studioProjects", PID)), "reading after leaving")
  await denied(getDoc(hymn(listed)), "reading a hymn after leaving")
  await denied(getBytes(file(listed, "hymn.json")), "reading a file after leaving")
  assert.equal((await getDoc(hymn(owner))).data().lock, null)
  await owner.call("removeStudioProjectMember", { projectId: PID, uid: composer.uid })
  await denied(updateDoc(hymn(composer), { lock: lock(composer) }), "writing after being removed")
})

test("deleteStudioProject: owner only; the project, its hymns and its files are gone", async () => {
  await code(stranger.call("deleteStudioProject", { projectId: PID }), "permission-denied")
  await code(composer.call("deleteStudioProject", { projectId: PID }), "permission-denied")
  await owner.call("deleteStudioProject", { projectId: PID })
  assert.equal((await adb.collection("studioProjects").doc(PID).get()).exists, false)
  assert.equal((await adb.collection("studioProjects").doc(PID).collection("hymns").get()).size, 0)
  const [left] = await admin.storage.getStorage().bucket().getFiles({ prefix: `studioProjects/${PID}/` })
  assert.equal(left.length, 0)
})

test("the rest of the app is untouched: a member's rights here give nothing on published hymns", async () => {
  await denied(setDoc(doc(listed.db, "hymns", "x"), { title: "x", status: "draft" }), "a Studio-access-only person writing hymns")
})

test.after(async () => {
  for (const p of [owner, composer, listed, outsider, stranger]) await deleteApp(p.app)
})
