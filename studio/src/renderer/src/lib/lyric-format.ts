/**
 * Bold, italic and underline in hymn lyrics.
 *
 * THE SAME FILE lives in the three apps; change them together:
 *   studio/src/renderer/src/lib/lyric-format.ts, admin/src/lib/lyric-format.ts, exalto/src/lib/lyric-format.ts
 *
 * Stored shape (Firestore `hymns.lyrics[]`, Studio's hymn.json): a section keeps its plain `lines` and gets an
 * optional `marks` list. Each mark styles characters start..end (UTF-16 offsets, end exclusive) of one line:
 *   { type: "verse", number: 1, lines: ["Santo, santo, santo"], marks: [{ line: 0, start: 0, end: 5, b: true }] }
 * `lines` never holds markup, so search, syllables, practice.json, plain-text export and app versions that
 * don't know `marks` keep showing the plain words. No `marks` key means no formatting.
 *
 * Columns (words set side by side, e.g. for men's and women's voices): `lines` holds the first column's lines,
 * then the second's…, and an optional `columns` list says how many lines each column has and whose it is, if
 * set ("men" or "women": each app shows that title in its own language):
 *   { type: "chorus", lines: ["Ven", "a mí", "Ven, ven", "a mí"], columns: [{ lines: 2, voice: "men" }, { lines: 2, voice: "women" }] }
 * An app version that doesn't know `columns` shows the columns one after the other. Marks keep counting lines
 * over the whole `lines` list.
 *
 * Columns for part of a block (lines sung together, then men's and women's words side by side, then together
 * again): an optional `rows` list splits `lines` top to bottom into parts, each one or more columns as above. A
 * part with one column is full width:
 *   { type: "verse", lines: ["Venid", "Ven", "a mí", "Ven, ven", "a mí", "Amén"],
 *     rows: [{ columns: [{ lines: 1 }] }, { columns: [{ lines: 2, voice: "men" }, { lines: 2, voice: "women" }] }, { columns: [{ lines: 1 }] }] }
 * A block with a single part keeps using `columns` (no `rows`), so it reads as before everywhere. An app version
 * that doesn't know `rows` shows the lines one under the other, as it does for unknown `columns`.
 *
 * Indents (an indented second line or refrain): a line starts with one tab per indent level, at most MAX_INDENT:
 *   { type: "verse", number: 1, lines: ["Santo, santo, santo", "\tSeñor omnipotente"] }
 * The tabs are ordinary characters of the line (marks count them too). Tools that work on words split on
 * whitespace and never see them; displays draw `indentOf(line)` levels of space and the line without them
 * (`indentedRuns`). An app version that doesn't know indents shows the tab as a little space before the line.
 */
export type LyricMark = { line: number; start: number; end: number; b?: true; i?: true; u?: true }
export const VOICES = ["men", "women"] as const
export type LyricVoice = (typeof VOICES)[number]
export type LyricColumn = { lines: number; voice?: LyricVoice }
/** One part of a block, top to bottom: its columns (one column: full width). */
export type LyricRow = { columns: LyricColumn[] }
export type Marked = { lines: string[]; marks?: LyricMark[]; columns?: LyricColumn[]; rows?: LyricRow[] }
/** One column of a block, with marks counted from its own first line. */
export type ColumnPart = { lines: string[]; marks?: LyricMark[]; voice?: LyricVoice }
export const MAX_COLUMNS = 3
export type LyricRun = { text: string; b: boolean; i: boolean; u: boolean }

export const BOLD = 1
export const ITALIC = 2
export const UNDERLINE = 4

const bitsOf = (m: LyricMark) => (m.b ? BOLD : 0) | (m.i ? ITALIC : 0) | (m.u ? UNDERLINE : 0)

