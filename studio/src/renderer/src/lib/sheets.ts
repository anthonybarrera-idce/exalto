/**
 * The page images a hymn's notes were read from (the slides of its deck), made small for Exalto.
 *
 * They live in the hymn's folder as `pages/page{n}.png` (the pages the score was read from: verse 1,
 * then the chorus) and `pages/verse{v}-{k}.png` (the same music again under the later verses). The
 * mobile app shows them as the hymn's "Sheet music" view, in the deck's order.
 */
import { asset } from "@/lib/studio"

/** Wide enough to read on a tablet and to zoom on a phone; the slides are 2400 px wide. */
const MAX_WIDTH = 1600
const WEBP_QUALITY = 0.7
const MAX_PAGES = 60

export type SheetImage = { bytes: Uint8Array; contentType: "image/webp" | "image/png"; ext: "webp" | "png"; width: number; height: number }

async function load(slug: string, name: string): Promise<Blob | null> {
  try {
    const res = await fetch(asset(slug, `pages/${name}.png`))
    return res.ok ? await res.blob() : null
  } catch {
    return null // (no such page)
  }
}

export type VerseSlide = { verse: number; k: number; name: string }

/** The later verses' slides kept in the hymn's folder (`verse2-1`, `verse2-2`, `verse3-1`…), with their images. */
export async function verseSlides(slug: string): Promise<(VerseSlide & { blob: Blob })[]> {
  const out: (VerseSlide & { blob: Blob })[] = []
  // Verse numbers can start at 1 or 2 and are not always all there, so try each.
  for (let v = 1; v <= 12 && out.length < MAX_PAGES; v++) {
    for (let k = 1; out.length < MAX_PAGES; k++) {
      const name = `verse${v}-${k}`
      const blob = await load(slug, name)
      if (!blob) break
      out.push({ verse: v, k, name, blob })
    }
  }
  return out
}

/** The hymn's page images: the pages the score was read from, and each later verse's own slides. */
export async function sheetSlides(slug: string, scorePages: number): Promise<{ score: Blob[]; verses: Blob[][] }> {
  const score: Blob[] = []
  for (let n = 1; n <= Math.min(scorePages, MAX_PAGES); n++) {
    const b = await load(slug, `page${n}`)
    if (!b) break
    score.push(b)
  }
  const verses: Blob[][] = []
  if (score.length) {
    let last = -1
    for (const s of await verseSlides(slug)) {
      if (s.verse !== last) verses.push([])
      last = s.verse
      verses[verses.length - 1].push(s.blob)
    }
  }
  return { score, verses }
}

/**
 * Shrink a page to at most MAX_WIDTH and encode it as WebP. A scan that is already a tiny PNG
 * (plain black on white) is kept as it is when the WebP would be bigger.
 */
export async function optimizeSheet(png: Blob): Promise<SheetImage> {
  const bitmap = await createImageBitmap(png)
  const scale = Math.min(1, MAX_WIDTH / bitmap.width)
  const width = Math.round(bitmap.width * scale)
  const height = Math.round(bitmap.height * scale)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "#fff" // (WebP keeps no transparency here: the page is paper)
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(bitmap, 0, 0, width, height)
  const original = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  const webp = await canvas.convertToBlob({ type: "image/webp", quality: WEBP_QUALITY })
  if (webp.type === "image/webp" && webp.size < png.size) return { bytes: new Uint8Array(await webp.arrayBuffer()), contentType: "image/webp", ext: "webp", width, height }
  return { bytes: new Uint8Array(await png.arrayBuffer()), contentType: "image/png", ext: "png", ...original }
}
