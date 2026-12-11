/**
 * What is printed under the add-note square: a light reader of the page's pixels, for the live guess
 * shown while the square is placed, dragged or resized on Review score (lib/note-guess.ts).
 *
 * It looks only at a small window around the square, so it runs in well under a millisecond and can be
 * called on every pointer move. It follows the converter's own ideas (services/hymn-studio
 * `shape_omr.py`): take the staff lines out, find the notehead, see whether it is solid or hollow, find
 * its stem and count the flags or beams on it, and look for a dot to its right and an accidental to its
 * left. A head's shape is compared with the shapes of the heads the converter already read on the page.
 *
 * Every answer says how sure it is (`sure`): a guess the pixels don't clearly support is reported as
 * such, never dressed up as a reading.
 */
export type Box = [number, number, number, number]
/** A page in black and white: `ink[y * w + x]` is 1 where the page is dark. */
export type Bitmap = { w: number; h: number; ink: Uint8Array }

/** RGBA pixels (a canvas's ImageData) → black and white, as the converter does (darker than mid-grey is ink). */
export function toBitmap(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Bitmap {
  const ink = new Uint8Array(w * h)
  for (let i = 0, p = 0; i < ink.length; i++, p += 4) ink[i] = rgba[p + 3] > 127 && rgba[p] * 0.299 + rgba[p + 1] * 0.587 + rgba[p + 2] * 0.114 < 128 ? 1 : 0
  return { w, h, ink }
}

export type Glyph = {
  kind: "note" | "rest" | "none"
  /** Length in quarter notes; null when nothing was recognized */
  dur: number | null
  /** The length is read clearly (a stem and its flags, or a plain hollow head) */
  durSure: boolean
  filled: boolean
  stem: boolean
  flags: number
  dotted: boolean
  /** A sharp, flat or natural printed to the left of the head */
  accidental: "#" | "b" | "n" | null
  /** The notehead (or the rest) itself, in page pixels */
  head: Box | null
  /** Its outline with any hole filled, at a fixed size (see `SIL_W` x `SIL_H`), for comparing shapes */
  silhouette: Uint8Array | null
  /** False when the pixels don't clearly show what this is */
  sure: boolean
}

const NOTHING: Glyph = { kind: "none", dur: null, durSure: false, filled: false, stem: false, flags: 0, dotted: false, accidental: null, head: null, silhouette: null, sure: false }

/** A window of the page copied out, so it can be cleaned without touching the page. */
type Win = { x0: number; y0: number; w: number; h: number; a: Uint8Array }

function cut(bm: Bitmap, x0: number, y0: number, x1: number, y1: number): Win {
  x0 = Math.max(0, Math.floor(x0))
  y0 = Math.max(0, Math.floor(y0))
  const w = Math.max(0, Math.min(bm.w, Math.ceil(x1)) - x0)
  const h = Math.max(0, Math.min(bm.h, Math.ceil(y1)) - y0)
  const a = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) a.set(bm.ink.subarray((y0 + y) * bm.w + x0, (y0 + y) * bm.w + x0 + w), y * w)
  return { x0, y0, w, h, a }
}

/** For each pixel, the length of the run of ink it is in, down its column (`vertical`) or along its row. */
function runs({ w, h, a }: Win, vertical: boolean): Uint16Array {
  const out = new Uint16Array(w * h)
  const [outer, inner, so, si] = vertical ? [w, h, 1, w] : [h, w, w, 1]
  for (let o = 0; o < outer; o++) {
    for (let i = 0; i < inner; ) {
      if (!a[o * so + i * si]) {
        i++
        continue
      }
      let j = i
      while (j < inner && a[o * so + j * si]) j++
      for (let k = i; k < j; k++) out[o * so + k * si] = j - i
      i = j
    }
  }
  return out
}