/** One style value per character of a line. Marks that don't fit the line are clamped or ignored. */
function lineFlags(line: string, li: number, marks: LyricMark[] | undefined): number[] {
  const f = new Array<number>(line.length).fill(0)
  if (!Array.isArray(marks)) return f
  for (const m of marks) {
    if (!m || m.line !== li) continue
    const end = Math.min(line.length, Number(m.end) || 0)
    for (let k = Math.max(0, Number(m.start) || 0); k < end; k++) f[k] |= bitsOf(m)
  }
  return f
}

function runsOf(text: string, flags: number[]): LyricRun[] {
  const runs: LyricRun[] = []
  for (let k = 0; k < text.length; ) {
    let e = k + 1
    while (e < text.length && flags[e] === flags[k]) e++
    runs.push({ text: text.slice(k, e), b: !!(flags[k] & BOLD), i: !!(flags[k] & ITALIC), u: !!(flags[k] & UNDERLINE) })
    k = e
  }
  return runs
}

export const MAX_INDENT = 4
const LEAD = /^[ \t\u00a0]*/
/** How many characters of the line are its indent (tabs, or spaces pasted from elsewhere). */
export const leadOf = (line: string) => LEAD.exec(line)![0].length
/** The line's indent level: one per leading tab, and one per four leading spaces (from 2), at most MAX_INDENT. */
export function indentOf(line: string): number {
  let tabs = 0
  let spaces = 0
  for (const c of line.slice(0, leadOf(line))) {
    if (c === "\t") tabs++
    else spaces++
  }
  return Math.min(MAX_INDENT, tabs + Math.floor((spaces + 2) / 4))
}
/** The line without its indent: its words. */
export const unindent = (line: string) => line.slice(leadOf(line))
/** The line with its indent written the stored way (one tab per level): "    Señor" → "\tSeñor". */
export const normalizeIndent = (line: string) => "\t".repeat(indentOf(line)) + unindent(line)

/** A line as runs of equally styled text, for rendering. A line without formatting is one plain run. */
export function lineRuns(section: Marked, li: number): LyricRun[] {
  const line = section.lines[li] ?? ""
  if (!section.marks?.length) return [{ text: line, b: false, i: false, u: false }]
  return runsOf(line, lineFlags(line, li, section.marks))
}

/** A line's indent level and its runs without the indent, for displays that draw the indent as space. */
export function indentedRuns(section: Marked, li: number): { indent: number; runs: LyricRun[] } {
  const line = section.lines[li] ?? ""
  let drop = leadOf(line)
  const runs: LyricRun[] = []
  for (const r of lineRuns(section, li)) {
    if (drop >= r.text.length) {
      drop -= r.text.length
      continue
    }
    runs.push(drop ? { ...r, text: r.text.slice(drop) } : r)
    drop = 0
  }
  return { indent: indentOf(line), runs }
}

/**
 * Indent (delta 1) or outdent (-1) every line that start..end touches in a block's text (lines joined by "\n"),
 * for Tab / Shift+Tab. The indent is rewritten as tabs; styles and the selection follow the text.
 */
export function shiftLines(text: string, flags: number[], start: number, end: number, delta: 1 | -1) {
  // A selection that ends right at the start of a line doesn't take that line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end
  const out: string[] = []
  const outFlags: number[] = []
  const edits: { from: number; lead: number; indent: number }[] = []
  let at = 0
  text.split("\n").forEach((line, li) => {
    if (li) outFlags.push(0)
    const from = at
    at += line.length + 1
    if (from > last || from + line.length < start) {
      out.push(line)
      outFlags.push(...flags.slice(from, from + line.length))
      return
    }
    const lead = leadOf(line)
    const indent = Math.max(0, Math.min(MAX_INDENT, indentOf(line) + delta))
    edits.push({ from, lead, indent })
    out.push("\t".repeat(indent) + line.slice(lead))
    outFlags.push(...new Array<number>(indent).fill(0), ...flags.slice(from + lead, from + line.length))
  })
  // Where a position of the old text is in the new one: inside a rewritten indent it stays put (at most the new indent).
  const move = (p: number) => {
    let shift = 0
    for (const x of edits) {
      if (p <= x.from) break
      if (p >= x.from + x.lead) shift += x.indent - x.lead
      else return x.from + shift + Math.min(p - x.from, x.indent)
    }
    return p + shift
  }
  return { text: out.join("\n"), flags: outFlags, start: move(start), end: move(end) }
}

