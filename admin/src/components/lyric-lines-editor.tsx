import { Bold, Italic, ListIndentDecrease, ListIndentIncrease, Underline, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Tip } from "@/components/icon-tip"
import { BOLD, ITALIC, UNDERLINE, VOICES, lineRuns, normalizeIndent, removeColumn, removeRow, rowsOf, shiftLines, withBlock, withRows, type LyricVoice, type Marked } from "@/lib/lyric-format"

/**
 * The lines of one lyrics block, one line per row, with bold / italic / underline for the selected text
 * (buttons, or ⌘/Ctrl+B, I, U), and an indent for the lines the selection touches (buttons, or Tab / Shift+Tab).
 * Reads and writes plain `lines` plus `marks`; an indent is leading tabs in the line (lib/lyric-format.ts).
 * The same component is in the Hymn Studio (studio/src/renderer/src/components/lyric-lines-editor.tsx); keep them alike.
 */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

function toHtml(value: Marked) {
  const html = value.lines
    .map((_, li) =>
      lineRuns(value, li)
        .map((r) => {
          let h = esc(r.text)
          if (r.u) h = `<u>${h}</u>`
          if (r.i) h = `<i>${h}</i>`
          if (r.b) h = `<b>${h}</b>`
          return h
        })
        .join(""),
    )
    .join("<br>")
  // A line break at the very end doesn't show as an empty last line unless another follows it.
  return value.lines.length > 1 && value.lines[value.lines.length - 1] === "" ? `${html}<br>` : html
}

const BLOCKS = new Set(["DIV", "P", "LI"])

function styleOf(el: HTMLElement) {
  const tag = el.tagName
  const weight = el.style.fontWeight
  return (
    (tag === "B" || tag === "STRONG" || weight === "bold" || Number(weight) >= 600 ? BOLD : 0) |
    (tag === "I" || tag === "EM" || el.style.fontStyle === "italic" ? ITALIC : 0) |
    (tag === "U" || el.style.textDecoration.includes("underline") || el.style.textDecorationLine.includes("underline") ? UNDERLINE : 0)
  )
}

/** The editable's content as text ("\n" between lines) and one style value per character. */
function readDom(root: HTMLElement): { text: string; flags: number[] } {
  let text = ""
  const flags: number[] = []
  let started = false // anything read yet (text, a line break or a block)
  let afterBlock = false // a block just closed: what follows starts a new line
  const newline = () => ((text += "\n"), flags.push(0))
  const add = (s: string, f: number) => {
    if (!s) return
    if (afterBlock) newline()
    afterBlock = false
    started = true
    text += s
    for (let k = 0; k < s.length; k++) flags.push(s[k] === "\n" ? 0 : f)
  }
  // A <br> that ends its block (or the whole text) is the browser's placeholder, not a line of its own.
  const closesBlock = (br: Node) => {
    for (let n: Node = br; n !== root; n = n.parentNode!) {
      if (n.nextSibling) return false
      if (BLOCKS.has((n.parentNode as HTMLElement).tagName)) return true
    }
    return true
  }
  const walk = (node: Node, f: number) => {
    if (node.nodeType === Node.TEXT_NODE) return add((node.nodeValue ?? "").replace(/\u00a0/g, " ").replace(/\r/g, ""), f)
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as HTMLElement
    if (el.tagName === "BR") {
      if (closesBlock(el)) return
      if (afterBlock) newline()
      afterBlock = false
      started = true
      return newline()
    }
    const block = BLOCKS.has(el.tagName)
    // Each block (<div>, <p>) is a line of its own.
    if (block) (started && newline(), (afterBlock = false), (started = true))
    for (const child of Array.from(el.childNodes)) walk(child, f | styleOf(el))
    if (block) afterBlock = true
  }
  for (const child of Array.from(root.childNodes)) walk(child, 0)
  // Like a closing <br>, a line break at the very end of the text is the browser's placeholder for the caret
  // (after Enter at the end it keeps two, and only one of them is a line).
  let tail: Node | null = root.lastChild
  while (tail && tail.nodeType === Node.ELEMENT_NODE && tail.lastChild) tail = tail.lastChild
  if (tail?.nodeType === Node.TEXT_NODE && tail.nodeValue?.endsWith("\n")) (text = text.slice(0, -1)), flags.pop()
  return { text, flags }
}