/** Take the staff lines out of the window: long thin rows of ink, kept where something crosses them. */
function removeStaffLines(win: Win, sp: number) {
  const { w, h, a } = win
  const across = runs(win, false)
  const isLine = new Uint8Array(h)
  for (let y = 0; y < h; y++) {
    let longest = 0
    for (let x = 0; x < w; x++) if (across[y * w + x] > longest) longest = across[y * w + x]
    isLine[y] = longest >= w * 0.6 ? 1 : 0
  }
  for (let y = 0; y < h; ) {
    if (!isLine[y]) {
      y++
      continue
    }
    let y1 = y
    while (y1 < h && isLine[y1]) y1++
    // (a band this thick is a beam, not a line)
    if (y1 - y <= Math.max(2, sp * 0.3)) {
      for (let x = 0; x < w; x++) {
        const above = y > 0 && a[(y - 1) * w + x] ? 1 : 0
        const below = y1 < h && a[y1 * w + x] ? 1 : 0
        if (above && below) continue // something runs through the line here
        // Ink on one side only: part of a head resting on the line when that ink is more than a hair.
        const more = above ? y - 2 >= 0 && a[(y - 2) * w + x] : below ? y1 + 1 < h && a[(y1 + 1) * w + x] : 0
        if (more) continue
        for (let k = y; k < y1; k++) a[k * w + x] = 0
      }
    }
    y = y1
  }
  // Ledger lines: thin strokes wider than any notehead.
  const up = runs(win, true)
  const along = runs(win, false)
  for (let i = 0; i < a.length; i++) if (a[i] && up[i] <= Math.max(2, sp * 0.14) && along[i] >= sp * 1.5) a[i] = 0
}

type Blob = { x0: number; y0: number; x1: number; y1: number; n: number; px: number[] }

/** The connected patches of ink in the window (touching by a side or a corner). */
function blobs({ w, h, a }: Win): Blob[] {
  const seen = new Uint8Array(w * h)
  const out: Blob[] = []
  for (let s = 0; s < a.length; s++) {
    if (!a[s] || seen[s]) continue
    const b: Blob = { x0: w, y0: h, x1: 0, y1: 0, n: 0, px: [] }
    const stack = [s]
    seen[s] = 1
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      const y = (i - x) / w
      b.px.push(i)
      b.n++
      if (x < b.x0) b.x0 = x
      if (x > b.x1) b.x1 = x
      if (y < b.y0) b.y0 = y
      if (y > b.y1) b.y1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const j = ny * w + nx
          if (a[j] && !seen[j]) (seen[j] = 1), stack.push(j)
        }
    }
    out.push(b)
  }
  return out
}

/** A patch on its own small canvas, with the paper enclosed by it counted (`holes`) and filled in (`solid`). */
function fillHoles(b: Blob, w: number) {
  const bw = b.x1 - b.x0 + 1
  const bh = b.y1 - b.y0 + 1
  const solid = new Uint8Array(bw * bh).fill(1)
  const ink = new Uint8Array(bw * bh)
  for (const i of b.px) ink[(((i - (i % w)) / w) - b.y0) * bw + ((i % w) - b.x0)] = 1
  // Paper reachable from the edge is outside; what is left is ink or a hole.
  const stack: number[] = []
  const open = (x: number, y: number) => {
    const j = y * bw + x
    if (!ink[j] && solid[j]) (solid[j] = 0), stack.push(j)
  }
  for (let x = 0; x < bw; x++) (open(x, 0), open(x, bh - 1))
  for (let y = 0; y < bh; y++) (open(0, y), open(bw - 1, y))
  while (stack.length) {
    const j = stack.pop()!
    const x = j % bw
    const y = (j - x) / bw
    if (x > 0) open(x - 1, y)
    if (x < bw - 1) open(x + 1, y)
    if (y > 0) open(x, y - 1)
    if (y < bh - 1) open(x, y + 1)
  }
  let holes = 0
  for (let j = 0; j < solid.length; j++) if (solid[j] && !ink[j]) holes++
  return { solid, bw, bh, holes }
}

export const SIL_W = 24
export const SIL_H = 18
/** A head's filled outline at a fixed scale (one staff space = 12 px), centred: size and proportions are kept, as they tell a square from an oval. */
function silhouetteOf(solid: Uint8Array, bw: number, bh: number, sp: number): Uint8Array {
  const k = 12 / sp
  const out = new Uint8Array(SIL_W * SIL_H)
  const ox = (SIL_W - bw * k) / 2
  const oy = (SIL_H - bh * k) / 2
  for (let y = 0; y < SIL_H; y++)
    for (let x = 0; x < SIL_W; x++) {
      const sx = Math.floor((x + 0.5 - ox) / k)
      const sy = Math.floor((y + 0.5 - oy) / k)
      if (sx >= 0 && sy >= 0 && sx < bw && sy < bh && solid[sy * bw + sx]) out[y * SIL_W + x] = 1
    }
  return out
}

