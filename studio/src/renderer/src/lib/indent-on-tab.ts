import type { KeyboardEvent } from "react"
import { shiftLines } from "@/lib/lyric-format"

/**
 * Tab / Shift+Tab in a plain-text lyrics box: indent or outdent the lines the selection touches (as tabs).
 * Goes through the browser's editing, so undo works; does nothing (Tab moves focus) when no line can move.
 */
export function indentOnTab(e: KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
  const el = e.currentTarget
  const text = el.value
  const next = shiftLines(text, new Array<number>(text.length).fill(0), el.selectionStart, el.selectionEnd, e.shiftKey ? -1 : 1)
  if (next.text === text) return
  e.preventDefault()
  // Replace only the part that changed.
  let p = 0
  while (p < text.length && text[p] === next.text[p]) p++
  let s = 0
  while (s < text.length - p && s < next.text.length - p && text[text.length - 1 - s] === next.text[next.text.length - 1 - s]) s++
  el.setSelectionRange(p, text.length - s)
  const insert = next.text.slice(p, next.text.length - s)
  document.execCommand(insert ? "insertText" : "delete", false, insert)
  el.setSelectionRange(next.start, next.end)
}
