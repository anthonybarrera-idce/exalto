/**
 * Release Studio to testers (you run this; see studio/RELEASING.md):
 *
 *   npm run release -- <patch|minor|major|x.y.z> [--no-build] [--no-deploy]
 *
 * 1. Sets the version in package.json (no git commit or tag).
 * 2. Builds this computer's installers (npm run dist: Mac on a Mac, Windows on Windows).
 * 3. Copies the update feed (latest-mac.yml / latest.yml), the installers and their .blockmap files into
 *    update-host/public/<mac|win>/, with a small download page (index.html).
 * 4. Deploys that folder to its Firebase Hosting site (exalto-studio-mac / exalto-studio-win), where
 *    installed copies of Studio look for updates. Each platform has its own site, so a Mac release
 *    never removes the Windows one.
 *
 * --no-build: use what's already in release/ (e.g. after a failed deploy). --no-deploy: stop after step 3.
 */
const { execFileSync, execSync } = require("node:child_process")
const { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require("node:fs")
const { join } = require("node:path")

const ROOT = join(__dirname, "..")
const PROJECT = "exalto-fe127"
const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith("--")))
const bump = args.find((a) => !a.startsWith("--"))
const plat = { darwin: "mac", win32: "win" }[process.platform]
if (!plat) fail(`Studio releases are built on macOS or Windows, not ${process.platform}.`)

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
const site = (pkg.build[plat].publish || [])[0]?.url?.match(/^https:\/\/([^.]+)\.web\.app/)?.[1]
if (!site) fail(`build.${plat}.publish in package.json needs a https://<site>.web.app/ address.`)

function fail(msg) {
  console.error(`\n✖ ${msg}\n`)
  process.exit(1)
}
const run = (cmd) => execSync(cmd, { cwd: ROOT, stdio: "inherit", shell: true })
const step = (msg) => console.log(`\n▶ ${msg}`)

// 1. version
if (!flags.has("--no-build")) {
  if (!bump) fail("Say which version: npm run release -- patch   (or minor, major, or e.g. 0.3.0)")
  step(`Version ${pkg.version} → ${bump}`)
  execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["version", bump, "--no-git-tag-version"], { cwd: ROOT, stdio: "inherit", shell: process.platform === "win32" })
}
const version = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version

// 2. build
if (!flags.has("--no-build")) {
  step(`Building Exalto Hymn Studio ${version} for ${plat === "mac" ? "macOS" : "Windows"}`)
  run("npm run dist")
}

// 3. stage the feed
const feedName = plat === "mac" ? "latest-mac.yml" : "latest.yml"
const feedPath = join(ROOT, "release", feedName)
if (!existsSync(feedPath)) fail(`release/${feedName} is missing. Build first (without --no-build).`)
const feed = readFileSync(feedPath, "utf8")
const feedVersion = /^version:\s*(\S+)/m.exec(feed)?.[1]
if (feedVersion !== version) fail(`release/${feedName} is for ${feedVersion}, but package.json says ${version}. Build again.`)
// The feed is rebuilt from the final files: notarizing staples the .dmg after electron-builder has written
// its checksum, and installed copies refuse a download whose SHA-512 doesn't match.
let entries = [...feed.matchAll(/^\s*-\s*url:\s*(\S+)/gm)].map((m) => m[1])
// Mac builds without an Apple Developer ID (ad-hoc tester builds) update by downloading the .dmg, so the feed
// lists only the .dmg. The .zip is what macOS's own updater installs once the build is Developer ID signed.
if (plat === "mac" && !developerIdSigned()) {
  entries = entries.filter((u) => u.endsWith(".dmg"))
  if (!entries.length) fail(`release/${feedName} lists no .dmg.`)
  console.log("\n  Not signed with a Developer ID: publishing the .dmg only (no .zip).")
} else if (plat === "mac") {
  console.log("\n  Signed with a Developer ID: publishing the .zip (installed by macOS's updater) and the .dmg.")
}
const sha512 = (f) => require("node:crypto").createHash("sha512").update(readFileSync(join(ROOT, "release", f))).digest("base64")
const sized = entries.map((url) => {
  if (!existsSync(join(ROOT, "release", url))) fail(`release/${url} is listed in ${feedName} but missing.`)
  return { url, sha512: sha512(url), size: require("node:fs").statSync(join(ROOT, "release", url)).size }
})
// `path` is what older updaters read: the .zip on a signed Mac, else the first file.
const main = sized.find((e) => e.url.endsWith(".zip")) ?? sized[0]
const releaseDate = /^releaseDate:\s*(.+)$/m.exec(feed)?.[1] ?? `'${new Date().toISOString()}'`
const stagedFeed =
  `version: ${version}\nfiles:\n` +
  sized.map((e) => `  - url: ${e.url}\n    sha512: ${e.sha512}\n    size: ${e.size}\n`).join("") +
  `path: ${main.url}\nsha512: ${main.sha512}\nreleaseDate: ${releaseDate}\n`
