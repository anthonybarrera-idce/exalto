// Sends sample Exalto account emails to one address, from your Mac (not a deployed function).
// Usage: SMTP_PASSWORD="$(npx firebase-tools functions:secrets:access SMTP_PASSWORD --project exalto-fe127)" \
//          node scripts/send-test-email.mjs <to> [es|en] [name]
// Sends the welcome email (Google sign-up version) and, if <to> is an Exalto account, the welcome + confirm version.
import { initializeApp } from "firebase-admin/app"
import { sendTestEmail } from "../lib/email.js"

const [to, locale = "es", name = ""] = process.argv.slice(2)
if (!to || !process.env.SMTP_PASSWORD) {
  console.error("Usage: SMTP_PASSWORD=… node scripts/send-test-email.mjs <to> [es|en] [name]")
  process.exit(1)
}
initializeApp({ projectId: "exalto-fe127" })
await sendTestEmail(to, name, "welcome", locale)
console.log("Sent: welcome")
try {
  await sendTestEmail(to, name, "welcomeConfirm", locale)
  console.log("Sent: welcome + confirm")
} catch (e) {
  console.log(`Welcome + confirm not sent: ${e.message}`)
}
process.exit(0)
