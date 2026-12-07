import { Bold, Italic, Underline, X } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { BOLD, ITALIC, UNDERLINE, VOICES, columnsOf, lineRuns, removeColumn, withBlock, withColumns, type LyricVoice, type Marked } from "@/lib/lyric-format"

/**
 * The lines of one lyrics block, one line per row, with bold / italic / underline for the selected text
 * (buttons, or ⌘/Ctrl+B, I, U). Reads and writes plain `lines` plus `marks` (lib/lyric-format.ts).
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
  labels: { bold: string; italic: string; underline: string }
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
            <button
              key={cmd}
              type="button"
              disabled={disabled}
              aria-label={label}
              aria-pressed={!!(active & bit)}
              title={`${label} (${MAC ? "⌘" : "Ctrl+"}${key.toUpperCase()})`}
              // Keep the text selection: a normal click would move focus to the button first.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(cmd)}
              className={`inline-flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 ${active & bit ? "bg-muted text-foreground" : ""}`}
            >
              <Icon />
            </button>
          )
        })}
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
          className={`min-h-[4.75rem] w-full px-2.5 py-2 text-base leading-relaxed break-words whitespace-pre-wrap outline-none md:text-sm ${disabled ? "cursor-not-allowed opacity-50" : ""}`}
          onInput={emit}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const c = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey ? COMMANDS.find((x) => x.key === e.key.toLowerCase()) : undefined
            if (c) (e.preventDefault(), run(c.cmd))
            // One line per row: a plain line break, never a new paragraph element.
            else if (e.key === "Enter") (e.preventDefault(), run("insertLineBreak"))
          }}
          onPaste={(e) => {
            // Pasted text comes in as plain words (no fonts, colors or markup from the source).
            e.preventDefault()
            e.clipboardData.getData("text/plain").replace(/\r/g, "").split("\n").forEach((line, i) => {
              if (i) run("insertLineBreak")
              if (line) run("insertText", line)
            })
          }}
          onDrop={(e) => e.preventDefault()}
        />
      </div>
    </div>
  )
}

/**
 * A lyrics block's lines: one editor, or one per column when the block has columns (words set side by side,
 * e.g. men's and women's voices), each optionally titled Men or Women. Columns are added with `addColumn` (lib/lyric-format.ts).
 */
export function LyricColumnsEditor({
  value,
  onChange,
  labels,
  placeholder,
  disabled,
}: {
  value: Marked
  onChange: (next: Marked) => void
  labels: { bold: string; italic: string; underline: string; columnTitle: string; noTitle: string; men: string; women: string; removeColumn: string }
  placeholder?: string
  disabled?: boolean
}) {
  const parts = columnsOf(value)
  const set = (ci: number, patch: { lines?: string[]; marks?: Marked["marks"]; voice?: LyricVoice }) =>
    onChange(withColumns({ lines: [] } as Marked, parts.map((p, k) => (k === ci ? { ...p, ...patch } : p))))
  if (parts.length < 2) return <LyricLinesEditor value={parts[0]} onChange={(next) => onChange(next)} labels={labels} placeholder={placeholder} disabled={disabled} />
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${parts.length}, minmax(0, 1fr))` }}>
      {parts.map((p, ci) => (
        <div key={ci} className="flex min-w-0 flex-col gap-1.5">
          <div className="flex items-center gap-1">
            <select
              value={p.voice ?? ""}
              onChange={(e) => set(ci, { voice: VOICES.find((v) => v === e.target.value) })}
              aria-label={labels.columnTitle}
              disabled={disabled}
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-transparent px-1.5 text-xs font-medium outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
            >
              <option value="">{labels.noTitle}</option>
              {VOICES.map((v) => (
                <option key={v} value={v}>{labels[v]}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={disabled}
              aria-label={labels.removeColumn}
              title={labels.removeColumn}
              onClick={() => onChange(removeColumn(value, ci))}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4"
            >
              <X />
            </button>
          </div>
          <LyricLinesEditor value={p} onChange={({ lines, marks }) => set(ci, { lines, marks })} labels={labels} placeholder={placeholder} disabled={disabled} />
        </div>
      ))}
    </div>
  )
}
