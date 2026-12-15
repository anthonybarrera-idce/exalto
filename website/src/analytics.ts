import { useSyncExternalStore } from 'react'
import type { Analytics } from 'firebase/analytics'

/**
 * Visit statistics for exalto.app with Firebase Analytics (Google Analytics 4) on the shared project exalto-fe127.
 * Page views (client-side page changes too, through GA4's enhanced measurement), where visitors came from, country
 * and device type. No events with personal data are sent; advertising features and Google signals are off.
 *
 * Google Analytics sets cookies, so nothing loads until the visitor accepts in the banner (declined by default).
 * The Firebase SDK is only downloaded after that. Never loaded when:
 * - the site's Firebase web-app config isn't set at build time (VITE_FIREBASE_API_KEY, VITE_FIREBASE_APP_ID,
 *   VITE_FIREBASE_MEASUREMENT_ID in website/.env.local; public values from Firebase console → Project settings);
 * - the browser sends Do Not Track or Global Privacy Control;
 * - the visitor declined, or turned it off later from the footer.
 */
const env = import.meta.env
const CONFIG = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
  measurementId: env.VITE_FIREBASE_MEASUREMENT_ID as string | undefined,
  projectId: 'exalto-fe127',
  authDomain: 'exalto-fe127.firebaseapp.com',
}
const CONFIGURED = Boolean(CONFIG.apiKey && CONFIG.appId && CONFIG.measurementId)
const STORAGE_KEY = 'exalto-analytics'

/**
 * `ask` no answer yet (banner shows), `on` accepted, `off` declined or turned off, `dnt` the browser asks not to be
 * tracked, `none` the site has no Analytics config.
 */
export type AnalyticsState = 'ask' | 'on' | 'off' | 'dnt' | 'none'

function browserSaysNo() {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; msDoNotTrack?: string }
  const w = window as Window & { doNotTrack?: string }
  return n.globalPrivacyControl === true || [n.doNotTrack, w.doNotTrack, n.msDoNotTrack].some((v) => v === '1' || v === 'yes')
}

function saved(): 'on' | 'off' | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === 'on' || v === 'off' ? v : null
  } catch {
    return null
  }
}

function read(): AnalyticsState {
  if (!CONFIGURED) return 'none'
  if (browserSaysNo()) return 'dnt'
  return saved() ?? 'ask'
}

let state: AnalyticsState = read()
let analytics: Promise<Analytics> | null = null
const listeners = new Set<() => void>()

function load() {
  analytics ??= (async () => {
    const [{ initializeApp, getApps }, ga] = await Promise.all([import('firebase/app'), import('firebase/analytics')])
    const app = getApps()[0] ?? initializeApp(CONFIG)
    // Analytics only: no advertising cookies, ad personalization or Google signals.
    ga.setConsent({ analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' })
    return ga.initializeAnalytics(app, {
      config: { allow_google_signals: false, allow_ad_personalization_signals: false },
    })
  })()
  return analytics
}

/**
 * Counts a page change inside the site (the site swaps pages without reloading). The first page is counted when
 * Analytics starts. Nothing happens unless the visitor accepted.
 */
export function trackPageView() {
  if (state !== 'on' || !analytics) return
  void analytics.then(async (a) => {
    ;(await import('firebase/analytics')).logEvent(a, 'page_view', {
      page_location: window.location.href,
      page_path: window.location.pathname,
      page_title: document.title,
    })
  })
}

/** Starts Analytics if the visitor already accepted on an earlier visit. Call at startup. */
export function startAnalytics() {
  if (state === 'on') void load()
}

/** The visitor's answer, from the banner or the footer. Turning it off once it's running reloads the page without it. */
export function setAnalytics(on: boolean) {
  if (state === 'none' || state === 'dnt') return
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // Storage blocked: the answer lasts for this visit only.
  }
  state = on ? 'on' : 'off'
  listeners.forEach((l) => l())
  if (on) {
    void load()
  } else if (analytics) {
    void analytics.then(async (a) => {
      ;(await import('firebase/analytics')).setAnalyticsCollectionEnabled(a, false)
      dropCookies()
      window.location.reload()
    })
  } else {
    dropCookies()
  }
}

/** Removes Google Analytics' own cookies (_ga, _ga_<id>) from this site. */
function dropCookies() {
  const host = window.location.hostname
  for (const c of document.cookie.split(';')) {
    const name = c.split('=')[0].trim()
    if (!/^_ga(_|$)/.test(name)) continue
    for (const domain of ['', host, '.' + host.replace(/^www\./, '')]) {
      document.cookie = `${name}=; Max-Age=0; path=/${domain ? '; domain=' + domain : ''}`
    }
  }
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const useAnalytics = () => useSyncExternalStore(subscribe, () => state)
