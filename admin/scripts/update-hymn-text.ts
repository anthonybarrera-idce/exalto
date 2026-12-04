/**
 * Replace the title and lyrics of EXISTING hymns with the ones read from their slide decks
 * (prepared in ~/Documents/Himnos/_exalto-output/close-title-lyrics.json).
 *
 *   node scripts/update-hymn-text.ts <close-title-lyrics.json>            # preview only, writes nothing
 *   node scripts/update-hymn-text.ts <close-title-lyrics.json> --apply    # writes
 *
 * Per hymn it changes only: title, lyrics, repeatChorus, updatedAt, updatedBy (+ one audit-log entry).
 * It never creates a hymn and never touches status, number, hymnal or recordings. A hymn is skipped if
 * it no longer exists or its hymnal/number differ from the file. Before writing, the current title and
 * lyrics of every hymn are saved next to the input file (update-hymn-text-backup-<time>.json).
 *
 * Credentials as in scripts/set-role.ts (GOOGLE_APPLICATION_CREDENTIALS, never committed).
 */
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { applicationDefault, initializeApp } from "firebase-admin/app"
import { FieldValue, getFirestore } from "firebase-admin/firestore"

import type { LyricSection } from "../src/lib/types.ts"

type Row = { id: string; hymnalId: string; number: number | null; oldTitle: string; title: string; lyrics: LyricSection[]; repeatChorus: boolean }

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith("--"))
const apply = args.includes("--apply")
if (!file) {
  console.error("Usage: node scripts/update-hymn-text.ts <close-title-lyrics.json> [--apply]")
  process.exit(1)
}
const rows = JSON.parse(readFileSync(file, "utf8")) as Row[]

const firebaserc = JSON.parse(readFileSync(new URL("../.firebaserc", import.meta.url), "utf8")) as { projects?: { default?: string } }
const projectId = process.env.FIREBASE_PROJECT_ID ?? firebaserc.projects?.default ?? "exalto-fe127"
initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId } : { credential: applicationDefault(), projectId })
const db = getFirestore()
db.settings({ preferRest: true })

const lines = (l: LyricSection[] = []) => l.reduce((n, s) => n + (s.lines?.length ?? 0), 0)
const backup: unknown[] = []
const ready: Row[] = []
for (const r of rows) {
  const snap = await db.collection("hymns").doc(r.id).get()
  if (!snap.exists) { console.log(`SKIP ${r.id}: not found`); continue }
  const d = snap.data()!
  if (d.hymnalId !== r.hymnalId || (d.number ?? null) !== (r.number ?? null)) {
    console.log(`SKIP ${r.id}: hymnal/number changed (${d.hymnalId} ${d.number})`); continue
  }
  console.log(`${r.id.padEnd(13)} "${d.title}" → "${r.title}"   lyrics ${lines(d.lyrics)} → ${lines(r.lyrics)} lines`)
  backup.push({ id: r.id, title: d.title, lyrics: d.lyrics ?? [], repeatChorus: d.repeatChorus ?? false })
  ready.push(r)
}

if (!apply) {
  console.log(`\nPreview only: ${ready.length} hymn(s) would change. Run again with --apply to write.`)
  process.exit(0)
}

const backupFile = join(dirname(file), `update-hymn-text-backup-${Date.now()}.json`)
writeFileSync(backupFile, JSON.stringify(backup, null, 2))
console.log(`Backup of the current titles and lyrics: ${backupFile}`)

for (let i = 0; i < ready.length; i += 200) {
  const batch = db.batch()
  for (const r of ready.slice(i, i + 200)) {
    batch.update(db.collection("hymns").doc(r.id), {
      title: r.title.trim(),
      lyrics: r.lyrics,
      repeatChorus: r.repeatChorus,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: "update-hymn-text-script",
    })
    batch.set(db.collection("auditLog").doc(), {
      actorUid: "update-hymn-text-script",
      actorName: "Title/lyrics script",
      action: "Replaced title and lyrics from slides",
      target: `Hymn ${r.number ?? ""} "${r.title}" (was "${r.oldTitle}")`,
      at: FieldValue.serverTimestamp(),
    })
  }
  await batch.commit()
}
console.log(`Updated ${ready.length} hymn(s) in ${projectId}.`)