export const hasMarks = (section: Marked) => !!section.marks?.length

/** A section as one text (lines joined by "\n") with one style value per character: the form editors work on. */
export function blockOf(section: Marked): { text: string; flags: number[] } {
  const flags: number[] = []
  section.lines.forEach((line, li) => {
    if (li) flags.push(0)
    flags.push(...lineFlags(line, li, section.marks))
  })
  return { text: section.lines.join("\n"), flags }
}

/** The section with this text and styles. Keeps its other fields; drops `marks` when nothing is styled. */
export function withBlock<T extends Marked>(section: T, text: string, flags: number[]): T {
  const lines = text.split("\n")
  const marks: LyricMark[] = []
  let at = 0
  lines.forEach((line, li) => {
    for (let k = 0; k < line.length; ) {
      const v = flags[at + k] ?? 0
      let e = k + 1
      while (e < line.length && (flags[at + e] ?? 0) === v) e++
      if (v) marks.push({ line: li, start: k, end: e, ...(v & BOLD ? { b: true as const } : {}), ...(v & ITALIC ? { i: true as const } : {}), ...(v & UNDERLINE ? { u: true as const } : {}) })
      k = e
    }
    at += line.length + 1
  })
  const { marks: _old, ...rest } = section
  return { ...rest, lines, ...(marks.length ? { marks } : {}) } as T
}

export function withoutMarks<T extends Marked>(section: T): T {
  if (!("marks" in section)) return section
  const { marks: _old, ...rest } = section
  return rest as T
}

/**
 * The block as its columns: one part when it has none. Counts that don't fit `lines` are clamped, and the
 * last column takes whatever lines are left.
 */
export function columnsOf(section: Marked): ColumnPart[] {
  const cols = Array.isArray(section.columns) && section.columns.length > 1 ? section.columns : null
  if (!cols) return [{ lines: section.lines, ...(section.marks?.length ? { marks: section.marks } : {}) }]
  let at = 0
  return cols.map((c, ci) => {
    const left = section.lines.length - at
    const count = ci === cols.length - 1 ? left : Math.min(left, Math.max(0, Math.floor(Number(c?.lines) || 0)))
    const from = at
    at += count
    const marks = (Array.isArray(section.marks) ? section.marks : [])
      .filter((m) => m && m.line >= from && m.line < from + count)
      .map((m) => ({ ...m, line: m.line - from }))
    return { lines: section.lines.slice(from, from + count), ...(marks.length ? { marks } : {}), ...(VOICES.includes(c?.voice as LyricVoice) ? { voice: c.voice } : {}) }
  })
}

/** The section made of these columns. Keeps its other fields; one column (or none) leaves no `columns` key. */
export function withColumns<T extends Marked>(section: T, parts: ColumnPart[]): T {
  const lines: string[] = []
  const marks: LyricMark[] = []
  for (const p of parts) {
    for (const m of p.marks ?? []) marks.push({ ...m, line: m.line + lines.length })
    lines.push(...p.lines)
  }
  const { marks: _m, columns: _c, rows: _r, ...rest } = section
  const columns = parts.map((p) => ({ lines: p.lines.length, ...(p.voice ? { voice: p.voice } : {}) }))
  return { ...rest, lines, ...(marks.length ? { marks } : {}), ...(parts.length > 1 ? { columns } : {}) } as T
}

/**
 * The block as its parts, top to bottom, each part its columns (one column: full width). A block without `rows`
 * is one part (its `columns`). Counts that don't fit `lines` are clamped; the last column takes what's left.
 */
