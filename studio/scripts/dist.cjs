/**
 * `npm run dist`: build the installers for this computer's OS (PyInstaller can't cross-compile).
 * - Mac with an Apple Developer ID certificate in the keychain: signed, notarized and stapled
 *   (dist:mac:signed). Notarizing uses APPLE_KEYCHAIN_PROFILE, defaulting to the `hymn-studio`
 *   profile saved with `xcrun notarytool store-credentials` (see PACKAGING.md).
 * - Mac without one, or with STUDIO_ADHOC=1: ad-hoc signed tester build (dist:mac).
 * - Windows: NSIS installer (dist:win).
 * Output in release/.
 */
const { execSync, spawnSync } = require("node:child_process")
const { join } = require("node:path")

const ROOT = join(__dirname, "..")
let script = { darwin: "dist:mac", win32: "dist:win" }[process.platform]
if (!script) {
  console.error(`Studio builds on macOS or Windows, not ${process.platform}.`)
  process.exit(1)
}
const env = { ...process.env }
if (process.platform === "darwin" && env.STUDIO_ADHOC !== "1") {
  const ids = spawnSync("security", ["find-identity", "-v", "-p", "codesigning"], { encoding: "utf8" }).stdout || ""
  if (/Developer ID Application/.test(ids)) {
    script = "dist:mac:signed"
    if (!env.APPLE_KEYCHAIN_PROFILE && !env.APPLE_ID) env.APPLE_KEYCHAIN_PROFILE = "hymn-studio"
    const via = env.APPLE_KEYCHAIN_PROFILE ? `the "${env.APPLE_KEYCHAIN_PROFILE}" keychain profile` : "APPLE_ID"
    console.log(`\n  Developer ID found: building a signed, notarized app (notarizing with ${via}).`)
  } else {
    console.log("\n  No Developer ID in the keychain: building an ad-hoc signed tester app.")
  }
}
execSync(`npm run ${script}`, { stdio: "inherit", cwd: ROOT, env })
