import { Maximize, Minus, Plus } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { Box, Head } from "@/lib/studio"
import { useT } from "@/hooks/use-locale"
import { cn } from "@/lib/utils"

type View = { s: number; x: number; y: number }

type Props = {
  src: string
  alt: string
  size: [number, number]
  heads: Head[]
  showOk: boolean
  /** Notes changed by hand: marked (in green) where they sit now, linked to where the head was found */
  edited?: { box: Box; from: Box; moved: boolean; label: string }[]
  /** Notes sounding right now during playback (lit in amber) */
  sounding?: Box[]
  /** The selected measure's box (shaded) */
  measure?: Box | null
  /** The selected note's box (ringed and labelled) */
  note?: Box | null
  label?: string
  /** Bumped each time the note sounds, to pulse the ring */
  pulse?: number
  /** Zoom to the note (or the measure) whenever the selection changes */
  follow: boolean
  /** Changes when the selection changes, to re-run "follow" */
  focusKey?: string
  /** A click (not a drag) on the page, in page pixels: select the note or measure there */
  /** extend: ⇧ or ⌘/Ctrl was held, to add the note there to the selection */
  onPick?: (x: number, y: number, extend: boolean) => void
  /** Other selected notes (ringed, without a label) */
  also?: Box[]
  /** Notes added by hand: their squares (in violet) */
  added?: { box: Box; label: string }[]
  /** Words proposed by "Sing the words", written under their noteheads until they are applied or discarded */
  words?: { box: Box; label: string; changed: boolean }[]
  /** Add mode: a click marks a notehead at that point, a drag draws its square */
  adding?: boolean
  onAdd?: (box: Box | null, x: number, y: number) => void
  /** Add mode: the square a click at a point would mark, shown under the pointer */
  ghost?: (x: number, y: number) => Box
  /** What is printed under a square, read live as it is placed, drawn, moved or resized: shown beside it (amber when not sure) */
  probe?: (box: Box) => { text: string; sure: boolean } | null
  /** The selected note's square can be dragged to move it and resized by its corners */
  editable?: boolean
  /** resized: a corner was dragged (the square's centre is no longer where the notehead was marked) */
  onEdit?: (box: Box, resized: boolean) => void
}

type Gesture =
  | { kind: "pan"; x: number; y: number; vx: number; vy: number; moved: boolean }
  | { kind: "draw" | "move" | "resize"; x: number; y: number; px: number; py: number; from: Box; corner: number; moved: boolean }

const MAX = 8
const EDITED = "#059669"
const ADDED = "#7c3aed"
const SOUNDING = "#f59e0b"
const MIN_BOX = 8 // page pixels: the smallest square a note can have
const norm = (b: Box): Box => [Math.round(Math.min(b[0], b[2])), Math.round(Math.min(b[1], b[3])), Math.round(Math.max(b[0], b[2])), Math.round(Math.max(b[1], b[3]))]

/**
 * The page image with the detected noteheads drawn on top, zoomable and pannable:
 * pinch or ⌘/Ctrl + scroll to zoom at the pointer, scroll or drag to pan, buttons to zoom/fit.
 */
