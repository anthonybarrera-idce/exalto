/**
 * Exalto's own account emails, sent through the church's Google Workspace (noreply@exalto.app) instead of Firebase's
 * built-in templates (those can't be edited on this project: EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED).
 *
 * The verification link comes from the Admin SDK (generateEmailVerificationLink) and is pointed at Exalto's own page
 * on web.exalto.app (exalto/src/components/auth-action.tsx), which applies the code in the person's language.
 *
 * SMTP: smtp.gmail.com with an app password for noreply@exalto.app, kept in Secret Manager as SMTP_PASSWORD
 * (`firebase functions:secrets:set SMTP_PASSWORD`). Gmail allows about 2,000 messages a day per mailbox.
 */
import { getAuth } from "firebase-admin/auth"
import { defineSecret } from "firebase-functions/params"
import { createTransport, type Transporter } from "nodemailer"

export const SMTP_PASSWORD = defineSecret("SMTP_PASSWORD")
const SMTP_USER = "noreply@exalto.app"
const FROM = `"Exalto" <${SMTP_USER}>`
const REPLY_TO = "contact@exalto.app"
/** Exalto's page for email links; it reads mode, oobCode and lang. */
const ACTION_PAGE = "https://web.exalto.app/"
const LOGO = "https://web.exalto.app/icon-192.png"

export type Locale = "es" | "en"

let transport: Transporter | null = null
function mailer() {
  transport ??= createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD.value() },
  })
  return transport
}

/** Firebase's verification link, rewritten to open Exalto's page instead of Firebase's default one. */
async function verificationLink(email: string, locale: Locale) {
  const firebase = new URL(await getAuth().generateEmailVerificationLink(email))
  const ours = new URL(ACTION_PAGE)
  ours.searchParams.set("mode", "verifyEmail")
  ours.searchParams.set("oobCode", firebase.searchParams.get("oobCode") ?? "")
  ours.searchParams.set("lang", locale)
  return ours.toString()
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)

// ── Building blocks (the Figma "Account emails" page: header, perks box, button, fallback link, footer) ──────────
// Table layout and inline styles so it looks right in Gmail and Outlook. Text passed in is plain text (escaped here).

type Block =
  | { kind: "hello"; text: string }
  | { kind: "p"; text: string }
  | { kind: "emphasis"; text: string }
  | { kind: "small"; text: string }
  | { kind: "perks"; title: string; items: readonly string[] }
  | { kind: "button"; label: string; href: string }
  | { kind: "fallback"; intro: string; href: string }

// Gmail's app in dark mode inverts every colour, which turns these dark emails light. Two known workarounds keep
// them dark there: backgrounds also set as a one-colour gradient (Gmail leaves background images alone), and text
// wrapped in two blend layers that undo Gmail's inversion. Both only take effect in Gmail (the `u + .body` rule).
const bg = (c: string) => `background-color:${c};background-image:linear-gradient(${c},${c});`
const keep = (html: string) => `<span class="gs"><span class="gd">${html}</span></span>`
const GMAIL_DARK = `<style>u + .body .gs{background:#000;mix-blend-mode:screen;}u + .body .gd{background:#000;mix-blend-mode:difference;}</style>`

