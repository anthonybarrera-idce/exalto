/**
 * Updates: Studio checks the release feed (Firebase Hosting, see studio/RELEASING.md) on launch and every
 * few hours. A newer version downloads at once. Found when Studio opens, it's required: the renderer blocks
 * the app with an update screen (components/update-banner.tsx) until it's installed. Found while Studio is
 * running, it only shows a banner (no unsaved work is lost), and the next launch requires it.
 *
 * Two ways to install, picked at run time:
 * - "auto" (Windows, and a Mac build signed with an Apple Developer ID): electron-updater downloads the
 *   update in the background and installs it on restart.
 * - "manual" (a Mac build without a Developer ID, i.e. the ad-hoc signed tester builds): macOS only lets
 *   Squirrel.Mac replace an app whose new version is signed by the same developer, so here Studio downloads
 *   the new .dmg itself (checked against the feed's SHA-512) and opens it; the tester drags the app to
 *   Applications. Signing the build later switches it to "auto" with no code change.
 */
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream, createWriteStream, existsSync, readFileSync } from "node:fs"
import { rename, rm } from "node:fs/promises"
import { join, resolve } from "node:path"
import { app, BrowserWindow, dialog, ipcMain, net, shell } from "electron"
import { autoUpdater, type UpdateInfo } from "electron-updater"

/**
 * Where releases are served from: `publish` under `build.mac` / `build.win` in studio/package.json, which
 * electron-builder writes into the app as resources/app-update.yml. STUDIO_UPDATE_FEED overrides it, to test
 * against a local folder served over http.
 */
const OVERRIDE_FEED = process.env.STUDIO_UPDATE_FEED || ""
function feedUrl(): string {
  if (OVERRIDE_FEED) return OVERRIDE_FEED
  try {
    const yml = readFileSync(join(process.resourcesPath, "app-update.yml"), "utf8")
    const url = /^url:\s*['"]?([^'"\s]+)/m.exec(yml)?.[1]
    if (url) return url.endsWith("/") ? url : `${url}/`
  } catch {
    /* not packaged with a feed */
  }
  return ""
}
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000
const FIRST_CHECK_MS = 8_000

export type UpdateState = (
  | { status: "unsupported" }
  | { status: "idle" }
  | { status: "checking" }
  | { status: "current"; checkedAt: number }
  | { status: "available"; version: string; notes: string | null }
  | { status: "downloading"; version: string; percent: number }
  | { status: "ready"; version: string; mode: "restart" | "open"; file?: string }
  | { status: "error"; message: string; version?: string }
) & {
  /**
   * Found by the check when Studio opened: the renderer blocks the app until it's installed. Found later
   * (the 4-hourly check or Check for Updates), it only shows a banner, so no one loses unsaved work; the
   * next launch then blocks.
   */
  blocking?: boolean
}

type Lang = "es" | "en"
const TEXT = {
  en: {
    check: "Check for Updates…",
    currentTitle: "You’re up to date",
    currentDetail: "Exalto Hymn Studio {version} is the newest version.",
    errorTitle: "Couldn’t check for updates",
    ok: "OK",
  },
  es: {
    check: "Buscar actualizaciones…",
    currentTitle: "Tienes la versión más reciente",
    currentDetail: "Exalto Hymn Studio {version} es la versión más nueva.",
    errorTitle: "No se pudo buscar actualizaciones",
    ok: "Aceptar",
  },
} satisfies Record<Lang, Record<string, string>>

let state: UpdateState = { status: "idle" }
let mode: "auto" | "manual" = "auto"
let info: UpdateInfo | null = null
let getLang: () => Lang = () => "es"
let started = false

let atLaunch = false
let blocking = false
const send = (s: UpdateState) => {
  state = "version" in s ? { ...s, blocking } : s
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send("update:state", state)
}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0].slice(0, 300)
/** Builds made with `npm run dev` don't update, unless pointed at a test feed. */
const enabled = () => (app.isPackaged || !!OVERRIDE_FEED) && !!feedUrl()

/** True when this Mac app is signed with an Apple Developer ID (Squirrel.Mac can then install updates itself). */
function hasDeveloperId(): Promise<boolean> {
  const bundle = resolve(app.getPath("exe"), "..", "..", "..")
  return new Promise((done) =>
    execFile("/usr/bin/codesign", ["-dv", "--verbose=2", bundle], (_err, stdout, stderr) =>
      done(/Authority=Developer ID Application/.test(`${stdout}${stderr}`)),
    ),
  )
}

/** The installer the tester opens: the .dmg for this Mac's chip, else the .zip. */
function pickMacFile(u: UpdateInfo) {
  const arch = process.arch === "arm64" ? "arm64" : "x64"
  const fits = (url: string) => (arch === "arm64" ? /arm64/.test(url) : !/arm64/.test(url))
  return (
    u.files.find((f) => f.url.endsWith(".dmg") && fits(f.url)) ??
    u.files.find((f) => f.url.endsWith(".zip") && fits(f.url)) ??
    null
  )
}

async function check(userAsked: boolean): Promise<UpdateState> {
  if (!enabled()) return state
  if (state.status === "checking" || state.status === "downloading") return state
  // A finished download stays ready; asking again just shows it.
  if (state.status === "ready") return state
  send({ status: "checking" })
  try {
    const r = await autoUpdater.checkForUpdates()
    // update-available / update-not-available have set the state by now
    if (!r) send({ status: "current", checkedAt: Date.now() })
  } catch (e) {
    send({ status: "error", message: errText(e) })
  }
  if (userAsked && BrowserWindow.getFocusedWindow() && (state.status === "current" || state.status === "error")) {
    const t = TEXT[getLang()]
    const s = state
    await dialog.showMessageBox(BrowserWindow.getFocusedWindow()!, {
      type: s.status === "error" ? "warning" : "info",
      message: s.status === "error" ? t.errorTitle : t.currentTitle,
      detail: s.status === "error" ? s.message : t.currentDetail.replace("{version}", app.getVersion()),
      buttons: [t.ok],
    })
  }
  return state
}

