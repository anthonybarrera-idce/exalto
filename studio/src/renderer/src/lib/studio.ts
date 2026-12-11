import type { StudioApi } from "../../../preload"

declare global {
  interface Window {
    studio: StudioApi
  }
}
/** The bridge as it is, for code that must not be stopped by the guard below (the sync itself). */
export const rawStudio = window.studio

/**
 * Shared projects (hooks/use-shared.tsx) check these calls first: a hymn someone else has open can't be saved over,
 * and only a shared project's owner removes hymns from it. The guard throws the message to show; the call then fails
 * like any other failed save, so no page needs to know about sharing.
 */
const GUARDED = [
  "saveLyrics", "markLyricsReviewed", "markNotesReviewed", "saveDetails", "saveSyllables", "saveEdits", "reprocessHymn",
  "deleteHymn", "moveToWorkflow", "renameWorkflow", "deleteWorkflow",
] as const
export type GuardedCall = (typeof GUARDED)[number]
let guard: ((call: GuardedCall, args: unknown[]) => void) | null = null
export const setStudioGuard = (g: typeof guard) => void (guard = g)
export const studio: StudioApi = {
  ...rawStudio,
  ...Object.fromEntries(
    GUARDED.map((name) => [
      name,
      (...args: unknown[]) => {
        try {
          guard?.(name, args)
        } catch (e) {
          return Promise.reject(e)
        }
        return (rawStudio[name] as (...a: unknown[]) => unknown)(...args)
      },
    ]),
  ),
}

export type Box = [number, number, number, number]
/** box: the notehead's square on the page image. added: placed by hand on the page (the converter missed it). */
export type Note = { pitch: string; dur: number; box?: Box; added?: boolean; tie?: "start" | "stop" | "continue" | null; syllable?: string | null; syllabic?: "single" | "begin" | "middle" | "end" | null }
/** time_signature: the meter changes at this measure ("2/4") until the next change; before any, the hymn's (first page's) meter holds. */
export type Measure = { soprano: Note[]; alto: Note[]; tenor: Note[]; bass: Note[]; pickup?: boolean; box?: Box; time_signature?: string }
export type Head = { x0: number; y0: number; x1: number; y1: number; pitch: string; ok: boolean; staff: number }
/** A notehead whose shape didn't match its pitch (centre point on the page image). */
export type Flag = { x: number; y: number; pitch: string }
export type Page = { measures: Measure[]; heads?: Head[]; review?: Flag[]; size?: [number, number]; key_fifths?: number; time_signature?: string; tempo_bpm?: number; lyric_lines?: string[] }
export type Review = {
  /** "lyrics" for typed-lyrics decks (no score or audio) */
  kind?: "lyrics"
  title: string
  bpm: number
  measures: number
  key_fifths: number
  time_signature: string
  corrections: { from: string; to: string }[]
  /** the reviewer saved the lyrics or marked the corrections as right: they no longer count as "to review" */
  lyricsReviewed?: boolean
  /** the reviewer pressed "Notes look right" on the score */
  notesReviewed?: boolean
  flagged: { page: number; x: number; y: number; pitch: string }[]
  warnings: string[]
  files: Record<string, string>
}
/** What is still waiting for a look: open note flags, and lyric corrections nobody has checked yet. */
export const toReview = (r: Pick<Review, "flagged" | "corrections" | "lyricsReviewed">) =>
  r.flagged.length + (r.lyricsReviewed ? 0 : r.corrections.length)
/** workflow: id of the workflow it was sorted into (workflows.json), null when unsorted. */
export type HymnSummary = Review & { slug: string; updatedAt: number; workflow: string | null }
export type Workflow = { id: string; name: string }
/** What the sidebar, Import and Add notes show: every import, one workflow (its id), or the unsorted ones. */
export type WorkflowView = "all" | "none" | string
/** `marks`: bold / italic / underline ranges over the plain `lines`; `columns`: the lines split into side-by-side columns; `rows`: columns for part of the block (lib/lyric-format.ts). */
export type LyricSection = { type: "verse" | "chorus" | "bridge"; number?: number; lines: string[]; marks?: import("@/lib/lyric-format").LyricMark[]; columns?: import("@/lib/lyric-format").LyricColumn[]; rows?: import("@/lib/lyric-format").LyricRow[] }
export type HymnDetail = {
  slug: string
  review: Review
  hymn: HymnDoc
  /** extra_verses: the pages of verses 2+ (from their own slides); their soprano syllables are the score's lyric lines 2, 3, … */
  transcription: { pages: Page[]; extra_verses?: Page[][] }
  lyricsText: string
  files: { name: string; size: number }[]
}

export const asset = (slug: string, file: string) => `studio://files/${encodeURIComponent(slug)}/${file}`

export const KEY_NAMES: Record<number, string> = {
  0: "C major", 1: "G major", 2: "D major", 3: "A major", 4: "E major", 5: "B major", 6: "F♯ major",
  "-1": "F major", "-2": "B♭ major", "-3": "E♭ major", "-4": "A♭ major", "-5": "D♭ major", "-6": "G♭ major",
}

export type HymnDoc = {
  title: string
  hymnalId: string
  number: number | null
  label?: string | null
  author: string
  language: "es" | "en"
  tags: string[]
  repeatChorus: boolean
  lyrics: LyricSection[]
  source?: { hymnalCode?: string | null; /** how many of the score's last pages are the chorus */ chorusPages?: number }
}

/** Hymnals now live in Firestore, shared with the admin and the app (lib/hymnals.ts). */
export { hymnalName } from "@/lib/hymnals"