const files = sized.map((e) => e.url)
const out = join(ROOT, "update-host", "public", plat)
step(`Staging the ${feedName} feed and its files in update-host/public/${plat}`)
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
writeFileSync(join(out, feedName), stagedFeed)
console.log(`  ${feedName}`)
for (const f of [...files, ...files.map((f) => `${f}.blockmap`)]) {
  const src = join(ROOT, "release", f)
  if (!existsSync(src)) {
    if (f.endsWith(".blockmap")) continue
    fail(`release/${f} is listed in ${feedName} but missing.`)
  }
  copyFileSync(src, join(out, f))
  console.log(`  ${f}`)
}
const installer = files.find((f) => f.endsWith(plat === "mac" ? ".dmg" : ".exe")) ?? files[0]
writeFileSync(join(out, "index.html"), page(version, installer))

// 4. deploy
if (flags.has("--no-deploy")) {
  console.log(`\nStaged. To publish:\n  firebase deploy --config update-host/firebase.json --only hosting:${site} --project ${PROJECT}\n`)
  process.exit(0)
}
step(`Deploying to https://${site}.web.app/`)
// Large uploads sometimes drop mid-way ("other side closed"); a new attempt skips the files already uploaded.
let deployed = false
for (let attempt = 1; attempt <= 3 && !deployed; attempt++) {
  if (attempt > 1) console.log(`\n  The upload was interrupted. Trying again (${attempt} of 3)…`)
  try {
    run(`firebase deploy --config update-host/firebase.json --only hosting:${site} --project ${PROJECT} --message "Studio ${version}"`)
    deployed = true
  } catch {}
}
if (!deployed) {
  fail(`The deploy didn't finish; the installed copies still see the previous release. Try again without rebuilding:\n  npm run release -- --no-build`)
}
console.log(`\n✔ Studio ${version} is out. Testers' copies find it within a few hours, or at once with Check for Updates.`)
console.log(`  Download page for new testers: https://${site}.web.app/\n`)

/** Whether the built Mac app is signed with an Apple Developer ID (not ad-hoc). */
function developerIdSigned() {
  const app = join(ROOT, "release", process.arch === "arm64" ? "mac-arm64" : "mac", `${pkg.build.productName}.app`)
  try {
    const r = require("node:child_process").spawnSync("/usr/bin/codesign", ["-dv", "--verbose=2", app], { encoding: "utf8" })
    return /Authority=Developer ID Application/.test(`${r.stdout}${r.stderr}`)
  } catch {
    return false
  }
}

function page(v, file) {
  const mac = plat === "mac"
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;")
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Exalto Hymn Studio ${esc(v)}</title>
<style>body{font:16px/1.5 -apple-system,system-ui,sans-serif;max-width:40rem;margin:3rem auto;padding:0 1rem;color:#111}
a.btn{display:inline-block;background:#111;color:#fff;padding:.6rem 1rem;border-radius:.5rem;text-decoration:none}
h2{font-size:1rem;margin-top:2rem}li{margin:.3rem 0}code{background:#f2f2f2;padding:0 .25rem;border-radius:.25rem}</style></head>
<body><h1>Exalto Hymn Studio ${esc(v)}</h1>
<p>Versión de prueba para ${mac ? "Mac con Apple Silicon (M1 o posterior)" : "Windows (64 bits)"} · Test build for ${mac ? "Apple Silicon Macs (M1 or later)" : "Windows (64-bit)"}</p>
<p><a class="btn" href="${encodeURI(file)}">Descargar · Download</a></p>
${mac ? `<h2>Primera vez</h2><ol><li>Abre el .dmg y arrastra Exalto Hymn Studio a Aplicaciones.</li>
<li>Ábrelo. Si macOS dice que no puede verificarlo, ve a Ajustes del Sistema → Privacidad y seguridad y pulsa «Abrir igualmente».</li></ol>
<h2>First time</h2><ol><li>Open the .dmg and drag Exalto Hymn Studio to Applications.</li>
<li>Open it. If macOS says it can't verify it, go to System Settings → Privacy &amp; Security and click "Open Anyway".</li></ol>`
    : `<h2>Primera vez</h2><p>Si Windows muestra «Windows protegió su PC», pulsa «Más información» y luego «Ejecutar de todas formas».</p>
<h2>First time</h2><p>If Windows shows "Windows protected your PC", click "More info", then "Run anyway".</p>`}
<p>Después, Studio se actualiza solo. · After that, Studio updates itself.</p></body></html>
`
}
