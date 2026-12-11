/**
 * The live guess shown beside the add-note square on Review score: what kind of note is printed under
 * it, read from the page image as the square moves (lib/note-reader.ts does the looking).
 *
 * Read here, in the app, and not by the converter: the converter reads a whole page at a time (staves,
 * every stem and head together), which takes seconds and a new process per call, far too slow to follow
 * the pointer. This looks at a small window around the square and answers in a millisecond or two, so
 * it runs on every pointer move without a worker. It leans on what the converter already found on the
 * page: the staves (for the pitch) and the shapes of the heads it read (for the shape).
 */
import { readSquare } from "@/lib/add-note"
import { matchShape, readGlyph, shapeProtos, toBitmap, type Bitmap } from "@/lib/note-reader"
import { setAccidental } from "@/lib/notes"
import type { Box, Page } from "@/lib/studio"

/** The step of the scale a seven-shape notehead shows. */
export type ShapeName = "do" | "re" | "mi" | "fa" | "sol" | "la" | "ti"
const SHAPES: ShapeName[] = ["do", "re", "mi", "fa", "sol", "la", "ti"]
const LETTERS = "CDEFGAB"

export type Guess = {
  kind: "note" | "rest" | "none"
  /** "REST" for a rest; null when the square isn't on a staff */
  pitch: string | null
  /** Length in quarter notes */
  dur: number | null
  /** The length is read clearly enough to fill it in */
  durSure: boolean
  /** The head's shape, when it clearly looks like one of the page's */
  shape: ShapeName | null
  accidental: "#" | "b" | "n" | null
  /** The notehead found under the square, in page pixels */
  head: Box | null
  /** False: shown as "not sure" */
  sure: boolean
}
export type PageReader = (box: Box, page: Page, fifths: number) => Guess

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const tonicOf = (fifths: number) => (((fifths * 4) % 7) + 7) % 7

/** A reader for one page image. `page` gives the staves' spacing and the heads to learn the shapes from. */
export function pageReader(bm: Bitmap, page: Page, fifths: number): PageReader {
  // (the image may be stored at another size than the page's coordinates)
  const k = page.size ? bm.w / page.size[0] : 1
  const heads = page.heads ?? []
  const sp = (heads.length ? median(heads.map((h) => h.y1 - h.y0)) : (page.size?.[0] ?? bm.w) / 80) * k
  const toImage = (b: Box): Box => [b[0] * k, b[1] * k, b[2] * k, b[3] * k]
  const toPage = (b: Box): Box => [Math.round(b[0] / k), Math.round(b[1] / k), Math.round(b[2] / k), Math.round(b[3] / k)]
  // Each step's usual shape on this page, learnt on first use from the heads the converter was sure of.
  let protos: ReturnType<typeof shapeProtos> | null = null
  const learn = () => {
    const tonic = tonicOf(fifths)
    return shapeProtos(
      heads.flatMap((h) => {
        const letter = LETTERS.indexOf(h.pitch.charAt(0))
        const sil = h.ok && letter >= 0 ? readGlyph(bm, toImage([h.x0, h.y0, h.x1, h.y1]), sp).silhouette : null
        return sil ? [{ degree: (letter - tonic + 7) % 7, sil }] : []
      }),
    )
  }

  return (box, now, key) => {
    const g = readGlyph(bm, toImage(box), sp)
    const head = g.head ? toPage(g.head) : null
    const base = { kind: g.kind, dur: g.dur, durSure: g.durSure, accidental: g.accidental, head, shape: null as ShapeName | null }
    if (g.kind === "none") return { ...base, pitch: null, sure: false }
    if (g.kind === "rest") return { ...base, pitch: "REST", sure: g.sure }
    // The pitch: the line or space the head sits on (the head found, not the square's own centre).
    const spot = readSquare(now, head ?? box)
    if (!spot) return { ...base, pitch: null, sure: false }
    let shift = 0
    let clash = false
    if (g.silhouette) {
      const m = matchShape((protos ??= learn()), g.silhouette)
      // A shape counts when it is clearly one of the page's and clearly not another.
      if (m.length && m[0].score >= 0.75 && m[0].score - (m[1]?.score ?? 0) >= 0.08) {
        base.shape = SHAPES[m[0].degree]
        const degreeAt = (s: number) => (((spot.step + s) % 7) - tonicOf(key) + 14) % 7
        if (degreeAt(0) !== m[0].degree) {
          // The shape says another step: the square is a line or space off when a neighbour fits, else the two disagree.
          const near = [1, -1].find((s) => degreeAt(s) === m[0].degree)
          if (near) shift = near
          else clash = true
        }
      }
    }
    let pitch = spot.at(shift, key)
    if (g.accidental) pitch = setAccidental(pitch, g.accidental === "n" ? "" : g.accidental)
    // (an accidental changes the pitch on the strength of a small mark: offered, but not called sure)
    return { ...base, pitch, sure: g.sure && !clash && !g.accidental }
  }
}

/** Load a page image and make its reader. */
export async function loadPageReader(src: string, page: Page, fifths: number): Promise<PageReader> {
  const blob = await (await fetch(src)).blob()
  const img = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(img.width, img.height)
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!
  // (on white: a transparent page would read as all ink or none)
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, img.width, img.height)
  ctx.drawImage(img, 0, 0)
  const data = ctx.getImageData(0, 0, img.width, img.height)
  img.close()
  return pageReader(toBitmap(data.data, img.width, img.height), page, fifths)
}