/** How alike two outlines are (0..1), whichever way either is flipped: the "fa" triangle turns with its stem. */
export function alike(a: Uint8Array, b: Uint8Array): number {
  let best = 0
  for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    let both = 0
    let any = 0
    for (let y = 0; y < SIL_H; y++)
      for (let x = 0; x < SIL_W; x++) {
        const p = a[y * SIL_W + x]
        const q = b[(fy ? SIL_H - 1 - y : y) * SIL_W + (fx ? SIL_W - 1 - x : x)]
        if (p && q) both++
        if (p || q) any++
      }
    best = Math.max(best, any ? both / any : 0)
  }
  return best
}

/** The usual outline of several heads of one kind: ink where most of them have it (each turned to match the first). */
export function typical(sils: Uint8Array[]): Uint8Array | null {
  if (!sils.length) return null
  let proto = sils[0]
  for (let round = 0; round < 2; round++) {
    const sum = new Float32Array(SIL_W * SIL_H)
    for (const s of sils) {
      let best = s
      let bestScore = -1
      for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const v = new Uint8Array(s.length)
        for (let y = 0; y < SIL_H; y++) for (let x = 0; x < SIL_W; x++) v[y * SIL_W + x] = s[(fy ? SIL_H - 1 - y : y) * SIL_W + (fx ? SIL_W - 1 - x : x)]
        let both = 0
        let any = 0
        for (let i = 0; i < v.length; i++) (v[i] && proto[i] && both++, (v[i] || proto[i]) && any++)
        const score = any ? both / any : 0
        if (score > bestScore) (best = v), (bestScore = score)
      }
      for (let i = 0; i < best.length; i++) sum[i] += best[i]
    }
    proto = Uint8Array.from(sum, (v) => (v > sils.length / 2 ? 1 : 0))
  }
  return proto
}

/**
 * Is this patch an eighth rest (1) or a sixteenth rest (2)? As the converter tells them
 * (`_eighth_rest_shape`, `_sixteenth_rest_shape`): that many dots down the left, about a staff space
 * apart, and under them only one thin stroke that comes down from the top right. 0 when it is neither.
 */
function flaggedRest(b: Blob, w: number, sp: number): 0 | 1 | 2 {
  const bw = b.x1 - b.x0 + 1
  const bh = b.y1 - b.y0 + 1
  const m = new Uint8Array(bw * bh)
  for (const i of b.px) m[(((i - (i % w)) / w) - b.y0) * bw + ((i % w) - b.x0)] = 1
  const rowInk = (y: number, x1 = bw) => {
    let n = 0
    for (let x = 0; x < x1; x++) n += m[y * bw + x]
    return n
  }
  // The dots: bands of rows with thick ink in the left three quarters.
  const bands: [number, number][] = []
  let start = -1
  for (let y = 0; y <= bh; y++) {
    const on = y < bh && rowInk(y, Math.floor(bw * 0.75)) >= sp * 0.3
    if (on && start < 0) start = y
    else if (!on && start >= 0) {
      if (y - start >= sp * 0.25) bands.push([start, y])
      start = -1
    }
  }
  if (bands.length < 1 || bands.length > 2 || bands[0][0] > bh * 0.3) return 0
  if (bands.length === 2 && (bands[1][0] - bands[0][0] < sp * 0.6 || bands[1][0] - bands[0][0] > sp * 1.4)) return 0
  // Under the last dot: one thin stroke in nearly every row.
  const from = Math.max(bands[bands.length - 1][1], Math.floor(bh * (bands.length === 2 ? 0.72 : 0.55)))
  if (from >= bh - 2) return 0
  let empty = 0
  let wide = 0
  for (let y = from; y < bh; y++) {
    const n = rowInk(y)
    if (!n) empty++
    else if (n > sp * 0.3) wide++
  }
  if (empty > (bh - from) * 0.15 || wide > (bh - from) * 0.05) return 0
  // The stroke starts at the top right and ends further left.
  const reach = (y0: number, y1: number) => {
    let lo = bw
    let hi = -1
    for (let y = y0; y < y1; y++) for (let x = 0; x < bw; x++) if (m[y * bw + x]) (x < lo && (lo = x), x > hi && (hi = x))
    return [lo, hi]
  }
  const [, topRight] = reach(0, Math.max(1, Math.floor(bh * 0.2)))
  const [lo, hi] = reach(bh - Math.max(1, Math.floor(bh * 0.15)), bh)
  if (topRight < bw * 0.8 - 1 || hi < 0 || (lo + hi) / 2 > topRight - bw * 0.15) return 0
  return bands.length as 1 | 2
}

