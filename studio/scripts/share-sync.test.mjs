// Run with: node --test scripts/share-sync.test.mjs   (Node 22.18+ reads the .ts file directly)
import assert from "node:assert/strict"
import { test } from "node:test"
import { decide, differs, lockedBy, LOCK_MS } from "../src/renderer/src/lib/share-sync.ts"

const f = (name, sha1) => ({ name, size: 1, sha1 })
const A = [f("hymn.json", "a1"), f("x.mid", "m1")]
const A2 = [f("hymn.json", "a2"), f("x.mid", "m1")]
const map = (files) => Object.fromEntries(files.map((x) => [x.name, x.sha1]))
const base = { inProject: true, owner: false }

test("differs ignores the re-rendered MIDI but sees edits, added and removed files", () => {
  assert.equal(differs([f("hymn.json", "a1"), f("x.mid", "other")], map(A)), false)
  assert.equal(differs(A2, map(A)), true)
  assert.equal(differs([...A, f("pages/page1.png", "p")], map(A)), true)
  assert.equal(differs([f("x.mid", "m1")], map(A)), true)
})

test("a hymn only on this computer is uploaded when it is in the shared project", () => {
  assert.equal(decide({ ...base, local: A, tracked: undefined, remote: undefined }), "push")
  assert.equal(decide({ ...base, inProject: false, local: A, tracked: undefined, remote: undefined }), "synced")
})

test("a hymn only in the shared copy is downloaded, but not while its first upload is going", () => {
  assert.equal(decide({ ...base, local: null, tracked: undefined, remote: { rev: 3, files: A } }), "pull")
  assert.equal(decide({ ...base, local: null, tracked: undefined, remote: { rev: 0, files: [] } }), "wait")
})

test("in sync, local edit, remote edit, and both", () => {
  const tracked = { projectId: "p", rev: 2, files: map(A) }
  assert.equal(decide({ ...base, local: A, tracked, remote: { rev: 2, files: A } }), "synced")
  assert.equal(decide({ ...base, local: A2, tracked, remote: { rev: 2, files: A } }), "push")
  assert.equal(decide({ ...base, local: A, tracked, remote: { rev: 3, files: A2 } }), "pull")
  assert.equal(decide({ ...base, local: A2, tracked, remote: { rev: 3, files: [f("hymn.json", "a3")] } }), "conflict")
  // both sides ended up with the same files: nothing to choose
  assert.equal(decide({ ...base, local: A2, tracked, remote: { rev: 3, files: A2 } }), "adopt")
})

test("a local hymn with the same name as a shared one is never overwritten silently", () => {
  assert.equal(decide({ ...base, inProject: false, local: A, tracked: undefined, remote: { rev: 1, files: A2 } }), "conflict")
  assert.equal(decide({ ...base, local: A, tracked: undefined, remote: { rev: 1, files: A2 } }), "conflict")
  assert.equal(decide({ ...base, local: A, tracked: undefined, remote: { rev: 1, files: A } }), "adopt")
})

test("removal: the owner's removal reaches members; a member's local removal doesn't delete the shared copy", () => {
  const tracked = { projectId: "p", rev: 2, files: map(A) }
  assert.equal(decide({ ...base, local: A, tracked, remote: undefined }), "removed")
  assert.equal(decide({ ...base, local: null, tracked, remote: undefined }), "forget")
  assert.equal(decide({ ...base, local: null, tracked, remote: { rev: 2, files: A } }), "pull")
  assert.equal(decide({ ...base, owner: true, local: null, tracked, remote: { rev: 2, files: A } }), "unshare")
  assert.equal(decide({ ...base, inProject: false, local: A, tracked, remote: { rev: 2, files: A } }), "reassign")
  assert.equal(decide({ ...base, owner: true, inProject: false, local: A, tracked, remote: { rev: 2, files: A } }), "unshare")
})

test("an interrupted first upload is finished by the next sync", () => {
  const tracked = { projectId: "p", rev: 0, files: {} }
  assert.equal(decide({ ...base, local: A, tracked, remote: { rev: 0, files: [] } }), "push")
  assert.equal(decide({ ...base, local: A, tracked: undefined, remote: { rev: 0, files: [] } }), "push")
})

test("locks: someone else's live lock blocks, my own and expired ones don't", () => {
  const now = 1_000_000_000
  assert.equal(lockedBy({ uid: "them", name: "Ana", at: now - 1000 }, "me", now), "Ana")
  assert.equal(lockedBy({ uid: "me", name: "Me", at: now - 1000 }, "me", now), null)
  assert.equal(lockedBy({ uid: "them", name: "Ana", at: now - LOCK_MS - 1 }, "me", now), null)
  assert.equal(lockedBy(null, "me", now), null)
})