export function rowsOf(section: Marked): ColumnPart[][] {
  const rows = Array.isArray(section.rows) && section.rows.length ? section.rows : null
  if (!rows) return [columnsOf(section)]
  const marks = Array.isArray(section.marks) ? section.marks : []
  let at = 0
  return rows.map((r, ri) => {
    const cols = Array.isArray(r?.columns) && r.columns.length ? r.columns : [{ lines: 0 }]
    return cols.map((c, ci) => {
      const left = section.lines.length - at
      const last = ri === rows.length - 1 && ci === cols.length - 1
      const count = last ? left : Math.min(left, Math.max(0, Math.floor(Number(c?.lines) || 0)))
      const from = at
      at += count
      const ms = marks.filter((m) => m && m.line >= from && m.line < from + count).map((m) => ({ ...m, line: m.line - from }))
      return { lines: section.lines.slice(from, from + count), ...(ms.length ? { marks: ms } : {}), ...(VOICES.includes(c?.voice as LyricVoice) ? { voice: c.voice } : {}) }
    })
  })
}

/** The section made of these parts. One part is written as `columns` (or nothing), several as `rows`. */
export function withRows<T extends Marked>(section: T, rows: ColumnPart[][]): T {
  const kept = rows.filter((r) => r.length)
  if (kept.length <= 1) return withColumns(section, kept[0] ?? [{ lines: [] }])
  const lines: string[] = []
  const marks: LyricMark[] = []
  for (const row of kept) {
    for (const p of row) {
      for (const m of p.marks ?? []) marks.push({ ...m, line: m.line + lines.length })
      lines.push(...p.lines)
    }
  }
  const { marks: _m, columns: _c, rows: _r, ...rest } = section
  const layout = kept.map((row) => ({ columns: row.map((p) => ({ lines: p.lines.length, ...(p.voice ? { voice: p.voice } : {}) })) }))
  return { ...rest, lines, ...(marks.length ? { marks } : {}), rows: layout } as T
}

const lastRow = (section: Marked) => rowsOf(section).length - 1
/** Whether the block has more than one part (some lines full width, some in columns). */
export const hasRows = (section: Marked) => rowsOf(section).length > 1
/** The block with a new, empty full-width part after part `after` (the last part, by default): lines after a set of columns. */
export function addRow<T extends Marked>(section: T, after = lastRow(section)): T {
  const rows = rowsOf(section)
  const at = Math.max(0, Math.min(rows.length, after + 1))
  return withRows(section, [...rows.slice(0, at), [{ lines: [] }], ...rows.slice(at)])
}
/**
 * The block without part `ri`: its lines join the end of the part above (the start of the one below, for the first),
 * in that part's last (first) column.
 */
export function removeRow<T extends Marked>(section: T, ri: number): T {
  const rows = rowsOf(section)
  if (rows.length < 2 || !rows[ri]) return section
  const moved = withColumns({ lines: [] } as Marked, rows[ri].map((p) => ({ lines: p.lines, marks: p.marks })))
  const real = moved.lines.some((l) => l.trim())
  const next = rows.map((row) => row.slice())
  if (real) {
    const into = ri > 0 ? ri - 1 : 1
    const ci = ri > 0 ? next[into].length - 1 : 0
    const target = next[into][ci]
    const joined = ri > 0 ? withColumns({ lines: [] } as Marked, [target, moved]) : withColumns({ lines: [] } as Marked, [moved, target])
    next[into][ci] = { lines: joined.lines, ...(joined.marks ? { marks: joined.marks } : {}), ...(target.voice ? { voice: target.voice } : {}) }
  }
  return withRows(section, next.filter((_, k) => k !== ri))
}