function blockHtml(b: Block): string {
  switch (b.kind) {
    case "hello":
      return `<p style="margin:0 0 14px;font-size:17px;font-weight:700;color:#F0E0D1;">${keep(escapeHtml(b.text))}</p>`
    case "p":
      return `<p style="margin:0 0 20px;font-size:16px;line-height:24px;color:#D8C9BA;">${keep(escapeHtml(b.text))}</p>`
    case "emphasis":
      return `<p style="margin:0 0 22px;font-size:16px;line-height:24px;font-weight:600;color:#F0E0D1;">${keep(escapeHtml(b.text))}</p>`
    case "small":
      return `<p style="margin:0 0 24px;font-size:13px;line-height:19px;color:#958A7F;">${keep(escapeHtml(b.text))}</p>`
    case "perks":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;${bg("#2E2419")}border-radius:12px;"><tr><td style="padding:16px 18px;">
        <p style="margin:0 0 10px;font-size:15px;font-weight:700;color:#F0E0D1;">${keep(escapeHtml(b.title))}</p>
        ${b.items
          .map(
            (i) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 6px;"><tr>
          <td valign="top" style="padding:8px 10px 0 0;"><div style="width:7px;height:7px;border-radius:4px;${bg("#04C1FF")}"></div></td>
          <td style="font-size:15px;line-height:22px;color:#D8C9BA;">${keep(escapeHtml(i))}</td></tr></table>`,
          )
          .join("")}
      </td></tr></table>`
    case "button":
      return `<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:4px auto 4px;"><tr><td style="border-radius:999px;${bg("#0B76A3")}">
        <a href="${escapeHtml(b.href)}" style="display:inline-block;padding:14px 28px;font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:999px;">${escapeHtml(b.label)}</a>
      </td></tr></table>`
    case "fallback":
      return `<p style="margin:28px 0 6px;font-size:13px;line-height:19px;color:#958A7F;">${keep(escapeHtml(b.intro))}</p>
      <p style="margin:0 0 24px;font-size:12px;line-height:18px;word-break:break-all;"><a href="${escapeHtml(b.href)}" style="color:#04C1FF;">${keep(escapeHtml(b.href))}</a></p>`
  }
}

function blockText(b: Block): string {
  switch (b.kind) {
    case "perks":
      return `${b.title}\n${b.items.map((i) => `• ${i}`).join("\n")}`
    case "button":
      return `${b.label}: ${b.href}`
    case "fallback":
      return ""
    default:
      return b.text
  }
}

const FOOTER = { es: "Exalto · Himnario digital", en: "Exalto · Digital hymnal" } as const

function layout(locale: Locale, subject: string, blocks: Block[]) {
  const html = `<!DOCTYPE html>
<html lang="${locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${escapeHtml(subject)}</title>${GMAIL_DARK}</head>
<body class="body" style="margin:0;padding:0;${bg("#0F0A05")}color:#F0E0D1;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="${bg("#0F0A05")}padding:32px 12px;">
<tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;${bg("#1A120A")}border-radius:18px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <tr><td style="${bg("#221A11")}padding:28px 32px;text-align:center;border-bottom:1px solid #3A2C20;">
      <img src="${LOGO}" width="56" height="56" alt="Exalto" style="display:inline-block;border:0;border-radius:14px;">
      <div style="color:#F0E0D1;font-size:15px;font-weight:700;letter-spacing:3px;margin-top:10px;">${keep("EXALTO")}</div>
    </td></tr>
    <tr><td style="padding:32px 32px 8px;">
      ${blocks.map(blockHtml).join("\n      ")}
    </td></tr>
    <tr><td style="padding:16px 32px 24px;border-top:1px solid #3A2C20;text-align:center;font-size:12px;color:#958A7F;">
      ${keep(`${FOOTER[locale]} · <a href="https://exalto.app" style="color:#958A7F;">exalto.app</a>`)}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`
  const text = `${blocks.map(blockText).filter(Boolean).join("\n\n")}\n\n${FOOTER[locale]} · https://exalto.app`
  return { subject, html, text }
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? ""
/** Opens the app when it's installed (universal / app link), else exalto.app/abrir offers the stores and the web app. */
const OPEN_APP = "https://exalto.app/abrir"

// ── Copy (Figma "Account emails", copy in side-session notes email-templates-figma.md) ─────────────────────────

const VERIFY = {
  es: {
    subject: "Confirma tu correo para Exalto",
    hello: (n: string) => (n ? `Hola, ${n}:` : "¡Hola!"),
    body: "Toca el botón para confirmar tu correo. Así tus himnos favoritos y tus listas se guardan en tu cuenta y te acompañan en todos tus teléfonos.",
    button: "Confirmar mi correo",
    fallback: "Si el botón no funciona, copia y pega este enlace en tu navegador:",
    ignore: "Si no creaste una cuenta en Exalto, puedes ignorar este correo.",
  },
  en: {
    subject: "Confirm your email for Exalto",
    hello: (n: string) => (n ? `Hi ${n},` : "Hi!"),
    body: "Tap the button to confirm your email. Your liked hymns and playlists will then save to your account and follow you to every phone.",
    button: "Confirm my email",
    fallback: "If the button doesn't work, copy and paste this link into your browser:",
    ignore: "If you didn't create an Exalto account, you can ignore this email.",
  },
} as const

const WELCOME = {
  es: {
    subject: "Te damos la bienvenida a Exalto",
    subjectConfirm: "Te damos la bienvenida a Exalto: confirma tu correo",
    hello: (n: string) => (n ? `¡Hola, ${n}!` : "¡Hola!"),
    body: "Gracias por crear tu cuenta. Ya tienes el Himnario IDC en tu bolsillo, y nuevos himnos de compositores de nuestra comunidad.",
    perksTitle: "Con tu cuenta puedes:",
    perks: [
      "Guardar los himnos que te gustan",
      "Hacer listas para cada servicio",
      "Tenerlos en todos tus teléfonos",
      "Pedir compartir tus propios himnos como compositor",
    ],
    open: "Abrir Exalto",
    confirmNote: "Confirma tu correo para que tus himnos favoritos y tus listas se guarden en tu cuenta y te acompañen en todos tus teléfonos.",
  },
  en: {
    subject: "Welcome to Exalto",
    subjectConfirm: "Welcome to Exalto: confirm your email",
    hello: (n: string) => (n ? `Hi ${n}!` : "Hi!"),
    body: "Thanks for creating your account. You now have the IDC Himnario in your pocket, plus new hymns from composers in our community.",
    perksTitle: "With your account you can:",
    perks: [
      "Save the hymns you like",
      "Make playlists for each service",
      "Keep them on every phone you use",
      "Ask to share your own hymns as a composer",
    ],
    open: "Open Exalto",
    confirmNote: "Confirm your email so your liked hymns and playlists save to your account and follow you to every phone.",
  },
} as const

/** 2 · Confirm your email (the app's "Resend email" / "Send link", and the admin's resend). */
export function verificationEmail(locale: Locale, name: string, link: string) {
  const t = VERIFY[locale]
  return layout(locale, t.subject, [
    { kind: "hello", text: t.hello(firstName(name)) },
    { kind: "p", text: t.body },
    { kind: "button", label: t.button, href: link },
    { kind: "fallback", intro: t.fallback, href: link },
    { kind: "small", text: t.ignore },
  ])
}

/**
 * 1a / 1b · Welcome. With `confirmLink` (email sign-up) it also asks them to confirm their email; without it
 * (Google / Apple, already verified) it just opens the app.
 */
export function welcomeEmail(locale: Locale, name: string, confirmLink?: string) {
  const t = WELCOME[locale]
  const v = VERIFY[locale]
  const intro: Block[] = [
    { kind: "hello", text: t.hello(firstName(name)) },
    { kind: "p", text: t.body },
    { kind: "perks", title: t.perksTitle, items: t.perks },
  ]
  if (!confirmLink) return layout(locale, t.subject, [...intro, { kind: "button", label: t.open, href: OPEN_APP }])
  return layout(locale, t.subjectConfirm, [
    ...intro,
    { kind: "emphasis", text: t.confirmNote },
    { kind: "button", label: v.button, href: confirmLink },
    { kind: "fallback", intro: v.fallback, href: confirmLink },
    { kind: "small", text: v.ignore },
  ])
}

/**
 * The welcome email for a new account. Unverified (email sign-up): it carries the confirm button (1a), so sign-up
 * sends one email, not two. Already verified (Google / Apple): just the welcome (1b). Returns whether it had a
 * confirm link.
 */
export async function sendWelcome(uid: string, locale: Locale) {
  const user = await getAuth().getUser(uid)
  if (!user.email) throw new Error("NO_EMAIL")
  const verified = user.emailVerified || user.providerData.some((p) => p.providerId !== "password")
  const link = verified ? undefined : await verificationLink(user.email, locale)
  const { subject, html, text } = welcomeEmail(locale, user.displayName ?? "", link)
  await mailer().sendMail({ from: FROM, replyTo: REPLY_TO, to: user.email, subject, html, text })
  return { withConfirm: !verified }
}

export type TestEmail = "welcome" | "welcomeConfirm" | "verify"

/**
 * Sends a sample of one email to `to` (the admin's own address), with a real but harmless link: the confirm link
 * is for that same address. Admin → Users → Test emails.
 */
export async function sendTestEmail(to: string, name: string, kind: TestEmail, locale: Locale) {
  // A real link needs an Exalto account for `to` and Google Cloud credentials; without them, a sample link that
  // shows the design but doesn't verify anything.
  const sample = `${ACTION_PAGE}?mode=verifyEmail&oobCode=SAMPLE&lang=${locale}`
  const link = kind === "welcome" ? undefined : await verificationLink(to, locale).catch(() => sample)
  const mail = kind === "verify" ? verificationEmail(locale, name, link!) : welcomeEmail(locale, name, link)
  await mailer().sendMail({ from: FROM, replyTo: REPLY_TO, to, subject: `[Test ${new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}] ${mail.subject}`, html: mail.html, text: mail.text })
}

/** Sends the verification email to this account. Throws if it has no email or Gmail refuses. */
export async function sendVerificationEmail(uid: string, locale: Locale) {
  const user = await getAuth().getUser(uid)
  if (!user.email) throw new Error("NO_EMAIL")
  const link = await verificationLink(user.email, locale)
  const { subject, html, text } = verificationEmail(locale, user.displayName ?? "", link)
  await mailer().sendMail({ from: FROM, replyTo: REPLY_TO, to: user.email, subject, html, text })
}
