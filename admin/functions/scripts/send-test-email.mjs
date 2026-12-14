// Sends sample Exalto account emails to one address, from your Mac (not a deployed function).
// Usage: SMTP_PASSWORD="$(npx firebase-tools functions:secrets:access SMTP_PASSWORD --project exalto-fe127)" \
//          node scripts/send-test-email.mjs <to> [es|en] [name]
// Sends the welcome email (Google sign-up version) and, if <to> is an Exalto account, the welcome + confirm version.
import { initializeApp, applicationDefault } from "firebase-admin/app"
import { sendTestEmail } from "../lib/email.js"

const [to, locale = "es", name = ""] = process.argv.slice(2)
if (!to || !process.env.SMTP_PASSWORD) {
  console.error("Usage: SMTP_PASSWORD=… node scripts/send-test-email.mjs <to> [es|en] [name]")
  process.exit(1)
}
initializeApp({ credential: applicationDefault(), projectId: "exalto-fe127" })
await sendTestEmail(to, name, "welcome", locale)
console.log("Sent: welcome")
try {
  await sendTestEmail(to, name, "welcomeConfirm", locale)
  console.log("Sent: welcome + confirm")
} catch (e) {
  console.log(`Skipped welcome + confirm (needs an Exalto account for this address and gcloud login): ${e.message}`)
}
process.exit(0)
