import { useSyncExternalStore } from 'react'
import type { Lang } from './i18n.ts'

/**
 * Feature switches, set in the admin (Features page) and kept in the public Firestore document
 * `config/features` (admin/src/lib/features.ts). The site reads it once per visit over the REST API.
 *
 * While it loads, and if the request fails or the document doesn't exist, the site shows what it showed on
 * this browser's last visit, or everything off on a first visit: off is the default, so a first-time visitor
 * never sees a download or sign-up action for something that isn't open yet.
 */
export type Features = {
  /** Composers and Hymn Studio. Off: their sections and pages say "coming soon". */
  composers: boolean
}

const URL = 'https://firestore.googleapis.com/v1/projects/exalto-fe127/databases/(default)/documents/config/features'
const STORAGE_KEY = 'exalto-features'

function saved(): Features {
  try {
    return { composers: JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').composers === true }
  } catch {
    return { composers: false }
  }
}

let current: Features = saved()
const listeners = new Set<() => void>()
let started = false

async function load() {
  try {
    const res = await fetch(URL)
    // No document yet (404): every switch is at its default, off. Any other failure: keep what we have.
    if (!res.ok && res.status !== 404) return
    const fields = res.ok ? ((await res.json()).fields ?? {}) : {}
    const next = { composers: fields.composers?.booleanValue === true }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: the answer lasts for this visit only.
    }
    if (next.composers !== current.composers) {
      current = next
      listeners.forEach((l) => l())
    }
  } catch {
    // Offline: keep what we have.
  }
}

function subscribe(listener: () => void) {
  if (!started) {
    started = true
    void load()
  }
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const useFeatures = () => useSyncExternalStore(subscribe, () => current)

export const SOON: Record<Lang, { label: string; studio: string; composers: string }> = {
  es: {
    label: 'Próximamente',
    studio: 'Hymn Studio todavía no está disponible. Aquí puedes ver cómo funcionará.',
    composers: 'Todavía no recibimos solicitudes de compositores. Pronto podrás compartir tus himnos en Exalto.',
  },
  en: {
    label: 'Coming soon',
    studio: 'Hymn Studio isn’t available yet. Here is how it will work.',
    composers: 'We aren’t taking composer requests yet. Soon you’ll be able to share your hymns in Exalto.',
  },
}

/** The "coming soon" mark shown in place of a section's download, access and how-to links. */
export function Soon({ lang }: { lang: Lang }) {
  return (
    <p className="label inline-flex items-center gap-2.5 font-bold text-text">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-cyan" />
      {SOON[lang].label}
    </p>
  )
}