/** The window around a square, cleaned: `lined` has the staff lines out, `win` the stems too. */
export function clean(bm: Bitmap, box: Box, sp: number) {
  // The window: room for a stem above or below, a dot and flags to the right, an accidental to the left.
  const win = cut(bm, box[0] - sp * 2.4, box[1] - sp * 6.5, box[2] + sp * 2.6, box[3] + sp * 6.5)
  removeStaffLines(win, sp)
  const lined = win.a.slice() // (stems still in: for stems, flags, dots and accidentals)
  const down = runs(win, true)
  const along = runs(win, false)
  // Stems out too, so a head stands apart from its flags and from the other voice's head on the same stem.
  const thin = Math.max(3, sp * 0.22)
  for (let i = 0; i < win.a.length; i++) if (win.a[i] && down[i] >= sp * 1.8 && along[i] <= thin) win.a[i] = 0
  return { win, lined, thin }
}

/**
 * Read what is printed under `box`. `sp` is the page's staff spacing in pixels (a notehead is about one
 * space tall).
 */
export function readGlyph(bm: Bitmap, box: Box, sp: number): Glyph {
  if (!(sp > 3)) return NOTHING
  const { win, lined, thin } = clean(bm, box, sp)
  const { w, h } = win
  if (w < 4 || h < 4) return NOTHING

  // The square, in window pixels (a little slack, as it is drawn by hand).
  const pad = sp * 0.1
  const bx0 = box[0] - win.x0 - pad
  const by0 = box[1] - win.y0 - pad
  const bx1 = box[2] - win.x0 + pad
  const by1 = box[3] - win.y0 + pad
  const inside = (b: Blob) => b.px.reduce((n, i) => n + ((i % w) >= bx0 && (i % w) <= bx1 && (i - (i % w)) / w >= by0 && (i - (i % w)) / w <= by1 ? 1 : 0), 0)
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!lined[y * w + x]

  // A solid head first: the thick part of the ink (a flag's tip or the next head of a chord may touch
  // it, but only thinly), grown back out to the head's own edge.
  const down = runs(win, true)
  const along = runs(win, false)
  const thick = Math.max(3, sp * 0.3)
  const core: Win = { ...win, a: win.a.map((v, i) => (v && down[i] >= thick && along[i] >= thick ? 1 : 0)) }
  const cores = blobs(core)
    .map((b) => ({ b, in: inside(b) }))
    .filter((c) => c.in >= sp * sp * 0.06 && c.in >= c.b.n * 0.5 && c.b.y1 - c.b.y0 < sp * 1.3 && c.b.x1 - c.b.x0 < sp * 2.1)
    .sort((p, q) => q.in - p.in)
  let b: Blob | null = null
  let rival = false
  if (cores.length) {
    const reach = new Int16Array(w * h).fill(-1)
    let edge = cores[0].b.px.slice()
    for (const i of edge) reach[i] = 0
    const grown: Blob = { x0: w, y0: h, x1: 0, y1: 0, n: 0, px: [] }
    const take = (i: number) => {
      const x = i % w
      const y = (i - x) / w
      grown.px.push(i)
      grown.n++
      if (x < grown.x0) grown.x0 = x
      if (x > grown.x1) grown.x1 = x
      if (y < grown.y0) grown.y0 = y
      if (y > grown.y1) grown.y1 = y
    }
    edge.forEach(take)
    for (let step = 1; step <= Math.ceil(sp * 0.2) && edge.length; step++) {
      const next: number[] = []
      for (const i of edge) {
        const x = i % w
        const y = (i - x) / w
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx
            const ny = y + dy
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
            const j = ny * w + nx
            if (win.a[j] && reach[j] < 0) (reach[j] = step), next.push(j), take(j)
          }
      }
      edge = next
    }
    b = grown
    rival = cores.length > 1 && cores[1].in > cores[0].in * 0.6
  }
  let stem = b ? findStem(b) : null
  // No solid head, or one with no stem that is part of something tall (a rest's thick stroke): the whole
  // patch of ink. A rest is much taller than a click's square, so a patch the size of a rest counts
  // even when most of it lies outside the square.
  const restSized = (c: Blob) => c.y1 - c.y0 <= sp * 4.2 && c.x1 - c.x0 <= sp * 2.2
  const all = blobs(win).map((c) => ({ b: c, in: inside(c) }))
  const whole = all.filter((c) => (c.in >= sp * sp * 0.08 && c.in >= c.b.n * 0.35) || (c.in >= sp * sp * 0.03 && restSized(c.b) && c.b.y1 - c.b.y0 > sp * 1.6)).sort((p, q) => q.in - p.in)
  // Taking the staff lines and thin upright strokes out cuts a quarter rest into pieces where it crosses
  // a line: put the pieces above and below back together, as long as they still make one rest.
  const joined = (c: { b: Blob; in: number }) => {
    const gap = Math.max(4, sp * 0.32)
    const g = { b: { ...c.b, px: c.b.px.slice() }, in: c.in, parts: [c] }
    for (let more = true; more; ) {
      more = false
      for (const o of all) {
        if (g.parts.includes(o) || o.b.n < sp * sp * 0.02) continue
        const apart = Math.max(o.b.y0 - g.b.y1, g.b.y0 - o.b.y1)
        if (apart > gap || apart < -sp * 0.2) continue
        if (o.b.x0 > g.b.x1 + sp * 0.2 || o.b.x1 < g.b.x0 - sp * 0.2) continue
        const m: Blob = { x0: Math.min(g.b.x0, o.b.x0), y0: Math.min(g.b.y0, o.b.y0), x1: Math.max(g.b.x1, o.b.x1), y1: Math.max(g.b.y1, o.b.y1), n: g.b.n + o.b.n, px: g.b.px }
        if (m.y1 - m.y0 > sp * 4.2 || m.x1 - m.x0 > sp * 1.6) continue
        m.px.push(...o.b.px)
        g.b = m
        g.in += o.in
        g.parts.push(o)
        more = true
      }
    }
    return g
  }
  const own = b ? all.find((c) => c.b.px.includes(b!.px[0])) : undefined
  if (!b || !stem) {
    const first = own ?? whole[0]
    if (first) {
      const g = joined(first)
      const tall = g.b.y1 - g.b.y0 > sp * 1.6 && restSized(g.b)
      // (pieces are only put together into something a rest could be, and never onto a note with a stem)
      const pick = g.parts.length > 1 && !(tall && g.b.y1 - g.b.y0 >= sp * 2.3 && !findStem(g.b)) ? { b: first.b, in: first.in, parts: [first] } : g
      if (!b || (pick.b.y1 - pick.b.y0 > sp * 1.6 && restSized(pick.b))) {
        b = pick.b
        rival = whole.some((c) => !pick.parts.includes(c) && c.in > pick.in * 0.6)
        stem = findStem(b)
      }
    } else if (!b) return NOTHING
  }
  if (!b) return NOTHING
  const bw = b.x1 - b.x0 + 1
  const bh = b.y1 - b.y0 + 1
  const head: Box = [win.x0 + b.x0, win.y0 + b.y0, win.x0 + b.x1 + 1, win.y0 + b.y1 + 1]

  // The stem of a head: a long thin upright stroke at one of its sides (it may run on to the other voice's head).
  function findStem(b: Blob): { x0: number; x1: number; y0: number; y1: number } | null {
    let stem: { x0: number; x1: number; y0: number; y1: number } | null = null
    for (let x = Math.max(0, Math.floor(b.x0 - sp * 0.25)); x <= Math.min(w - 1, Math.ceil(b.x1 + sp * 0.25)); x++) {
      // The run of ink down this column that passes the head's rows.
      let y = Math.max(0, Math.floor(b.y0 - sp * 0.3))
      const yEnd = Math.min(h - 1, Math.ceil(b.y1 + sp * 0.3))
      while (y <= yEnd && !at(x, y)) y++
      if (y > yEnd) continue
      let y0 = y
      let y1 = y
      while (at(x, y0 - 1)) y0--
      while (at(x, y1 + 1)) y1++
      const len = y1 - y0 + 1
      if (len < sp * 1.9) continue
      // Thin for a good stretch (heads it touches, flags and beams thicken the rest).
      let slim = 0
      for (let k = y0; k <= y1; k++) {
        let l = x
        let r = x
        while (at(l - 1, k)) l--
        while (at(r + 1, k)) r++
        if (r - l + 1 <= thin) slim++
      }
      if (slim < sp) continue
      if (!stem || len > stem.y1 - stem.y0 + 1 + 2) stem = { x0: x, x1: x, y0, y1 }
      else if (x === stem.x1 + 1) stem.x1 = x
    }
    return stem
  }

  // ---- rests
  if (bh < sp * 0.72 && bw >= sp * 0.85 && b.n >= bw * bh * 0.85) {
    // A block: a whole rest hangs under a line, a half rest sits on one. The line shows beside the block, level with its top or its bottom edge.
    const lineAt = (y: number) => {
      for (const x of [Math.round(head[0] - sp * 0.5), Math.round(head[2] + sp * 0.5)])
        for (let d = -2; d <= 2; d++) if (x >= 0 && x < bm.w && y + d >= 0 && y + d < bm.h && bm.ink[(y + d) * bm.w + x]) return true
      return false
    }
    const lineAbove = lineAt(head[1])
    const lineBelow = lineAt(head[3] - 1)
    const clear = lineAbove !== lineBelow
    return { ...NOTHING, kind: "rest", dur: lineAbove && !lineBelow ? 4 : 2, durSure: clear, head, sure: clear && !rival }
  }
  if (bh > sp * 1.5) {
    const dense = b.n / (bw * bh)
    if (bw > sp * 2.2 || bh > sp * 4.2) return { ...NOTHING, head }
    // An eighth or sixteenth rest has its own plain shape (dots on the left, one thin stroke down from the top right); a quarter rest is a thick squiggle.
    const dots = flaggedRest(b, w, sp)
    const quarter = !dots && bh >= sp * 2.3 && bh <= sp * 3.8 && bw <= sp * 1.5 && dense >= 0.3
    const clear = quarter || !!dots
    return { ...NOTHING, kind: "rest", dur: dots ? 1 / 2 ** dots : quarter ? 1 : bh < sp * 2.3 ? 0.5 : 0.25, durSure: clear, head, sure: clear && !rival }
  }
  if (bw < sp * 0.55 || bw > sp * 2.3 || bh < sp * 0.45) return { ...NOTHING, head }

  // ---- a notehead
  const { solid, holes, bw: sw, bh: sh } = fillHoles(b, w)
  const hollowness = holes / Math.max(1, sw * sh)
  const filled = hollowness < 0.1
  const fillClear = hollowness < 0.04 || hollowness > 0.14

  // Flags or beams: strokes leaving the stem near its far end. Counted a little way out from the stem,
  // on both sides (a beam may come from the left) and at a few distances, taking the usual answer.
  let flags = 0
  if (stem && filled) {
    const counts: number[] = []
    const ends: [from: number, dir: number][] = []
    // An end counts when it is a free tip: in the window, and with no head on it (the other voice's, on a shared stem).
    const headAt = (from: number, dir: number) => {
      for (let k = 0; k <= sp * 0.9; k++) {
        const y = from + dir * k
        let l = stem!.x0
        let r = stem!.x1
        while (at(l - 1, y)) l--
        while (at(r + 1, y)) r++
        if (r - l + 1 >= sp * 1.05 && r - l + 1 <= sp * 1.9) return true
      }
      return false
    }
    if (stem.y0 < b.y0 - sp && stem.y0 > 0 && !headAt(stem.y0, 1)) ends.push([stem.y0, 1])
    if (stem.y1 > b.y1 + sp && stem.y1 < h - 1 && !headAt(stem.y1, -1)) ends.push([stem.y1, -1])
    for (const [from, dir] of ends) {
      for (const side of [1, -1]) {
        const seen: number[] = []
        for (const off of [0.3, 0.42, 0.55]) {
          const x = Math.round(side === 1 ? stem.x1 + sp * off : stem.x0 - sp * off)
          // Strokes met going in from the tip. How far each reaches out from the stem tells what it is:
          // a flag stays close, a head (the other voice's, on a shared stem) is a head's width, a beam goes on.
          let n = 0
          let run = 0
          let reach = 0
          const close = () => {
            const isHead = reach >= sp * 0.95 && reach <= sp * 1.9
            if (!isHead && run >= Math.max(2, sp * 0.1)) n++
            run = 0
            reach = 0
            return isHead
          }
          for (let k = 0; k <= sp * 2.4; k++) {
            const y = from + dir * k
            // (stop at this head)
            if (y >= b.y0 - sp * 0.25 && y <= b.y1 + sp * 0.25) break
            if (at(x, y)) {
              run++
              // (its width here, the stem left out: a head beside the stem need not touch it)
              let l = x
              let r = x
              while (at(l - 1, y) && l - 1 > stem.x1 === (side === 1)) l--
              while (at(r + 1, y) && r + 1 < stem.x0 === (side === -1)) r++
              reach = Math.max(reach, r - l + 1)
            } else if (run && close()) break
          }
          if (run) close()
          seen.push(n)
        }
        seen.sort((p, q) => p - q)
        counts.push(seen[1])
      }
    }
    flags = Math.max(0, ...counts)
  }

  // A dot: a small round patch on its own, to the right of the head and level with it.
  // An accidental: a tall narrow patch on its own, to the left.
  const cy = (b.y0 + b.y1) / 2
  let dotted = false
  let accidental: Glyph["accidental"] = null
  const linedWin: Win = { ...win, a: lined }
  const upL = runs(linedWin, true)
  for (const o of blobs(linedWin)) {
    const ow = o.x1 - o.x0 + 1
    const oh = o.y1 - o.y0 + 1
    const oy = (o.y0 + o.y1) / 2
    if (o.x0 > b.x1 + sp * 0.08 && o.x0 < b.x1 + sp * 2.1 && Math.abs(oy - cy) < sp * 0.8 && ow >= sp * 0.12 && ow <= sp * 0.5 && oh >= sp * 0.12 && oh <= sp * 0.5 && o.n >= ow * oh * 0.6) dotted = true
    if (o.x1 < b.x0 - sp * 0.05 && o.x1 > b.x0 - sp * 1.9 && o.x0 > 0 && Math.abs(oy - cy) < sp * 0.75 && oh >= sp * 1.6 && oh <= sp * 3.6 && ow >= sp * 0.3 && ow <= sp * 1.15) {
      // Its upright strokes: columns of ink running most of its height.
      const strokes: { x: number; y0: number; y1: number }[] = []
      for (let x = o.x0; x <= o.x1; x++) {
        let top = -1
        let bottom = -1
        for (let y = o.y0; y <= o.y1; y++) if (lined[y * w + x] && upL[y * w + x] >= oh * 0.55) (top < 0 && (top = y), (bottom = y))
        if (top < 0) continue
        const last = strokes[strokes.length - 1]
        if (last && x - last.x <= 1) last.x = x
        else strokes.push({ x, y0: top, y1: bottom })
      }
      if (strokes.length >= 2) {
        const [l, r] = [strokes[0], strokes[strokes.length - 1]]
        accidental = l.y0 < r.y0 - sp * 0.3 && l.y1 < r.y1 - sp * 0.3 ? "n" : "#"
      } else if (strokes.length === 1 && strokes[0].x - o.x0 < ow * 0.35) {
        // One upright on the left with its weight low: a flat.
        let low = 0
        for (const i of o.px) if ((i - (i % w)) / w > oy) low++
        if (low > o.n * 0.55) accidental = "b"
      }
    }
  }

  const base = filled ? 1 / 2 ** Math.min(flags, 3) : stem ? 2 : 4
  // Clear when the head's fill is plain and, for a solid head, it has a stem with at most two flags.
  const durSure = fillClear && (filled ? !!stem && flags <= 2 : true)
  return {
    kind: "note",
    dur: base * (dotted ? 1.5 : 1),
    durSure,
    filled,
    stem: !!stem,
    flags,
    dotted,
    accidental,
    head,
    silhouette: silhouetteOf(solid, sw, sh, sp),
    sure: durSure && !rival,
  }
}

/**
 * The usual outline of each step of the scale on this page (do, re, mi… as 0..6), from heads already
 * read: shape notes give every step its own head shape. A step with fewer than two examples has none.
 */
export function shapeProtos(samples: { degree: number; sil: Uint8Array }[]): (Uint8Array | null)[] {
  return Array.from({ length: 7 }, (_, d) => {
    const own = samples.filter((s) => s.degree === d).map((s) => s.sil)
    return own.length >= 2 ? typical(own.slice(0, 16)) : null
  })
}

/** Which steps' shapes an outline looks like, most alike first (0..1). */
export function matchShape(protos: (Uint8Array | null)[], sil: Uint8Array): { degree: number; score: number }[] {
  return protos.flatMap((p, degree) => (p ? [{ degree, score: alike(p, sil) }] : [])).sort((a, b) => b.score - a.score)
}