export function ScanView({ src, alt, size: [W, H], heads, showOk, edited = [], sounding = [], measure, note, label, pulse = 0, follow, focusKey, onPick, also = [], added = [], words = [], adding = false, onAdd, ghost, probe, editable = false, onEdit }: Props) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const [cw, setCw] = useState(0)
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 })
  const [animate, setAnimate] = useState(false)
  const drag = useRef<Gesture | null>(null)
  // The square being drawn, moved or resized (shown live; the change is made on release)
  const [live, setLive] = useState<{ kind: "draw" | "move" | "resize"; box: Box } | null>(null)
  const [hover, setHover] = useState<"move" | "nwse" | "nesw" | null>(null)
  // Add mode: where the pointer is on the page (for the square a click would mark)
  const [point, setPoint] = useState<[number, number] | null>(null)
  useEffect(() => {
    if (!adding) setPoint(null)
  }, [adding])
  // The square being read: the one in hand, else the one a click would mark.
  const ghostBox = adding && !live && !hover && point && ghost ? ghost(point[0], point[1]) : null
  const probed = live?.box ?? ghostBox
  const probedKey = probed?.join(",")
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reading = useMemo(() => (probed && probe ? probe(probed) : null), [probedKey, probe])

  const base = cw / W // page px → screen px at scale 1 (page as wide as the frame)
  const full = cw * (H / W)
  // The frame is at most ~45% of the window tall so the note editor stays in view; "fit" shows the whole page.
  const ch = Math.min(full, Math.max(260, (typeof window === "undefined" ? 900 : window.innerHeight) * 0.45))
  const MIN = full ? Math.min(1, ch / full) : 1

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setCw(el.clientWidth))
    ro.observe(el)
    setCw(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  // Keep the page covering the frame (no empty margins while zoomed).
  const clamp = useCallback(
    (v: View): View => {
      const s = Math.min(MAX, Math.max(MIN, v.s))
      const w = W * base * s
      const h = H * base * s
      const fit = (pos: number, size: number, frame: number) => (size <= frame ? (frame - size) / 2 : Math.min(0, Math.max(frame - size, pos)))
      return { s, x: fit(v.x, w, cw), y: fit(v.y, h, ch) }
    },
    [W, H, base, cw, ch, MIN],
  )

  // Start (and re-fit after a resize or page change) showing the whole page.
  const fitPage = useCallback((smooth = false) => {
    setAnimate(smooth)
    setView(clamp({ s: MIN, x: 0, y: 0 }))
  }, [clamp, MIN])
  useEffect(() => {
    if (!follow || (!note && !measure)) fitPage()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, cw])

  const zoomAt = (factor: number, px = cw / 2, py = ch / 2, smooth = false) => {
    setAnimate(smooth)
    setView((v) => {
      const s = Math.min(MAX, Math.max(MIN, v.s * factor))
      const k = s / v.s
      return clamp({ s, x: px - (px - v.x) * k, y: py - (py - v.y) * k })
    })
  }

  const focusOn = useCallback(
    (b: Box, smooth = true) => {
      if (!cw) return
      const [x0, y0, x1, y1] = b
      const bw = Math.max(1, x1 - x0) * base
      const bh = Math.max(1, y1 - y0) * base
      const s = Math.min(MAX, Math.max(MIN, Math.min((cw * 0.92) / bw, (ch * 0.9) / bh)))
      const cx = ((x0 + x1) / 2) * base * s
      const cy = ((y0 + y1) / 2) * base * s
      setAnimate(smooth)
      setView(clamp({ s, x: cw / 2 - cx, y: ch / 2 - cy }))
    },
    [cw, ch, base, clamp, MIN],
  )

  // Follow the selection: the note with its measure around it, or the whole measure.
  useEffect(() => {
    // (not while marking notes: the page stays put so the next one can be clicked)
    if (!follow || adding) return
    if (note && measure) {
      // Note in the middle, about a third of the measure wide, its whole system's height.
      const span = Math.max((measure[2] - measure[0]) / 3, (note[2] - note[0]) * 10)
      const cx = (note[0] + note[2]) / 2
      focusOn([cx - span / 2, measure[1], cx + span / 2, measure[3]])
    } else if (note) focusOn([note[0] - 150, note[1] - 150, note[2] + 150, note[3] + 150])
    else if (measure) focusOn(measure)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, follow, cw])

  // Wheel: pinch / ⌘-scroll zooms at the pointer; plain scroll pans while zoomed in.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top)
      } else if (view.s > MIN + 0.001) {
        e.preventDefault()
        setAnimate(false)
        setView((v) => clamp({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
      }
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  })

  const k = base * view.s // page px → screen px now
  const sw = (px: number) => px / k // a stroke `px` screen pixels wide, in page units
  const ring = live && live.kind !== "draw" ? live.box : note
  const canEdit = editable && !!note && !!onEdit
  const toPage = (e: { clientX: number; clientY: number; currentTarget: Element }): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect()
    return [(e.clientX - r.left - view.x) / k, (e.clientY - r.top - view.y) / k]
  }
  // What of the selected note's square is under a point: a corner (0-3: ↖ ↗ ↘ ↙), its body (4), or nothing (-1).
  const grip = (px: number, py: number): number => {
    if (!canEdit || !note) return -1
    const pad = sw(5)
    const [x0, y0, x1, y1] = [note[0] - pad, note[1] - pad, note[2] + pad, note[3] + pad]
    const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
    const c = corners.findIndex(([cx, cy]) => Math.hypot(cx - px, cy - py) <= sw(9))
    if (c >= 0) return c
    return px >= x0 && px <= x1 && py >= y0 && py <= y1 ? 4 : -1
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        ref={box}
        className={cn(
          "relative overflow-hidden rounded-md border bg-white select-none",
          hover === "move" ? "cursor-move" : hover === "nwse" ? "cursor-nwse-resize" : hover === "nesw" ? "cursor-nesw-resize" : adding ? "cursor-crosshair" : onPick ? "cursor-pointer" : view.s > MIN + 0.001 && "cursor-grab active:cursor-grabbing",
          !hover && !adding && onPick && view.s > MIN + 0.001 && "active:cursor-grabbing",
        )}
        style={{ height: ch || undefined }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const [px, py] = toPage(e)
          const g = grip(px, py)
          const at = { x: e.clientX, y: e.clientY, px, py, moved: false }
          if (g >= 0 && note) drag.current = { kind: g === 4 ? "move" : "resize", ...at, from: note, corner: g }
          else if (adding && onAdd) drag.current = { kind: "draw", ...at, from: [px, py, px, py], corner: 2 }
          else drag.current = { kind: "pan", x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const d = drag.current
          const [px, py] = toPage(e)
          if (!d) {
            const g = grip(px, py)
            const h = g < 0 ? null : g === 4 ? "move" : g % 2 === 0 ? "nwse" : "nesw"
            if (h !== hover) setHover(h)
            if (adding && ghost) setPoint([px, py])
            return
          }
          if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) d.moved = true
          if (!d.moved) return
          if (d.kind === "pan") {
            if (view.s <= MIN + 0.001) return
            setAnimate(false)
            setView(clamp({ s: view.s, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }))
          } else if (d.kind === "draw") setLive({ kind: "draw", box: norm([d.px, d.py, px, py]) })
          else if (d.kind === "move") {
            const [dx, dy] = [px - d.px, py - d.py]
            setLive({ kind: "move", box: norm([d.from[0] + dx, d.from[1] + dy, d.from[2] + dx, d.from[3] + dy]) })
          } else {
            // The dragged corner follows the pointer; the opposite one stays.
            const b: Box = [...d.from]
            const left = d.corner === 0 || d.corner === 3
            const top = d.corner === 0 || d.corner === 1
            b[left ? 0 : 2] = left ? Math.min(px, b[2] - MIN_BOX) : Math.max(px, b[0] + MIN_BOX)
            b[top ? 1 : 3] = top ? Math.min(py, b[3] - MIN_BOX) : Math.max(py, b[1] + MIN_BOX)
            setLive({ kind: "resize", box: norm(b) })
          }
        }}
        onPointerUp={(e) => {
          const d = drag.current
          const box = live?.box
          drag.current = null
          setLive(null)
          if (!d) return
          const [px, py] = toPage(e)
          if (d.kind === "draw") {
            // A drag draws the square; a click marks a notehead-sized one at the point.
            const drawn = d.moved && box && box[2] - box[0] >= MIN_BOX && box[3] - box[1] >= MIN_BOX
            if (d.moved ? drawn : e.detail < 2) onAdd?.(drawn ? box : null, px, py)
          } else if (d.kind !== "pan" && d.moved) {
            if (box) onEdit?.(box, d.kind === "resize")
          } else if (!d.moved && onPick && e.detail < 2) onPick(px, py, e.shiftKey || e.metaKey || e.ctrlKey) // a click (no drag) picks what's under the pointer
        }}
        onPointerCancel={() => {
          drag.current = null
          setLive(null)
        }}
        onPointerLeave={() => (hover && setHover(null), point && setPoint(null))}
        onDoubleClick={(e) => {
          if (adding) return
          const r = e.currentTarget.getBoundingClientRect()
          zoomAt(view.s > 2.5 ? MIN / view.s : 2, e.clientX - r.left, e.clientY - r.top, true)
        }}
      >
        {/* The scan stays white in dark mode (it's paper); only the frame follows the theme. */}
        <div
          className={cn("absolute top-0 left-0 origin-top-left", animate && "transition-transform duration-300 ease-out")}
          style={{ width: cw, height: full, transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
        >
          <img src={src} alt={alt} draggable={false} className="block size-full" />
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full">
            {measure && (
              <rect x={measure[0]} y={measure[1]} width={measure[2] - measure[0]} height={measure[3] - measure[1]} fill="#0ea5e9" fillOpacity={0.07} stroke="#0ea5e9" strokeOpacity={0.6} strokeWidth={sw(1.5)} strokeDasharray={`${sw(6)} ${sw(4)}`} rx={sw(4)} />
            )}
            {heads.filter((h) => showOk || !h.ok).map((h, i) => (
              <g key={i}>
                <rect x={h.x0 - 3} y={h.y0 - 3} width={h.x1 - h.x0 + 6} height={h.y1 - h.y0 + 6} fill="none" stroke={h.ok ? "#dc2626" : "#c026d3"} strokeOpacity={note ? 0.45 : 1} strokeWidth={sw(h.ok ? 1 : 2)} rx={3} />
                {!h.ok && <text x={h.x0} y={h.y1 + sw(14)} fill="#c026d3" fontSize={sw(12)} fontWeight={600}>{h.pitch}?</text>}
              </g>
            ))}
            {edited.map((e, i) => {
              const cx = (e.box[0] + e.box[2]) / 2
              return (
                <g key={`e${i}`}>
                  {e.moved && <line x1={(e.from[0] + e.from[2]) / 2} y1={(e.from[1] + e.from[3]) / 2} x2={cx} y2={(e.box[1] + e.box[3]) / 2} stroke={EDITED} strokeWidth={sw(1.5)} strokeDasharray={`${sw(3)} ${sw(3)}`} />}
                  <rect x={e.box[0] - sw(3)} y={e.box[1] - sw(3)} width={e.box[2] - e.box[0] + sw(6)} height={e.box[3] - e.box[1] + sw(6)} fill={EDITED} fillOpacity={0.15} stroke={EDITED} strokeWidth={sw(2)} rx={sw(4)} />
                  <text x={e.box[2] + sw(5)} y={(e.box[1] + e.box[3]) / 2 + sw(4)} fill={EDITED} fontSize={sw(11)} fontWeight={700} stroke="#fff" strokeWidth={sw(3)} paintOrder="stroke">✎ {e.label}</text>
                </g>
              )
            })}
            {added.map((a, i) => (
              <g key={`a${i}`}>
                <rect x={a.box[0] - 3} y={a.box[1] - 3} width={a.box[2] - a.box[0] + 6} height={a.box[3] - a.box[1] + 6} fill={ADDED} fillOpacity={0.12} stroke={ADDED} strokeWidth={sw(2)} rx={3} />
                <text x={a.box[2] + sw(5)} y={(a.box[1] + a.box[3]) / 2 + sw(4)} fill={ADDED} fontSize={sw(11)} fontWeight={700} stroke="#fff" strokeWidth={sw(3)} paintOrder="stroke">+ {a.label}</text>
              </g>
            ))}
            {words.map((w, i) => (
              <text key={`w${i}`} x={(w.box[0] + w.box[2]) / 2} y={w.box[3] + sw(15)} textAnchor="middle" fill={w.changed ? "#0369a1" : "#64748b"} fontSize={sw(12)} fontWeight={w.changed ? 700 : 500} stroke="#fff" strokeWidth={sw(3)} paintOrder="stroke">{w.label}</text>
            ))}
            {also.map((b, i) => (
              <rect key={`m${i}`} x={b[0] - sw(4)} y={b[1] - sw(4)} width={b[2] - b[0] + sw(8)} height={b[3] - b[1] + sw(8)} fill="#0ea5e9" fillOpacity={0.15} stroke="#0ea5e9" strokeWidth={sw(2.5)} rx={sw(4)} />
            ))}
            {sounding.map((b, i) => (
              <rect key={`s${i}`} x={b[0] - sw(5)} y={b[1] - sw(5)} width={b[2] - b[0] + sw(10)} height={b[3] - b[1] + sw(10)} fill={SOUNDING} fillOpacity={0.45} stroke="#d97706" strokeWidth={sw(2.5)} rx={sw(5)} />
            ))}
            {ghostBox && (
              <rect x={ghostBox[0]} y={ghostBox[1]} width={ghostBox[2] - ghostBox[0]} height={ghostBox[3] - ghostBox[1]} fill={ADDED} fillOpacity={0.08} stroke={ADDED} strokeOpacity={0.7} strokeWidth={sw(1.5)} strokeDasharray={`${sw(3)} ${sw(3)}`} rx={sw(3)} pointerEvents="none" />
            )}
            {live?.kind === "draw" && (
              <rect x={live.box[0]} y={live.box[1]} width={live.box[2] - live.box[0]} height={live.box[3] - live.box[1]} fill={ADDED} fillOpacity={0.12} stroke={ADDED} strokeWidth={sw(2)} strokeDasharray={`${sw(4)} ${sw(3)}`} rx={sw(3)} />
            )}
            {ring && (
              <g>
                {!live && (
                  <circle key={pulse} cx={(ring[0] + ring[2]) / 2} cy={(ring[1] + ring[3]) / 2} r={sw(10)} fill="#0ea5e9" fillOpacity={0.35}>
                    <animate attributeName="r" from={sw(8)} to={sw(34)} dur="0.7s" fill="freeze" />
                    <animate attributeName="fill-opacity" from="0.45" to="0" dur="0.7s" fill="freeze" />
                  </circle>
                )}
                <rect x={ring[0] - sw(5)} y={ring[1] - sw(5)} width={ring[2] - ring[0] + sw(10)} height={ring[3] - ring[1] + sw(10)} fill="#0ea5e9" fillOpacity={0.15} stroke="#0284c7" strokeWidth={sw(2.5)} rx={sw(5)} />
                {canEdit &&
                  [[ring[0] - sw(5), ring[1] - sw(5)], [ring[2] + sw(5), ring[1] - sw(5)], [ring[2] + sw(5), ring[3] + sw(5)], [ring[0] - sw(5), ring[3] + sw(5)]].map(([hx, hy], i) => (
                    <rect key={i} x={hx - sw(4)} y={hy - sw(4)} width={sw(8)} height={sw(8)} fill="#fff" stroke="#0284c7" strokeWidth={sw(1.5)} rx={sw(1.5)} />
                  ))}
              </g>
            )}
          </svg>
        </div>
        {probed && reading && (
          <div
            className={cn("pointer-events-none absolute z-10 -translate-x-1/2 translate-y-2 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium text-white shadow", reading.sure ? "bg-violet-600" : "bg-amber-600")}
            style={{ left: view.x + ((probed[0] + probed[2]) / 2) * k, top: view.y + probed[3] * k }}
            aria-live="polite"
          >
            {reading.text}
          </div>
        )}
        {ring && label && (
          <div
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-[calc(100%+10px)] whitespace-nowrap rounded-md bg-sky-600 px-2 py-0.5 text-xs font-medium text-white shadow"
            style={{ left: view.x + ((ring[0] + ring[2]) / 2) * k, top: view.y + ring[1] * k, transition: animate ? "left 300ms ease-out, top 300ms ease-out" : undefined }}
          >
            ♪ {label}
          </div>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        <Button size="icon-sm" variant="outline" onClick={() => zoomAt(1 / 1.5, undefined, undefined, true)} disabled={view.s <= MIN} aria-label={t("scan.zoomOut")}><Minus /></Button>
        <span className="w-12 text-center text-xs tabular-nums text-muted-foreground">{Math.round((view.s / MIN) * 100)}%</span>
        <Button size="icon-sm" variant="outline" onClick={() => zoomAt(1.5, undefined, undefined, true)} disabled={view.s >= MAX} aria-label={t("scan.zoomIn")}><Plus /></Button>
        <Button size="sm" variant="ghost" onClick={() => fitPage(true)} disabled={view.s <= MIN + 0.001}><Maximize /> {t("scan.fit")}</Button>
        <span className="ml-2 text-xs text-muted-foreground">{t("scan.help")}</span>
      </div>
    </div>
  )
}
