import { contextBridge, ipcRenderer, webUtils } from "electron"

const on = (channel: string) => (cb: (v: any) => void) => {
  const fn = (_e: unknown, v: any) => cb(v)
  ipcRenderer.on(channel, fn)
  return () => {
    ipcRenderer.removeListener(channel, fn)
  }
}

const api = {
  env: (): Promise<{ serviceDir: string; outDir: string; pythonReady: boolean; tesseractReady: boolean; version: string }> => ipcRenderer.invoke("env:info"),
  setTheme: (mode: "system" | "light" | "dark") => ipcRenderer.invoke("theme:set", mode),
  isDark: () => ipcRenderer.invoke("theme:isDark"),
  setLanguage: (lang: "es" | "en") => ipcRenderer.invoke("language:set", lang),
  onThemeChanged: on("theme:changed"),
  pickDecks: () => ipcRenderer.invoke("files:pickDecks"),
  pathForFile: (f: File) => webUtils.getPathForFile(f),
  convert: (o: unknown) => ipcRenderer.invoke("convert:start", o),
  cancel: () => ipcRenderer.invoke("convert:cancel"),
  onLog: on("convert:log"),
  onDone: on("convert:done"),
  listHymns: () => ipcRenderer.invoke("hymns:list"),
  getHymn: (slug: string) => ipcRenderer.invoke("hymns:get", slug),
  readText: (slug: string, file: string): Promise<string> => ipcRenderer.invoke("hymns:readText", slug, file),
  readBinary: (slug: string, file: string): Promise<Uint8Array> => ipcRenderer.invoke("hymns:readBinary", slug, file),
  googleSignIn: (): Promise<string> => ipcRenderer.invoke("auth:google"),
  saveLyrics: (slug: string, text: string, sections: unknown) => ipcRenderer.invoke("hymns:saveLyrics", slug, text, sections),
  markLyricsReviewed: (slug: string) => ipcRenderer.invoke("hymns:lyricsReviewed", slug),
  markNotesReviewed: (slug: string) => ipcRenderer.invoke("hymns:notesReviewed", slug),
  saveTo: (slug: string, names: string[]) => ipcRenderer.invoke("hymns:saveTo", slug, names),
  ensureTones: (slug: string, held = false): Promise<boolean> => ipcRenderer.invoke("hymns:ensureTones", slug, held),
  saveDetails: (slug: string, patch: Record<string, unknown>) => ipcRenderer.invoke("hymns:saveDetails", slug, patch),
  saveSyllables: (slug: string, pages: unknown[], extraVerses?: unknown[][]) => ipcRenderer.invoke("hymns:saveSyllables", slug, pages, extraVerses),
  /** Read the words under the notes again from the saved slides; the notes stay as they are. */
  rereadWords: (slug: string): Promise<boolean> => ipcRenderer.invoke("hymns:rereadWords", slug),
  saveEdits: (slug: string, pages: unknown[], respellFrom: number | null, extraVerses?: unknown[][]) =>
    ipcRenderer.invoke("hymns:saveEdits", slug, pages, respellFrom, extraVerses),
  /** Ask the system for the microphone ("Sing the words"); "denied" means only System Settings can turn it on. */
  micAccess: (): Promise<"granted" | "denied"> => ipcRenderer.invoke("mic:access"),
  micOpenSettings: (): Promise<void> => ipcRenderer.invoke("mic:openSettings"),
  /** Whisper on this computer (writes down a sung take's words when a hymn has no lyrics): is its model downloaded? */
  whisperStatus: (): Promise<{ ready: boolean; bytes: number; converter: boolean; downloading: boolean }> => ipcRenderer.invoke("whisper:status"),
  /** Download the model once (the only step that uses the network). Progress 0..1 comes on onWhisperProgress. */
  whisperDownload: (): Promise<boolean> => ipcRenderer.invoke("whisper:download"),
  onWhisperProgress: on("whisper:progress"),
  /** The words of a take (mono samples). Runs in the converter on this computer; the take is not saved or sent. */
  whisperTranscribe: (pcm: Float32Array, rate: number, language: "es" | "en", prompt?: string): Promise<{ text: string; lines: string[]; words: { text: string; start: number; end: number }[] }> =>
    ipcRenderer.invoke("whisper:transcribe", pcm, rate, language, prompt),
  /** Asks to confirm, then moves the import to the Trash; false if the user cancelled. */
  deleteHymn: (slug: string): Promise<boolean> => ipcRenderer.invoke("hymns:delete", slug),
  /** Asks to confirm, then reads the hymn again from its saved slides with Claude or Gemini (a background job like a conversion); false if cancelled. */
  reprocessHymn: (slug: string, engine: "claude" | "gemini", correct: boolean): Promise<boolean> =>
    ipcRenderer.invoke("hymns:reprocess", slug, engine, correct),
  /** Whether a Claude / Gemini key is saved (last 4 characters only; the key never comes back). */
  keyStatus: (): Promise<{ secure: boolean; anthropic: { last4: string } | null; gemini: { last4: string } | null }> =>
    ipcRenderer.invoke("keys:status"),
  setKey: (provider: "anthropic" | "gemini", value: string): Promise<boolean> => ipcRenderer.invoke("keys:set", provider, value),
  clearKey: (provider: "anthropic" | "gemini"): Promise<boolean> => ipcRenderer.invoke("keys:clear", provider),
  /** Ask the saved AI key's provider for spelling fixes to these lyric lines (main process makes the call). */
  aiSpellcheck: (lines: string[], lyricsLang: "es" | "en"): Promise<import("../main/spellcheck").SpellResult> =>
    ipcRenderer.invoke("lyrics:aiSpellcheck", lines, lyricsLang),
  /** Ask the hymn assistant (Gemini, else Claude; main process makes the call). Edits come back as proposals only. */
  aiChat: (turns: { role: "user" | "assistant"; text: string }[], context: string): Promise<import("../main/ai-chat").ChatResult> =>
    ipcRenderer.invoke("ai:chat", turns, context),
  /** Workflows: named groups of imports, local to this computer (workflows.json in the imports folder). */
  listWorkflows: (): Promise<{ id: string; name: string }[]> => ipcRenderer.invoke("workflows:list"),
  createWorkflow: (name: string): Promise<string> => ipcRenderer.invoke("workflows:create", name),
  renameWorkflow: (id: string, name: string): Promise<boolean> => ipcRenderer.invoke("workflows:rename", id, name),
  /** Asks to confirm; its hymns become unsorted. False if cancelled. */
  deleteWorkflow: (id: string): Promise<boolean> => ipcRenderer.invoke("workflows:delete", id),
  /** Move imports into a workflow, or null for unsorted. */
  moveToWorkflow: (slugs: string[], id: string | null): Promise<boolean> => ipcRenderer.invoke("workflows:move", slugs, id),
  /** Shared projects (main/share.ts): what this computer last had in sync, and the files that sync. */
  shareState: (): Promise<import("../main/share").ShareState> => ipcRenderer.invoke("share:state"),
  shareLink: (workflowId: string, link: { projectId: string; name: string } | null): Promise<boolean> => ipcRenderer.invoke("share:link", workflowId, link),
  shareTrack: (slug: string, entry: { projectId: string; rev: number; files: Record<string, string> } | null): Promise<boolean> =>
    ipcRenderer.invoke("share:track", slug, entry),
  shareManifest: (slug: string): Promise<import("../main/share").SharedFile[] | null> => ipcRenderer.invoke("share:manifest", slug),
  shareRead: (slug: string, file: string): Promise<Uint8Array> => ipcRenderer.invoke("share:read", slug, file),
  /** Download a version of a shared hymn into its folder (replace: this computer's own copy goes to the Trash first). */
  sharePull: (o: { slug: string; projectId: string; rev: number; files: import("../main/share").SharedFile[]; workflowId: string; replace: boolean; base: string; idToken: string }): Promise<boolean> =>
    ipcRenderer.invoke("share:pull", o),
  /** A downloaded hymn's audio tracks finished rendering. */
  onShareAudio: on("share:audio"),
  /** Updates (main/updater.ts): the current state, a check, the download (Mac tester builds) and the install. */
  updateState: (): Promise<import("../main/updater").UpdateState> => ipcRenderer.invoke("update:state"),
  checkForUpdates: (): Promise<import("../main/updater").UpdateState> => ipcRenderer.invoke("update:check"),
  downloadUpdate: (): Promise<import("../main/updater").UpdateState> => ipcRenderer.invoke("update:download"),
  installUpdate: (): Promise<void> => ipcRenderer.invoke("update:install"),
  onUpdateState: on("update:state") as (cb: (s: import("../main/updater").UpdateState) => void) => () => void,
  reveal: (slug: string) => ipcRenderer.invoke("hymns:reveal", slug),
  revealFolder: (): Promise<string> => ipcRenderer.invoke("hymns:revealFolder"),
}

contextBridge.exposeInMainWorld("studio", api)
export type StudioApi = typeof api