/** Whether part `ri` (the last part, by default) can take another column. */
export const canAddColumn = (section: Marked, ri = lastRow(section)) => (rowsOf(section)[ri]?.length ?? MAX_COLUMNS) < MAX_COLUMNS
/** The block with one more (empty) column at the right of part `ri` (the last part, by default). */
export function addColumn<T extends Marked>(section: T, ri = lastRow(section)): T {
  const rows = rowsOf(section)
  if (!rows[ri]) return section
  return withRows(section, rows.map((r, k) => (k === ri ? [...r, { lines: [] }] : r)))
}
/**
 * The block without column `ci` of part `ri`: its lines move to the end of the column before it (the next one, for
 * the first). A part left with one column is full width.
 */
export function removeColumn<T extends Marked>(section: T, ci: number, ri = 0): T {
  const rows = rowsOf(section)
  const parts = rows[ri]
  if (!parts || parts.length < 2 || !parts[ci]) return section
  const into = ci > 0 ? ci - 1 : 1
  const [a, b] = ci > 0 ? [parts[into], parts[ci]] : [parts[ci], parts[into]]
  const real = (p: ColumnPart) => (p.lines.some((l) => l.trim()) ? p : { ...p, lines: [], marks: undefined })
  const merged = withColumns({ lines: [] } as Marked, [real(a), real(b)])
  const kept = parts[into]
  const next = parts.map((p, k) => (k === into ? { lines: merged.lines, marks: merged.marks, voice: kept.voice } : p)).filter((_, k) => k !== ci)
  return withRows(section, rows.map((r, k) => (k === ri ? next : r)))
}

function setLayout<T extends Marked>(section: T, layout: { columns?: LyricColumn[]; rows?: LyricRow[] }): T {
  const { columns: _c, rows: _r, ...rest } = section
  return { ...rest, ...(layout.columns ? { columns: layout.columns } : {}), ...(layout.rows ? { rows: layout.rows } : {}) } as T
}

/** Turn a style on for start..end, or off if all of it already has it. Line breaks are never styled. */
export function toggleFlags(text: string, flags: number[], start: number, end: number, bit: number): number[] {
  const idx: number[] = []
  for (let k = Math.max(0, start); k < Math.min(text.length, end); k++) if (text[k] !== "\n") idx.push(k)
  const next = flags.slice()
  const on = idx.length > 0 && idx.every((k) => flags[k] & bit)
  for (const k of idx) next[k] = on ? next[k] & ~bit : next[k] | bit
  return next
}

/** Which styles all of start..end has (for the toolbar's pressed state). With no selection: the character before the caret. */
export function flagsAt(text: string, flags: number[], start: number, end: number): number {
  if (end <= start) return start > 0 && text[start - 1] !== "\n" ? (flags[start - 1] ?? 0) : 0
  let all = BOLD | ITALIC | UNDERLINE
  let any = false
  for (let k = start; k < end; k++) {
    if (text[k] === "\n") continue
    all &= flags[k] ?? 0
    any = true
  }
  return any ? all : 0
}

/** Styles after the text was edited in one place (typing, deleting, replacing a word): typed text takes the style it continues. */
export function editFlags(oldText: string, flags: number[], newText: string): number[] {
  if (oldText === newText) return flags
  const max = Math.min(oldText.length, newText.length)
  let p = 0
  while (p < max && oldText[p] === newText[p]) p++
  let s = 0
  while (s < max - p && oldText[oldText.length - 1 - s] === newText[newText.length - 1 - s]) s++
  const removed = oldText.length - p - s
  const inherit = removed > 0 ? (flags[p] ?? 0) : p > 0 && oldText[p - 1] !== "\n" ? (flags[p - 1] ?? 0) : 0
  const inserted = Array.from(newText.slice(p, newText.length - s), (c) => (c === "\n" ? 0 : inherit))
  return [...flags.slice(0, p), ...inserted, ...flags.slice(oldText.length - s)]
}

const WS = /\s/

