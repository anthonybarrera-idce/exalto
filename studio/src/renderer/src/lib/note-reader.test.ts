/** Tests for the reader behind the add-note square's live guess (lib/note-reader.ts), on drawn pages. */
import assert from "node:assert/strict"
import { test } from "node:test"
import { matchShape, readGlyph, shapeProtos, toBitmap, type Bitmap, type Box } from "./note-reader.ts"

const SP = 20
const W = 400
const H = 300
const LINES = [100, 120, 140, 160, 180]

/** A blank page with one staff, and a pen to draw on it. */
function sheet() {
  const bm: Bitmap = { w: W, h: H, ink: new Uint8Array(W * H) }
  const dot = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && (bm.ink[Math.round(y) * W + Math.round(x)] = 1)
  const rect = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) dot(x, y)
  }
  for (const y of LINES) rect(0, y, W, y + 2)
  const pen = {
    bm,
    rect,
    /** An oval head centred at (cx, cy); hollow leaves the middle white. Returns its square. */
    oval(cx: number, cy: number, hollow = false): Box {
      const [rx, ry] = [12, 9]
      for (let y = -ry; y <= ry; y++)
        for (let x = -rx; x <= rx; x++) {
          const d = (x / rx) ** 2 + (y / ry) ** 2
          if (d <= 1 && (!hollow || d >= 0.45)) dot(cx + x, cy + y)
        }
      return [cx - rx, cy - ry, cx + rx + 1, cy + ry + 1]
    },
    /** A triangle head (the "do" shape). */
    triangle(cx: number, cy: number): Box {
      for (let y = -9; y <= 9; y++) for (let x = -Math.round(((y + 9) / 18) * 12); x <= Math.round(((y + 9) / 18) * 12); x++) dot(cx + x, cy + y)
      return [cx - 12, cy - 9, cx + 13, cy + 10]
    },
    /** A stem up from the right side of a head at (cx, cy); returns its tip. */
    stemUp(cx: number, cy: number): [number, number] {
      rect(cx + 11, cy - 66, cx + 13, cy)
      return [cx + 13, cy - 66]
    },
    /** A flag hanging from a stem's tip, `n` down the stem. */
    flag([x, y]: [number, number], n = 0) {
      for (let r = 0; r < 18; r++) rect(x + Math.round(r * 0.45), y + n * 26 + r, x + Math.round(r * 0.45) + 6, y + n * 26 + r + 1)
    },
  }
  return pen
}

test("a solid head with a stem is a quarter; each flag halves it", () => {
  const s = sheet()
  const quarter = s.oval(60, 170)
  s.stemUp(60, 170)
  const eighth = s.oval(160, 170)
  s.flag(s.stemUp(160, 170))
  const sixteenth = s.oval(260, 170)
  const tip = s.stemUp(260, 170)
  s.flag(tip)
  s.flag(tip, 1)
  for (const [box, dur, flags] of [[quarter, 1, 0], [eighth, 0.5, 1], [sixteenth, 0.25, 2]] as const) {
    const g = readGlyph(s.bm, box, SP)
    assert.deepEqual([g.kind, g.filled, g.stem, g.flags, g.dur, g.sure], ["note", true, true, flags, dur, true])
  }
})

test("a hollow head is a half with a stem and a whole without", () => {
  const s = sheet()
  const half = s.oval(60, 150, true)
  s.stemUp(60, 150)
  const whole = s.oval(160, 150, true)
  assert.deepEqual([readGlyph(s.bm, half, SP).dur, readGlyph(s.bm, half, SP).filled], [2, false])
  assert.deepEqual([readGlyph(s.bm, whole, SP).dur, readGlyph(s.bm, whole, SP).stem], [4, false])
})

test("a dot to the right makes it dotted; the head found is the head, on or between the lines", () => {
  const s = sheet()
  const box = s.oval(60, 160) // on a line
  s.stemUp(60, 160)
  s.rect(84, 147, 89, 152)
  const g = readGlyph(s.bm, box, SP)
  assert.deepEqual([g.dotted, g.dur], [true, 1.5])
  assert.ok(g.head && Math.abs((g.head[1] + g.head[3]) / 2 - 160) <= 2, "the head's centre is on its line")
})