/** Where `offset` of the text is in the editable after `toHtml`: text nodes count their characters, <br> one. */
function pointAt(root: Node, offset: number): [Node, number] {
  let left = offset
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      const len = n.nodeValue?.length ?? 0
      if (left <= len) return [n, left]
      left -= len
    } else if ((n as Element).tagName === "BR") {
      if (left === 0) return [n.parentNode!, Array.prototype.indexOf.call(n.parentNode!.childNodes, n)]
      left -= 1
    }
  }
  return [root, root.childNodes.length]
}

// Stand-ins for the selection's ends while the text is read (private-use characters, never in lyrics).
const SEL_START = "\ue000"
const SEL_END = "\ue001"

const keyOf = (v: Marked) => JSON.stringify([v.lines, v.marks ?? []])
const COMMANDS = [
  { cmd: "bold", bit: BOLD, Icon: Bold, key: "b" },
  { cmd: "italic", bit: ITALIC, Icon: Italic, key: "i" },
  { cmd: "underline", bit: UNDERLINE, Icon: Underline, key: "u" },
] as const
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

export function LyricLinesEditor({
  value,
  onChange,
  labels,
  placeholder,
  disabled,
}: {
  value: Marked
  onChange: (next: { lines: string[]; marks?: Marked["marks"] }) => void
  labels: { bold: string; italic: string; underline: string; indent: string; outdent: string }
  placeholder?: string
  disabled?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  /** What the editable shows now; it's rewritten only when the value changes from outside (reset, AI fix, Balance lines). */
  const shown = useRef<string | null>(null)
  const [active, setActive] = useState(0)

  useLayoutEffect(() => {
    const k = keyOf(value)
    if (k === shown.current || !ref.current) return
    ref.current.innerHTML = toHtml(value)
    shown.current = k
  }, [value])

  useEffect(() => {
    const onSelection = () => {
      const el = ref.current
      const sel = document.getSelection()
      if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode)) return setActive(0)
      setActive(COMMANDS.reduce((a, c) => a | (document.queryCommandState(c.cmd) ? c.bit : 0), 0))
    }
    document.addEventListener("selectionchange", onSelection)
    return () => document.removeEventListener("selectionchange", onSelection)
  }, [])

  const emit = () => {
    const { text, flags } = readDom(ref.current!)
    const next = withBlock({ lines: [] } as Marked, text, flags)
    shown.current = keyOf(next)
    onChange({ lines: next.lines, marks: next.marks })
  }
  /**
   * Indent (1) or outdent (-1) the lines the selection touches. False when there was nothing to do (no
   * selection here, or every line already as far as it goes), so Tab / Shift+Tab can move focus instead.
   */
  const shift = (delta: 1 | -1) => {
    const el = ref.current
    const sel = document.getSelection()
    if (!el || !sel?.rangeCount || !el.contains(sel.getRangeAt(0).startContainer)) return false
    const range = sel.getRangeAt(0)
    const tail = range.cloneRange()
    tail.collapse(false)
    tail.insertNode(document.createTextNode(SEL_END))
    range.collapse(true)
    range.insertNode(document.createTextNode(SEL_START))
    const read = readDom(el)
    const start = read.text.indexOf(SEL_START)
    const end = read.text.indexOf(SEL_END) - 1
    const keep = (_: unknown, k: number) => read.text[k] !== SEL_START && read.text[k] !== SEL_END
    const text = read.text.replace(SEL_START, "").replace(SEL_END, "")
    const flags = read.flags.filter(keep)
    const next = shiftLines(text, flags, start, end, delta)
    const block = withBlock({ lines: [] } as Marked, next.text, next.flags)
    el.innerHTML = toHtml(block)
    shown.current = keyOf(block)
    const r = document.createRange()
    r.setStart(...pointAt(el, next.start))
    r.setEnd(...pointAt(el, next.end))
    sel.removeAllRanges()
    sel.addRange(r)
    if (next.text === text) return false
    onChange({ lines: block.lines, marks: block.marks })
    return true
  }
  // execCommand keeps the browser's own undo history and fires `input`, which reads the result back.
  const run = (cmd: string, arg?: string) => {
    ref.current?.focus()
    document.execCommand(cmd, false, arg)
  }

  return (
    <div className="rounded-lg border border-input bg-transparent transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
      <div className="flex items-center gap-0.5 border-b border-input px-1.5 py-1">
        {COMMANDS.map(({ cmd, bit, Icon, key }) => {
          const label = labels[cmd]
          return (
            <Tip key={cmd} label={`${label} (${MAC ? "⌘" : "Ctrl+"}${key.toUpperCase()})`}>
            <button
              type="button"
              disabled={disabled}
              aria-label={label}
              aria-pressed={!!(active & bit)}
              // Keep the text selection: a normal click would move focus to the button first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(cmd)}
              className={`inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 ${active & bit ? "bg-muted text-foreground" : ""}`}
            >
              <Icon />
            </button>
            </Tip>
          )
        })}
        <span aria-hidden className="mx-1 h-4 w-px bg-input" />
        {([
          { delta: 1, Icon: ListIndentIncrease, label: labels.indent, key: "Tab" },
          { delta: -1, Icon: ListIndentDecrease, label: labels.outdent, key: "Shift+Tab" },
        ] as const).map(({ delta, Icon, label, key }) => (
          <Tip key={delta} label={`${label} (${key})`}>
          <button
            type="button"
            disabled={disabled}
            aria-label={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              ref.current?.focus()
              shift(delta)
            }}
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4"
          >
            <Icon />
          </button>
          </Tip>
        ))}
      </div>
      <div className="relative">
        {placeholder && value.lines.every((l) => !l) && (
          <div aria-hidden className="pointer-events-none absolute inset-x-2.5 top-2 text-base text-muted-foreground md:text-sm">{placeholder}</div>
        )}
        <div
          ref={ref}
          role="textbox"
          aria-multiline
          aria-label={placeholder}
          aria-disabled={disabled}
          contentEditable={!disabled}
          suppressContentEditableWarning
          spellCheck
          className={`min-h-[4.75rem] w-full px-2.5 py-2 text-base leading-relaxed break-words whitespace-pre-wrap outline-none [tab-size:4] md:text-sm ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
          onInput={emit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const c = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey ? COMMANDS.find((x) => x.key === e.key.toLowerCase()) : undefined
            if (c) (e.preventDefault(), run(c.cmd))
            // One line per row: a plain line break, never a new paragraph element.
            else if (e.key === "Enter") (e.preventDefault(), run("insertLineBreak"))
            // Tab / Shift+Tab indent and outdent; when there's nothing left to do, they move focus as usual.
            else if (e.key === "Tab" && !e.metaKey && !e.ctrlKey && !e.altKey) {
              const delta = e.shiftKey ? -1 : 1
              if (shift(delta)) e.preventDefault()
            }
          }}
          onPaste={(e) => {
            // Pasted text comes in as plain words (no fonts, colors or markup from the source).
            e.preventDefault()
            e.clipboardData.getData("text/plain").replace(/\r/g, "").split("\n").forEach((line, i) => {
              if (i) run("insertLineBreak")
              // An indent (tabs, or spaces from elsewhere) is kept, written as tabs.
              if (line) run("insertText", line.trim() ? normalizeIndent(line) : line)
            })
          }}
          onDrop={(e) => e.preventDefault()}
        />
      </div>
    </div>
  )
}

const ICON_BUTTON =
  "inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4"

/**
 * A lyrics block's lines: one editor, or one per column when the block has columns (words set side by side,
 * e.g. men's and women's voices), each optionally titled Men or Women. A block can also have columns for only
 * part of it: its parts go top to bottom, each full width or in columns (`rows`). Columns are added with
 * `addColumn`, full-width parts with `addRow` (lib/lyric-format.ts); `onFocusPart` says which part was last
 * typed in, so those act on it.
 */
export function LyricColumnsEditor({
  value,
  onChange,
  labels,
  placeholder,
  disabled,
  onFocusPart,
}: {
  value: Marked
  onChange: (next: Marked) => void
  /** Part `ri` (top to bottom) got the focus. */
  onFocusPart?: (ri: number) => void
  labels: {
    bold: string
    italic: string
    underline: string
    indent: string
    outdent: string
    columnTitle: string
    noTitle: string
    men: string
    women: string
    removeColumn: string
    fullWidth: string
    removePart: string
  }
  placeholder?: string
  disabled?: boolean
}) {
  const rows = rowsOf(value)
  const set = (ri: number, ci: number, patch: { lines?: string[]; marks?: Marked["marks"]; voice?: LyricVoice }) =>
    onChange(withRows({ lines: [] } as Marked, rows.map((r, k) => (k === ri ? r.map((p, j) => (j === ci ? { ...p, ...patch } : p)) : r))))
  if (rows.length < 2 && rows[0].length < 2)
    return (
      <div onFocus={() => onFocusPart?.(0)}>
        <LyricLinesEditor value={rows[0][0]} onChange={(next) => onChange(next)} labels={labels} placeholder={placeholder} disabled={disabled} />
      </div>
    )
  return (
    <div className="flex flex-col gap-3">
      {rows.map((parts, ri) =>
        parts.length < 2 ? (
          // A full-width part of a block that also has columns.
          <div key={ri} className="flex min-w-0 flex-col gap-1.5" onFocus={() => onFocusPart?.(ri)}>
            <div className="flex h-7 items-center gap-1">
              <span className="flex-1 text-xs font-medium text-muted-foreground">{labels.fullWidth}</span>
              <Tip label={labels.removePart}>
                <button type="button" disabled={disabled} aria-label={labels.removePart} onClick={() => onChange(removeRow(value, ri))} className={ICON_BUTTON}>
                  <X />
                </button>
              </Tip>
            </div>
            <LyricLinesEditor value={parts[0]} onChange={({ lines, marks }) => set(ri, 0, { lines, marks })} labels={labels} placeholder={placeholder} disabled={disabled} />
          </div>
        ) : (
          <div key={ri} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))` }} onFocus={() => onFocusPart?.(ri)}>
            {parts.map((p, ci) => (
              <div key={ci} className="flex min-w-0 flex-col gap-1.5">
                <div className="flex items-center gap-1">
                  <select
                    value={p.voice ?? ""}
                    onChange={(e) => set(ri, ci, { voice: VOICES.find((v) => v === e.target.value) })}
                    aria-label={labels.columnTitle}
                    disabled={disabled}
                    className="h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-1.5 text-xs font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
                  >
                    <option value="">{labels.noTitle}</option>
                    {VOICES.map((v) => (
                      <option key={v} value={v}>{labels[v]}</option>
                    ))}
                  </select>
                  <Tip label={labels.removeColumn}>
                    <button type="button" disabled={disabled} aria-label={labels.removeColumn} onClick={() => onChange(removeColumn(value, ci, ri))} className={ICON_BUTTON}>
                      <X />
                    </button>
                  </Tip>
                </div>
                <LyricLinesEditor value={p} onChange={({ lines, marks }) => set(ri, ci, { lines, marks })} labels={labels} placeholder={placeholder} disabled={disabled} />
              </div>
            ))}
          </div>
        ),
      )}
    </div>
  )
}