/** Styles after the same words were re-broken into different lines (Balance lines). Null if the words differ. */
function reflowFlags(oldText: string, flags: number[], newText: string): number[] | null {
  const out = new Array<number>(newText.length).fill(0)
  let o = 0
  for (let k = 0; k < newText.length; k++) {
    if (WS.test(newText[k])) continue
    while (o < oldText.length && WS.test(oldText[o])) o++
    if (oldText[o] !== newText[k]) return null
    out[k] = flags[o++] ?? 0
  }
  while (o < oldText.length && WS.test(oldText[o])) o++
  if (o !== oldText.length) return null
  // A space between two words styled alike is styled too (so an underline doesn't break between them).
  for (let k = 1; k < newText.length - 1; k++) {
    if (newText[k] !== " ") continue
    let n = k + 1
    while (n < newText.length && newText[n] === " ") n++
    out[k] = out[k - 1] & (out[n] ?? 0)
  }
  return out
}

/**
 * Carry formatting over to sections whose words were changed by something that only knows plain text
 * (the plain-text tab, an AI fix, undoing a correction, Balance lines). `next`'s own marks are ignored.
 * Sections are matched by position; when blocks were added or removed, only unchanged blocks keep theirs.
 * A block keeps its columns (and parts) while it has the same number of lines.
 */
export function rebaseMarks<T extends Marked>(prev: Marked[], next: T[]): T[] {
  const sameShape = prev.length === next.length
  return next.map((n, i) => {
    const p = prev[i]
    const same = !!p && p.lines.length === n.lines.length
    const rows = same && p.rows && p.rows.length > 1 ? p.rows : undefined
    const columns = same && !rows && p.columns && p.columns.length > 1 ? p.columns : undefined
    return setLayout(rebased(p, n, sameShape), { columns, rows })
  })
}

function rebased<T extends Marked>(p: Marked | undefined, n: T, sameShape: boolean): T {
  if (!p?.marks?.length) return withoutMarks(n)
  const a = blockOf(p)
  const text = n.lines.join("\n")
  if (a.text === text) return withBlock(n, text, a.flags)
  const reflowed = reflowFlags(a.text, a.flags, text)
  if (reflowed) return withBlock(n, text, reflowed)
  return sameShape ? withBlock(n, text, editFlags(a.text, a.flags, text)) : withoutMarks(n)
}

/**
 * What gets saved: lines trimmed (an indent is kept, as tabs), empty lines, columns and parts dropped, with the
 * formatting moved to match. Full-width parts next to each other (without a title) become one.
 */
export function cleanSection<T extends Marked>(section: T): T {
  const rows: ColumnPart[][] = []
  for (const row of rowsOf(section)) {
    const parts = row.map((p) => ({ ...cleanPart(p), ...(p.voice ? { voice: p.voice } : {}) })).filter((p) => p.lines.length)
    if (!parts.length) continue
    const prev = rows[rows.length - 1]
    if (prev?.length === 1 && parts.length === 1 && !prev[0].voice && !parts[0].voice) {
      const joined = withColumns({ lines: [] } as Marked, [prev[0], parts[0]])
      rows[rows.length - 1] = [{ lines: joined.lines, ...(joined.marks ? { marks: joined.marks } : {}) }]
    } else rows.push(parts)
  }
  return withRows(section, rows)
}

function cleanPart(section: ColumnPart): ColumnPart {
  const texts: string[] = []
  const flags: number[] = []
  section.lines.forEach((line, li) => {
    const t = line.trim()
    if (!t) return
    const lead = line.length - line.trimStart().length
    const indent = "\t".repeat(indentOf(line))
    if (texts.length) flags.push(0)
    flags.push(...new Array<number>(indent.length).fill(0), ...lineFlags(line, li, section.marks).slice(lead, lead + t.length))
    texts.push(indent + t)
  })
  return texts.length ? withBlock({ lines: [] } as ColumnPart, texts.join("\n"), flags) : { lines: [] }
}