test("a square drawn loosely around a head still finds that head", () => {
  const s = sheet()
  s.oval(100, 170)
  s.stemUp(100, 170)
  const g = readGlyph(s.bm, [80, 150, 125, 195], SP)
  assert.equal(g.dur, 1)
  assert.ok(g.head && Math.abs((g.head[0] + g.head[2]) / 2 - 100.5) <= 1 && Math.abs((g.head[1] + g.head[3]) / 2 - 170.5) <= 1.5, "the head, not the square, is what is read")
})

test("a solid head with no stem is a guess, and empty paper is nothing: neither is called sure", () => {
  const s = sheet()
  const lone = s.oval(60, 170)
  const g = readGlyph(s.bm, lone, SP)
  assert.deepEqual([g.kind, g.dur, g.sure], ["note", 1, false])
  const blank = readGlyph(s.bm, [200, 200, 225, 220], SP)
  assert.deepEqual([blank.kind, blank.dur, blank.sure], ["none", null, false])
  // (staff lines alone are not a note)
  assert.equal(readGlyph(s.bm, [300, 125, 325, 145], SP).kind, "none")
})

test("a block rest: hanging under a line is a whole rest, sitting on one a half rest", () => {
  const s = sheet()
  s.rect(50, 122, 74, 132) // hangs under the line at 120
  s.rect(150, 130, 174, 140) // sits on the line at 140
  assert.deepEqual([readGlyph(s.bm, [50, 122, 74, 132], SP).kind, readGlyph(s.bm, [50, 122, 74, 132], SP).dur], ["rest", 4])
  assert.deepEqual([readGlyph(s.bm, [150, 130, 174, 140], SP).kind, readGlyph(s.bm, [150, 130, 174, 140], SP).dur], ["rest", 2])
})

test("a head's shape is matched to the shapes of the page's other heads", () => {
  const s = sheet()
  const ovals = [40, 90, 140].map((x) => s.oval(x, 170))
  const triangles = [200, 250, 300].map((x) => s.triangle(x, 170))
  const sil = (b: Box) => readGlyph(s.bm, b, SP).silhouette!
  const protos = shapeProtos([...ovals.slice(0, 2).map((b) => ({ degree: 4, sil: sil(b) })), ...triangles.slice(0, 2).map((b) => ({ degree: 0, sil: sil(b) }))])
  assert.equal(matchShape(protos, sil(ovals[2]))[0].degree, 4)
  const m = matchShape(protos, sil(triangles[2]))
  assert.equal(m[0].degree, 0)
  assert.ok(m[0].score - m[1].score > 0.08)
})

test("pixels become ink when dark and opaque", () => {
  const bm = toBitmap(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 0, 90, 90, 90, 255]), 4, 1)
  assert.deepEqual([...bm.ink], [1, 0, 0, 1])
})

test("a quarter rest is read from a click-sized square anywhere on it, though the staff lines cut it into pieces", () => {
  const s = sheet()
  const x = 200
  // A thin slanted stroke, a thick middle, a thin stroke across the next line, a thick hook: 112 to 178, across three lines.
  for (let y = 112; y < 128; y++) s.rect(x + Math.round((y - 112) * 0.5), y, x + Math.round((y - 112) * 0.5) + 5, y + 1)
  for (let y = 128; y < 152; y++) s.rect(x + 12 - Math.round((y - 128) * 0.5), y, x + 22 - Math.round((y - 128) * 0.3), y + 1)
  s.rect(x + 6, 152, x + 9, 164)
  for (let y = 164; y < 178; y++) s.rect(x, y, x + 8 + Math.round((y - 164) * 0.8), y + 1)
  for (const cy of [120, 140, 170]) {
    const g = readGlyph(s.bm, [x - 2, cy - 10, x + 22, cy + 10], SP)
    assert.deepEqual([g.kind, g.dur, g.durSure], ["rest", 1, true], `clicked at ${cy}`)
    assert.ok(g.head && g.head[3] - g.head[1] > SP * 2.3, "the square found is the whole rest")
  }
})