function sha512Of(file: string): Promise<string> {
  return new Promise((done, fail) => {
    const h = createHash("sha512")
    createReadStream(file).on("data", (d) => h.update(d)).on("end", () => done(h.digest("base64"))).on("error", fail)
  })
}

/** Manual mode: download the new installer to Downloads, check its SHA-512 against the feed, then it's ready to open. */
async function downloadManual(): Promise<UpdateState> {
  if (!info) return state
  const file = pickMacFile(info)
  const version = info.version
  if (!file) {
    send({ status: "error", message: "The update has no installer for this Mac.", version })
    return state
  }
  const name = file.url.split("/").pop()!
  const dest = join(app.getPath("downloads"), decodeURIComponent(name))
  const part = `${dest}.download`
  if (state.status === "downloading") return state
  // Already downloaded on an earlier run (e.g. the tester reopened the old app without replacing it)
  if (file.sha512 && existsSync(dest) && (await sha512Of(dest)) === file.sha512) {
    send({ status: "ready", version, mode: "open", file: dest })
    return state
  }
  send({ status: "downloading", version, percent: 0 })
  try {
    const res = await net.fetch(new URL(file.url, feedUrl()).toString(), { cache: "no-store" })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const total = Number(res.headers.get("content-length")) || file.size || 0
    const hash = createHash("sha512")
    const out = createWriteStream(part)
    let got = 0
    let shown = 0
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      hash.update(value)
      if (!out.write(value)) await new Promise((r) => out.once("drain", r))
      got += value.length
      const percent = total ? Math.min(99, Math.floor((got / total) * 100)) : 0
      if (percent !== shown) send({ status: "downloading", version, percent: (shown = percent) })
    }
    await new Promise<void>((ok, fail) => out.end((e?: Error | null) => (e ? fail(e) : ok())))
    if (file.sha512 && hash.digest("base64") !== file.sha512) throw new Error("The download was damaged (checksum mismatch). Try again.")
    if (existsSync(dest)) await rm(dest, { force: true })
    await rename(part, dest)
    send({ status: "ready", version, mode: "open", file: dest })
  } catch (e) {
    await rm(part, { force: true }).catch(() => {})
    send({ status: "error", message: errText(e), version })
  }
  return state
}

/** Auto mode restarts into the update; manual mode opens the downloaded .dmg (or shows the .zip) and quits so the app can be replaced. */
async function install() {
  if (state.status !== "ready") return
  if (state.mode === "restart") {
    setImmediate(() => autoUpdater.quitAndInstall())
    return
  }
  const file = state.file!
  if (file.endsWith(".dmg")) {
    const err = await shell.openPath(file)
    if (err) throw new Error(err)
    setTimeout(() => app.quit(), 1500)
  } else {
    shell.showItemInFolder(file)
  }
}

export function menuLabel() {
  return TEXT[getLang()].check
}

/** Menu → Check for Updates… */
export const checkFromMenu = () => void check(true)

/** Wire up the updater: call once, before the window opens. `lang` gives the UI language for native dialogs. */
export function registerUpdater(lang: () => Lang) {
  getLang = lang
  ipcMain.handle("update:state", () => state)
  ipcMain.handle("update:check", () => check(false))
  ipcMain.handle("update:download", () => (mode === "manual" ? downloadManual() : autoUpdater.downloadUpdate().then(() => state)))
  ipcMain.handle("update:install", () => install())
  if (!enabled() || (process.platform !== "darwin" && process.platform !== "win32")) {
    state = { status: "unsupported" }
    return
  }

  if (OVERRIDE_FEED) autoUpdater.setFeedURL({ provider: "generic", url: OVERRIDE_FEED })
  autoUpdater.forceDevUpdateConfig = !app.isPackaged
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowDowngrade = false
  autoUpdater.logger = null

  autoUpdater.on("update-available", (u: UpdateInfo) => {
    info = u
    if (atLaunch) blocking = true
    const notes = typeof u.releaseNotes === "string" ? u.releaseNotes : null
    if (mode === "auto") {
      send({ status: "downloading", version: u.version, percent: 0 })
      autoUpdater.downloadUpdate().catch((e) => send({ status: "error", message: errText(e), version: u.version }))
    } else {
      // Testers must update: start the download at once (Studio shows a blocking screen meanwhile).
      send({ status: "available", version: u.version, notes })
      void downloadManual()
    }
  })
  autoUpdater.on("update-not-available", () => send({ status: "current", checkedAt: Date.now() }))
  autoUpdater.on("download-progress", (p) => {
    if (info) send({ status: "downloading", version: info.version, percent: Math.floor(p.percent) })
  })
  autoUpdater.on("update-downloaded", (u) => send({ status: "ready", version: u.version, mode: "restart" }))
  autoUpdater.on("error", (e) => {
    if (state.status === "checking" || state.status === "downloading") send({ status: "error", message: errText(e), version: info?.version })
  })

  app.whenReady().then(async () => {
    if (started) return
    started = true
    if (process.platform === "darwin") mode = (await hasDeveloperId()) ? "auto" : "manual"
    setTimeout(async () => {
      atLaunch = true
      await check(false)
      atLaunch = false
    }, FIRST_CHECK_MS)
    setInterval(() => void check(false), CHECK_EVERY_MS)
  })
}
