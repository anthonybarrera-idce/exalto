/**
 * `npm run dist`: build the installers for this computer's OS (PyInstaller can't cross-compile).
 * Mac → ad-hoc signed tester build (dist:mac), Windows → NSIS installer (dist:win). Output in release/.
 */
const { execSync } = require("node:child_process")

const script = { darwin: "dist:mac", win32: "dist:win" }[process.platform]
if (!script) {
  console.error(`Studio builds on macOS or Windows, not ${process.platform}.`)
  process.exit(1)
}
execSync(`npm run ${script}`, { stdio: "inherit", cwd: require("node:path").join(__dirname, "..") })
