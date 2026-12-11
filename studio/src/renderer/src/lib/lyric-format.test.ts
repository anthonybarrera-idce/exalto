/** Tests for line indents in lyrics (lib/lyric-format.ts): leading tabs, one per level. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { addColumn, addRow, canAddColumn, cleanSection, indentOf, indentedRuns, normalizeIndent, rebaseMarks, removeColumn, removeRow, rowsOf, shiftLines, unindent, withRows, type Marked } from "./lyric-format.ts"

test("indent level: tabs, or four spaces (from two) per level, at most four", () => {
  assert.equal(indentOf("Santo"), 0)
  assert.equal(indentOf(" Santo"), 0)
  assert.equal(indentOf("  Santo"), 1)
  assert.equal(indentOf("\t\tSanto"), 2)
  assert.equal(indentOf("        Santo"), 2)
  assert.equal(indentOf("\t\t\t\t\t\tSanto"), 4)
  assert.equal(normalizeIndent("    Señor"), "\tSeñor")
  assert.equal(unindent("\t\tSeñor mío"), "Señor mío")
})

test("saving keeps the indent as tabs, trims the rest, and moves marks with it", () => {
  const saved = cleanSection({ lines: ["Santo, santo ", "    Señor omnipotente", "   ", "\tAmén"], marks: [{ line: 1, start: 4, end: 9, b: true }] })
  assert.deepEqual(saved.lines, ["Santo, santo", "\tSeñor omnipotente", "\tAmén"])
  assert.deepEqual(saved.marks, [{ line: 1, start: 1, end: 6, b: true }])
})

test("display runs leave the indent out", () => {
  const r = indentedRuns({ lines: ["\tSeñor mío"], marks: [{ line: 0, start: 0, end: 6, b: true }] }, 0)
  assert.equal(r.indent, 1)
  assert.deepEqual(r.runs.map((x) => [x.text, x.b]), [["Señor", true], [" mío", false]])
  assert.deepEqual(indentedRuns({ lines: ["\t\tA"] }, 0), { indent: 2, runs: [{ text: "A", b: false, i: false, u: false }] })
})

test("Tab indents the caret's line and moves the caret with its words", () => {
  const r = shiftLines("ab\ncd\nef", [1, 1, 0, 0, 0, 0, 0, 0], 4, 4, 1)
  assert.equal(r.text, "ab\n\tcd\nef")
  assert.deepEqual(r.flags, [1, 1, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual([r.start, r.end], [5, 5])
})

test("Tab on a selection takes every line it touches, but not one it only ends at", () => {
  const r = shiftLines("ab\ncd\nef", new Array(8).fill(0), 1, 6, 1)
  assert.equal(r.text, "\tab\n\tcd\nef")
  assert.deepEqual([r.start, r.end], [2, 8])
})

test("Shift+Tab outdents one level and stops at none", () => {
  assert.equal(shiftLines("\tab\n\t\tcd", new Array(8).fill(0), 0, 8, -1).text, "ab\n\tcd")
  const none = shiftLines("ab", [0, 0], 1, 1, -1)
  assert.equal(none.text, "ab")
  assert.equal(shiftLines("\t\t\t\tab", new Array(6).fill(0), 0, 0, 1).text, "\t\t\t\tab")
})

test("an indent-only change keeps bold, italic and underline (words compare the same)", () => {
  const prev: Marked[] = [{ lines: ["Santo", "Señor"], marks: [{ line: 1, start: 0, end: 5, b: true }] }]
  const next = rebaseMarks<Marked>(prev, [{ lines: ["Santo", "\tSeñor"] }])
  assert.deepEqual(next[0].marks, [{ line: 1, start: 1, end: 6, b: true }])
})

// Columns for part of a block (`rows`).
const nested: Marked = {
  lines: ["Venid", "Ven", "a mí", "Ven, ven", "a mí", "Amén"],
  marks: [{ line: 3, start: 0, end: 3, b: true }],
  rows: [{ columns: [{ lines: 1 }] }, { columns: [{ lines: 2, voice: "men" }, { lines: 2, voice: "women" }] }, { columns: [{ lines: 1 }] }],
}

test("rowsOf splits a block into full-width parts and columns, marks counted per column", () => {
  const rows = rowsOf(nested)
  assert.deepEqual(rows.map((r) => r.map((p) => p.lines)), [[["Venid"]], [["Ven", "a mí"], ["Ven, ven", "a mí"]], [["Amén"]]])
  assert.equal(rows[1][1].voice, "women")
  assert.deepEqual(rows[1][1].marks, [{ line: 0, start: 0, end: 3, b: true }])
})

test("withRows writes rows back the same, and a single part as plain columns", () => {
  assert.deepEqual(withRows({ lines: [] } as Marked, rowsOf(nested)), nested)
  const one = withRows<Marked>({ lines: [] }, [[{ lines: ["a"] }, { lines: ["b"], voice: "men" }]])
  assert.deepEqual(one, { lines: ["a", "b"], columns: [{ lines: 1 }, { lines: 1, voice: "men" }] })
  assert.equal("rows" in one, false)
  // A block without rows reads as one part.
  assert.equal(rowsOf({ lines: ["x", "y"], columns: [{ lines: 1 }, { lines: 1 }] }).length, 1)
})

test("columns are added to the last part; a new full-width part goes at the bottom", () => {
  const plain: Marked = { lines: ["Venid"] }
  const step1 = addRow(plain)
  assert.equal(rowsOf(step1).length, 2)
  const step2 = addColumn(step1)
  assert.deepEqual(rowsOf(step2).map((r) => r.length), [1, 2])
  assert.equal(canAddColumn(step2), true)
  assert.equal(canAddColumn(step2, 0), true)
})

test("removing a column leaves a full-width part; removing a part moves its words up", () => {
  const r = removeColumn(nested, 1, 1)
  assert.deepEqual(rowsOf(r).map((x) => x.map((p) => p.lines)), [[["Venid"]], [["Ven", "a mí", "Ven, ven", "a mí"]], [["Amén"]]])
  const gone = removeRow(nested, 2)
  assert.deepEqual(rowsOf(gone).map((x) => x.map((p) => p.lines)), [[["Venid"]], [["Ven", "a mí"], ["Ven, ven", "a mí", "Amén"]]])
  assert.deepEqual(removeRow(nested, 0).lines, nested.lines)
})

test("saving drops empty parts and joins full-width parts that end up next to each other", () => {
  const s: Marked = { lines: ["Venid", "", "", "Amén"], rows: [{ columns: [{ lines: 1 }] }, { columns: [{ lines: 1 }, { lines: 1 }] }, { columns: [{ lines: 1 }] }] }
  assert.deepEqual(cleanSection(s), { lines: ["Venid", "Amén"] })
  const kept = cleanSection(nested)
  assert.deepEqual(kept.rows, nested.rows)
})

test("a words-only change keeps the parts; a different line count drops them", () => {
  const same = rebaseMarks<Marked>([nested], [{ lines: nested.lines.map((l) => l.toUpperCase()) }])[0]
  assert.deepEqual(same.rows, nested.rows)
  const fewer = rebaseMarks<Marked>([nested], [{ lines: ["Venid"] }])[0]
  assert.equal(fewer.rows, undefined)
})

test("a column or a full-width part goes into or after the part chosen (the one typed in)", () => {
  const withCol = addColumn(nested, 0)
  assert.deepEqual(rowsOf(withCol).map((r) => r.length), [2, 2, 1])
  const after = addRow(nested, 0)
  assert.deepEqual(rowsOf(after).map((r) => r.map((p) => p.lines)), [[["Venid"]], [[]], [["Ven", "a mí"], ["Ven, ven", "a mí"]], [["Amén"]]])
  assert.equal(canAddColumn(nested, 1), true)
})
