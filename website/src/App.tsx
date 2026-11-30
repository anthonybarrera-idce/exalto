import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { COPY, LANG_STORAGE_KEY, LINKS, initialLang, type Copy, type Lang } from './i18n.ts'
import { StudioPage } from './studio-page.tsx'
import { ShapeNote, SectionHead, TwoLines, ULink, i, useReveal, type Head } from './ui.tsx'
import { ComposersPage, ContactPage, HymnPage, PAGE_TITLES, PrivacyPage, SupportPage, TermsPage, hymnIdFromPath, pageFromPath } from './pages.tsx'

function Icon({ name, size = 24, className = '' }: { name: string; size?: number; className?: string }) {
  return (
    <img
      src={`/icons/${name}.svg`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      style={{ width: size, height: size }}
    />
  )
}

function Logo({ small }: { small?: boolean }) {
  return (
    <span className={`flex items-center font-extrabold tracking-[-0.03em] text-text ${small ? 'gap-2 text-[20px]' : 'gap-2.5 text-[24px]'}`}>
      <img src="/exalto-mark.svg" alt="" aria-hidden="true" width={small ? 20.7 : 25.86} height={small ? 24 : 30} />
      Exalto
    </span>
  )
}

function StoreButtons({ t }: { t: Copy }) {
  const items = [
    { href: LINKS.appStore, icon: 'apple', top: t.store.appleTop, label: 'App Store', aria: t.store.appleLabel },
    { href: LINKS.googlePlay, icon: 'google-play', top: t.store.googleTop, label: 'Google Play', aria: t.store.googleLabel },
  ]
  return (
    <ul className="flex flex-wrap gap-3">
      {items.map((s) => (
        <li key={s.icon}>
          <a
            href={s.href}
            aria-label={s.aria}
            className="flex items-center gap-3 rounded-[14px] border border-ink bg-ink py-[10px] pr-[22px] pl-[18px] transition-transform hover:-translate-y-0.5 active:scale-[0.97]"
          >
            <Icon name={s.icon} size={26} />
            <span className="flex flex-col whitespace-nowrap">
              <span className="text-[11px] font-medium text-cream/70">{s.top}</span>
              <span className="text-[18px] leading-[22px] font-bold text-cream">{s.label}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}

function LangToggle({ lang, setLang, t }: { lang: Lang; setLang: (l: Lang) => void; t: Copy }) {
  const option = (l: Lang) => (
    <button
      type="button"
      lang={l}
      aria-pressed={lang === l}
      aria-label={l === 'es' ? 'Español' : 'English'}
      onClick={() => setLang(l)}
      className={`px-3 py-2.5 text-[13px] transition-colors ${lang === l ? 'bg-surface font-semibold text-text' : 'font-medium text-muted hover:text-text'}`}
    >
      {l.toUpperCase()}
    </button>
  )
  return (
    <div role="group" aria-label={t.langSwitch.label} className="flex items-center">
      {option('es')}
      {option('en')}
    </div>
  )
}

function Nav({ t, lang, setLang }: { t: Copy; lang: Lang; setLang: (l: Lang) => void }) {
  const [open, setOpen] = useState(false)
  const links = (
    <>
      <li>
        <a href="/#features" className="link decoration-transparent">
          {t.c.app}
        </a>
      </li>
      <li>
        <a href="/studio" className="link decoration-transparent">
          Hymn Studio
        </a>
      </li>
      <li>
        <a href={LINKS.help} className="link decoration-transparent">
          {t.nav.help}
        </a>
      </li>
    </>
  )
  return (
    <header className="site-header wrap relative grid grid-cols-[auto_1fr] items-center gap-4 py-5 lg:grid-cols-[1fr_auto_1fr] lg:py-7">
      <a href="/" aria-label="Exalto" className="justify-self-start rounded-md">
        <Logo />
      </a>
      <nav aria-label={t.nav.label} className="hidden lg:block">
        <ul className="flex gap-8 text-[15px] font-medium whitespace-nowrap text-text">{links}</ul>
      </nav>
      <div className="flex items-center justify-end gap-4 sm:gap-6">
        <span className="hidden lg:inline-flex">
          <ULink href="/#download">{t.c.iphone}</ULink>
        </span>
        <a href={LINKS.signIn} className="link hidden text-[15px] font-medium whitespace-nowrap text-text decoration-transparent sm:inline">
          {t.nav.signIn}
        </a>
        <LangToggle lang={lang} setLang={setLang} t={t} />
        {/* Phones and tablets: the links live in a menu that opens under the header. */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="site-menu"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2.5 py-2 text-[15px] font-medium text-text lg:hidden"
        >
          {open ? t.c.closeMenu : t.c.menu}
          <span aria-hidden="true" className="relative block h-[9px] w-[22px]">
            <span className={`absolute inset-x-0 top-0 h-px bg-current transition-transform duration-300 ${open ? 'translate-y-[4px] rotate-45' : ''}`} />
            <span className={`absolute inset-x-0 bottom-0 h-px bg-current transition-transform duration-300 ${open ? '-translate-y-[4px] -rotate-45' : ''}`} />
          </span>
        </button>
      </div>
      <div id="site-menu" className="fold col-span-full lg:hidden" data-open={open} inert={!open}>
        <div>
          {/* Any link closes the menu. */}
          <nav aria-label={t.nav.label} onClick={() => setOpen(false)} className="border-t border-line pt-4 pb-2">
            <ul className="flex flex-col text-[32px] leading-[44px] font-medium tracking-[-0.04em] text-text">
              {links}
              <li>
                <a href={LINKS.composers} className="link decoration-transparent">
                  {t.c.composers}
                </a>
              </li>
              <li className="sm:hidden">
                <a href={LINKS.signIn} className="link decoration-transparent">
                  {t.nav.signIn}
                </a>
              </li>
            </ul>
            <div className="pt-6 pb-4">
              <ULink href="/#download" down>
                {t.c.iphone}
              </ULink>
            </div>
          </nav>
        </div>
      </div>
    </header>
  )
}

/* ---------- Hero ---------- */

// The notes scattered behind the wordmark: place and size in % of the stage, tint, turn (deg) and
// how far each one drifts as the page scrolls (`k`, in px per px scrolled).
const NOTES: { head: Head; left: number; top: number; size: number; tone: string; turn?: number; k: number }[] = [
  { head: 'oval', left: 16, top: 14, size: 10.4, tone: 'text-tint-amber', k: -0.12 },
  { head: 'triangle', left: 8.5, top: 46, size: 7.6, tone: 'text-tint-ink', k: -0.3 },
  { head: 'diamond', left: 30, top: 50, size: 8.3, tone: 'text-tint-cyan', k: -0.2 },
  { head: 'square', left: 64.6, top: 6, size: 6.7, tone: 'text-tint-ink', k: -0.26 },
  { head: 'oval', left: 76, top: 26, size: 4.9, tone: 'text-tint-cyan', turn: 180, k: -0.4 },
  { head: 'triangle', left: 72, top: 40, size: 11.8, tone: 'text-tint-amber', k: -0.08 },
  { head: 'diamond', left: 57.6, top: 62, size: 4.4, tone: 'text-tint-ink', turn: 180, k: -0.34 },
]

// Each note moves on two loops at once: a wide wander and a smaller drift inside it. Each loop
// has its own path, reach, pace, direction and starting point, and the two never share a length,
// so a note's path takes minutes to repeat and no two notes move alike. The numbers come from
// the note's place in the list, not from chance, so the page looks the same on every visit.
const PATHS = ['wander-a', 'wander-b', 'wander-c', 'wander-d']
function wander(n: number) {
  const r = (seed: number) => {
    const x = Math.sin((n + 1) * seed) * 10000
    return x - Math.floor(x)
  }
  const spread = (seed: number, max: number) => (r(seed) * 2 - 1) * max
  // Keep every reach away from zero so no note sits nearly still.
  const reach = (seed: number, min: number, max: number) => (r(seed) > 0.5 ? 1 : -1) * (min + r(seed + 1) * (max - min))
  return {
    outer: {
      '--fx': `${reach(12.9, 1.6, 4.2).toFixed(2)}cqw`,
      '--fy': `${reach(78.2, 1.2, 3.4).toFixed(2)}cqw`,
      '--fr': `${spread(37.7, 16).toFixed(1)}deg`,
      '--fz': (0.9 + r(21.3) * 0.25).toFixed(2),
      animationName: PATHS[Math.floor(r(5.7) * PATHS.length)],
      animationDuration: `${(11 + r(4.1) * 17).toFixed(1)}s`,
      animationDelay: `${(-r(9.3) * 30).toFixed(1)}s`,
      animationDirection: r(2.3) > 0.5 ? 'normal' : 'reverse',
    },
    inner: {
      '--gx': `${reach(55.1, 0.5, 1.8).toFixed(2)}cqw`,
      '--gy': `${reach(91.7, 0.6, 2.2).toFixed(2)}cqw`,
      '--gr': `${spread(63.9, 9).toFixed(1)}deg`,
      animationDuration: `${(5 + r(31.4) * 8).toFixed(1)}s`,
      animationDelay: `${(-r(17.6) * 12).toFixed(1)}s`,
      animationDirection: r(8.8) > 0.5 ? 'alternate' : 'alternate-reverse',
    },
  }
}

const LETTERS = 'EXALTO'.split('')
const Word = () => (
  <div className="word">
    {LETTERS.map((ch, n) => (
      <span key={n} style={i(n)}>
        {ch}
      </span>
    ))}
  </div>
)

function Hero({ t, lang }: { t: Copy; lang: Lang }) {
  const stage = useRef<HTMLDivElement>(null)
  // The notes drift at different speeds as the page scrolls (off when motion is reduced).
  useEffect(() => {
    const el = stage.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    const update = () => {
      frame = 0
      el.style.setProperty('--sy', String(Math.min(window.scrollY, 1400)))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])
  return (
    <section aria-labelledby="hero-title" data-reveal className="relative">
      <div className="wrap flex items-start justify-between gap-6 pt-4 lg:pt-6">
        <p className="label fade text-text">{t.c.label}</p>
        <p className="fade text-right text-[13px] leading-[19px] font-medium text-text" style={i(1)}>
          {t.c.aside.map((l) => (
            <span key={l} className="block">
              {l}
            </span>
          ))}
        </p>
      </div>

      {/* The signature: the wordmark with the app standing in it, shape notes scattered behind. */}
      <div ref={stage} className="stage mt-6 lg:mt-0" aria-hidden="true">
        {NOTES.map((n, idx) => {
          const w = wander(idx)
          return (
            <span
              key={idx}
              className={`stage-note ${n.tone}`}
              style={{ left: `${n.left}%`, top: `${n.top}%`, width: `${n.size}cqw`, rotate: n.turn ? `${n.turn}deg` : undefined, '--k': n.k, ...w.outer } as CSSProperties}
            >
              <span className="stage-drift" style={{ ...w.inner, ...i(idx) } as CSSProperties}>
                <ShapeNote head={n.head} />
              </span>
            </span>
          )
        })}
        <Word />
        <div className="stage-phone">
          <img src={`/img/phone-practice-${lang}.webp`} alt="" width={537} height={1166} fetchPriority="high" />
          <Word />
        </div>
      </div>

      <div className="wrap grid gap-8 pt-10 pb-6 lg:grid-cols-12 lg:items-end lg:pt-4">
        <h1 id="hero-title" className="text-(length:--text-display-s) text-text lg:col-span-7">
          <TwoLines lines={t.c.tag} />
        </h1>
        <div className="flex flex-col items-start gap-6 lg:col-span-4 lg:col-start-8">
          <p className="fade text-[16px] leading-[25px] text-text" style={i(2)}>
            {t.c.heroBody}
          </p>
          <span className="fade" style={i(3)}>
            <ULink href="/#download" down>
              {t.nav.cta}
            </ULink>
          </span>
        </div>
        <a
          href="/#features"
          aria-label={t.c.scroll}
          className="fade hidden size-[52px] items-center justify-center justify-self-end rounded-full border border-line text-[22px] text-text transition-[border-color,transform] hover:translate-y-1 hover:border-text lg:flex"
          style={i(4)}
        >
          <span aria-hidden="true">↓</span>
        </a>
      </div>
    </section>
  )
}

/* ---------- Sections ---------- */

// The phone renders are cropped to the phone body, so the rounded corners are drawn here.
const PHONE_RADIUS = '10.3% / 4.76%'

function AppSection({ t, lang }: { t: Copy; lang: Lang }) {
  const f = t.features.items
  const rows = [
    { title: f[0].title + '.', body: f[0].body, shot: 'lyrics', alt: t.hero.phonesAlt.lyrics },
    { title: t.hymnals.title, body: t.hymnals.body, shot: 'explore', alt: t.switcher.exploreAlt },
    { title: t.practice.title, body: t.practice.body, shot: 'practice', alt: t.practice.alt },
    { title: f[4].title + '.', body: f[4].body, shot: 'search', alt: t.switcher.searchAlt },
    { title: f[5].title + '.', body: f[5].body, shot: 'playlists', alt: t.switcher.listsAlt },
  ]
  const [active, setActive] = useState(0)
  return (
    <section id="features" aria-labelledby="app-title" data-reveal className="wrap pt-24 lg:pt-36">
      <SectionHead left={t.c.s1[0]} right={t.c.s1[1]} />
      <div className="grid gap-12 pt-12 lg:grid-cols-12 lg:gap-8 lg:pt-20">
        <div className="flex flex-col lg:col-span-5 lg:pt-10">
          <h2 id="app-title" className="max-w-[9em] text-text">
            <span className="line">
              <span>{t.features.title}</span>
            </span>
          </h2>
          <p className="lead fade pt-6" style={i(1)}>
            {t.features.body}
          </p>
          <ol className="fade mt-10 border-b border-line" style={i(2)}>
            {rows.map((r, n) => {
              const open = n === active
              return (
                <li key={r.shot} className="border-t border-line">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={`app-row-${n}`}
                    onClick={() => setActive(n)}
                    className="group flex w-full items-baseline gap-5 py-5 text-left"
                  >
                    <span className="w-5 text-[11px] font-medium text-muted tabular-nums">0{n + 1}</span>
                    <span className="flex-1 text-[21px] leading-[28px] font-medium tracking-[-0.02em] text-text">{r.title}</span>
                    <span
                      aria-hidden="true"
                      className={`text-[20px] leading-none transition-[transform,color] duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${open ? 'text-text' : 'text-muted'}`}
                    >
                      ↗
                    </span>
                  </button>
                  <div id={`app-row-${n}`} className="fold" data-open={open}>
                    <div>
                      <p className="max-w-[380px] pb-6 pl-10 text-[14px] leading-[22px] text-muted">{r.body}</p>
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
          <p className="fade pt-5 text-[12px] font-medium text-text" style={i(3)}>
            {t.c.s1Hint} <span aria-hidden="true">→</span>
          </p>
        </div>

        <div className="open relative overflow-hidden bg-surface lg:col-span-6 lg:col-start-7">
          <span aria-hidden="true" className="absolute -top-[30%] right-[-12%] w-[62%] rotate-180 text-tint-amber">
            <ShapeNote head="oval" />
          </span>
          <div className="settle relative px-[22%] pt-[9%] pb-[14%]">
            {/* The phones ride a vertical reel: the open one in view, earlier ones above, later ones below. */}
            <div className="reel">
              {rows.map((r, n) => (
                <img
                  key={r.shot}
                  src={`/img/phone-${r.shot}-${lang}.webp`}
                  alt={r.alt}
                  width={537}
                  height={1166}
                  loading="lazy"
                  decoding="async"
                  data-pos={n === active ? 'on' : n < active ? 'before' : 'after'}
                  aria-hidden={n === active ? undefined : true}
                  className="screen h-auto w-full"
                  style={{ borderRadius: PHONE_RADIUS }}
                />
              ))}
            </div>
          </div>
          <p className="label absolute bottom-5 left-6 text-text">{t.c.s1Caption}</p>
        </div>
      </div>
    </section>
  )
}

// Shape-note heads for the four stops of a hymn's path: triangle, diamond, square, round.
const STOP_HEADS = ['M0,20 L12,1 L24,20 Z', 'M12,0 L24,11 L12,22 L0,11 Z', 'M0,2 H24 V20 H0 Z', 'M12,2 a12.5,9 0 1,0 0.01,0 Z']

function PathSection({ t }: { t: Copy }) {
  const links = [
    { href: LINKS.composers, label: t.path.composersLink },
    { href: LINKS.studioHowItWorks, label: t.studio.how },
    null,
    { href: '/#download', label: t.nav.cta },
  ]
  const last = t.path.steps.length - 1
  return (
    <section aria-labelledby="path-title" data-reveal className="wrap pt-24 lg:pt-36">
      <SectionHead left={t.c.sPath[0]} right={t.c.sPath[1]} />
      <div className="grid gap-8 pt-12 lg:grid-cols-12 lg:items-end lg:pt-20">
        <h2 id="path-title" className="text-text lg:col-span-7">
          <TwoLines lines={t.c.pathLines} />
        </h2>
        <p className="lead fade lg:col-span-4 lg:col-start-9" style={i(2)}>
          {t.features.body}
        </p>
      </div>
      <ol aria-label={t.path.label} className="grid gap-x-8 gap-y-10 pt-14 sm:grid-cols-2 lg:grid-cols-4 lg:pt-20">
        {t.path.steps.map((s, n) => (
          <li key={s.who} className="flex flex-col gap-5">
            {/* One line runs through every stop; each note head sits on it, above its card. */}
            <span aria-hidden="true" className="relative flex h-7 items-center justify-center">
              <span className={`rule absolute top-1/2 h-px bg-pill ${n === 0 ? 'left-0' : '-left-4'} ${n === last ? 'right-0' : '-right-4'}`} />
              <svg viewBox="0 0 24 22" width="24" height="22" fill="currentColor" className={`fade relative ${n === last ? 'text-cyan' : 'text-text'}`} style={i(n + 2)}>
                <path d={STOP_HEADS[n]} />
              </svg>
            </span>
            <div className="fade flex flex-1 flex-col gap-3 bg-surface p-7" style={i(n + 2)}>
              <p className={`label ${n === last ? 'text-cyan' : 'text-muted'}`}>
                0{n + 1} / {s.who}
              </p>
              <h3 className="text-[25px] leading-[30px] tracking-[-0.03em] text-text">{s.what}.</h3>
              <p className="text-[15px] leading-[24px] text-muted">{s.body}</p>
              {links[n] && (
                <span className="mt-auto pt-4">
                  <ULink href={links[n].href}>{links[n].label}</ULink>
                </span>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function StudioSection({ t }: { t: Copy }) {
  const shot = t.studio.shots[0]
  return (
    <section id="studio" aria-labelledby="studio-title" data-reveal className="wrap pt-24 lg:pt-36">
      <SectionHead left={t.c.s2[0]} right={t.c.s2[1]} />
      <div className="grid gap-12 pt-12 lg:grid-cols-12 lg:items-center lg:gap-8 lg:pt-20">
        <div className="open relative overflow-hidden bg-surface lg:col-span-7">
          <span aria-hidden="true" className="absolute bottom-[-34%] left-[-10%] w-[38%] text-tint-cyan">
            <ShapeNote head="diamond" />
          </span>
          <div className="settle relative px-[6%] pt-[11%] pb-[14%]">
            <img
              src={shot.img}
              alt={shot.alt}
              width={1276}
              height={787}
              loading="lazy"
              decoding="async"
              className="screen h-auto w-full rounded-[8px]"
            />
          </div>
          <p className="label absolute bottom-5 left-6 text-text">{t.c.s2Caption}</p>
        </div>
        <div className="flex flex-col items-start lg:col-span-4 lg:col-start-9">
          <p className="label fade font-bold text-text">{t.c.s2Label}</p>
          <h2 id="studio-title" className="pt-6 text-text">
            <TwoLines lines={t.c.s2Title} />
          </h2>
          <p className="lead fade pt-6" style={i(2)}>
            {t.c.s2Body}
          </p>
          <div className="fade flex flex-wrap gap-x-10 gap-y-5 pt-10" style={i(3)}>
            <ULink href={LINKS.studioHowItWorks}>{t.studio.how}</ULink>
            <ULink href={LINKS.studioDownload}>{t.studio.download}</ULink>
          </div>
          <p className="fade pt-6 text-[13px] text-muted" style={i(4)}>
            {t.studio.platforms}
          </p>
        </div>
      </div>
    </section>
  )
}

function Close({ t }: { t: Copy }) {
  return (
    <section id="download" aria-labelledby="cta-title" data-reveal className="relative mt-24 overflow-hidden bg-surface lg:mt-36">
      <span aria-hidden="true" className="absolute right-[-4%] bottom-[-22%] w-[30%] text-tint-amber max-lg:hidden">
        <ShapeNote head="triangle" />
      </span>
      <span aria-hidden="true" className="absolute top-[-34%] left-[54%] w-[10%] rotate-180 text-tint-cyan max-lg:hidden">
        <ShapeNote head="oval" />
      </span>
      <div className="wrap relative flex flex-col items-start py-20 lg:py-28">
        <p className="label fade font-bold text-text">{t.c.closeLabel}</p>
        <h2 id="cta-title" className="pt-6 text-(length:--text-display) text-text">
          <TwoLines lines={t.c.close} />
        </h2>
        <p className="lead fade pt-8" style={i(2)}>
          {t.cta.body}
        </p>
        <div className="fade flex flex-wrap items-center gap-x-10 gap-y-6 pt-8" style={i(3)}>
          <StoreButtons t={t} />
          <ULink href={LINKS.webApp}>{t.web.open}</ULink>
        </div>
        {/* On a computer, scanning is the quickest way to get the app onto a phone. */}
        <div className="fade hidden items-center gap-5 pt-12 lg:flex" style={i(4)}>
          <span className="block bg-cream p-3">
            <img src="/img/qr-download.svg" alt={t.c.qrAlt} width={112} height={112} className="block size-[112px]" />
          </span>
          <p className="label max-w-[10em] leading-[18px] text-text">{t.c.scan}</p>
        </div>
      </div>
    </section>
  )
}

/** The light/dark choice: follows the device until the visitor picks one, then remembers it. */
function useTheme() {
  const system = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = document.documentElement.dataset.theme
    return saved === 'light' || saved === 'dark' ? saved : system()
  })
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    setTheme(next)
    try {
      localStorage.setItem('exalto-theme', next)
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }
  return { theme, toggle }
}

function Footer({ t, lang, setLang }: { t: Copy; lang: Lang; setLang: (l: Lang) => void }) {
  const other: Lang = lang === 'es' ? 'en' : 'es'
  const { theme, toggle } = useTheme()
  return (
    <footer className="wrap flex flex-col gap-6 py-10">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <Logo small />
        <nav aria-label={t.footer.label}>
          <ul className="flex flex-wrap gap-x-7 gap-y-2 text-[13px] font-medium text-muted">
            <li>
              <a href={LINKS.composers} className="transition-colors hover:text-text">
                {t.c.composers}
              </a>
            </li>
            <li>
              <a href={LINKS.privacy} className="transition-colors hover:text-text">
                {t.footer.privacy}
              </a>
            </li>
            <li>
              <a href={LINKS.terms} className="transition-colors hover:text-text">
                {t.footer.terms}
              </a>
            </li>
            <li>
              <a href={LINKS.support} className="transition-colors hover:text-text">
                {t.footer.support}
              </a>
            </li>
            <li>
              <a href={LINKS.contact} className="transition-colors hover:text-text">
                {t.footer.contact}
              </a>
            </li>
            <li>
              <button type="button" lang={other} onClick={() => setLang(other)} className="transition-colors hover:text-text">
                {t.langSwitch.other}
              </button>
            </li>
            <li>
              <button type="button" onClick={toggle} className="flex items-center gap-2 transition-colors hover:text-text">
                <span aria-hidden="true" className={`size-[9px] rounded-full border border-current ${theme === 'dark' ? '' : 'bg-current'}`} />
                {theme === 'dark' ? t.c.themeLight : t.c.themeDark}
              </button>
            </li>
          </ul>
        </nav>
      </div>
      <p className="border-t border-line pt-5 text-[13px] leading-[21px] text-muted">{t.footer.colophon}</p>
    </footer>
  )
}

export default function App() {
  const [lang, setLangState] = useState<Lang>(initialLang)
  const t = COPY[lang]
  // Subpages (/studio, /privacy, /terms, /support, /contact); everything else shows the landing page.
  const [path, setPath] = useState(() => window.location.pathname)
  const page = pageFromPath(path)

  // Client-side navigation with a view transition between pages. Internal links swap the page
  // in place (no reload); back/forward restore the previous scroll position.
  useEffect(() => {
    history.scrollRestoration = 'manual'
    const focusMain = () => document.getElementById('main')?.focus({ preventScroll: true })

    const go = (url: URL, push: boolean, restoreY?: number) => {
      const update = () => {
        if (push) {
          history.replaceState({ ...history.state, scrollY: window.scrollY }, '')
          history.pushState({ scrollY: 0 }, '', url.pathname + url.search + url.hash)
        }
        flushSync(() => setPath(url.pathname))
        const id = decodeURIComponent(url.hash.slice(1))
        const target = id ? document.getElementById(id) : null
        if (target) target.scrollIntoView({ behavior: 'instant' })
        else window.scrollTo({ top: restoreY ?? 0, behavior: 'instant' })
      }
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!document.startViewTransition || reduce) {
        update()
        focusMain()
        return
      }
      // Move focus to the new page once it's in place, so keyboard and screen-reader users follow.
      document.startViewTransition(update).finished.finally(focusMain)
    }

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = (e.target as Element | null)?.closest('a')
      if (!a || a.target || a.hasAttribute('download') || !a.href) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return
      // Same page: let the browser handle #section jumps.
      if (url.pathname === window.location.pathname) return
      e.preventDefault()
      go(url, true)
    }
    const onPop = () => go(new URL(window.location.href), false, history.state?.scrollY ?? 0)

    document.addEventListener('click', onClick)
    window.addEventListener('popstate', onPop)
    return () => {
      document.removeEventListener('click', onClick)
      window.removeEventListener('popstate', onPop)
    }
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
    document.title = page ? `${PAGE_TITLES[lang][page]} · Exalto` : t.meta.title
    document.querySelector('meta[name="description"]')?.setAttribute('content', t.meta.description)
  }, [lang, t, page])

  // Links like /#features from a subpage load the page before React draws the section, so the
  // browser can't jump to it on its own. Scroll there once it exists.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (!id) return
    const go = () => document.getElementById(id)?.scrollIntoView({ behavior: 'instant' })
    requestAnimationFrame(go)
    // Images above the section can still shift it while loading, so jump again once they're in.
    window.addEventListener('load', go, { once: true })
    return () => window.removeEventListener('load', go)
  }, [])

  const setLang = (l: Lang) => {
    setLangState(l)
    try {
      localStorage.setItem(LANG_STORAGE_KEY, l)
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }

  return (
    <div id="top">
      <a
        href="#main"
        className="sr-only z-50 rounded-full bg-text px-4 py-2 font-semibold text-bg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t.skip}
      </a>
      <Nav t={t} lang={lang} setLang={setLang} />
      <main id="main" tabIndex={-1} className="outline-none">
        {page === 'privacy' && <PrivacyPage lang={lang} />}
        {page === 'terms' && <TermsPage lang={lang} />}
        {page === 'support' && <SupportPage lang={lang} />}
        {page === 'contact' && <ContactPage lang={lang} />}
        {page === 'studio' && <StudioPage lang={lang} />}
        {page === 'composers' && <ComposersPage lang={lang} />}
        {page === 'hymn' && <HymnPage key={path} lang={lang} id={hymnIdFromPath(path) ?? ''} />}
        {page === null && <Landing t={t} lang={lang} />}
      </main>
      <Footer t={t} lang={lang} setLang={setLang} />
    </div>
  )
}

function Landing({ t, lang }: { t: Copy; lang: Lang }) {
  const root = useReveal<HTMLDivElement>()
  return (
    <div ref={root}>
      <Hero t={t} lang={lang} />
      <AppSection t={t} lang={lang} />
      <PathSection t={t} />
      <StudioSection t={t} />
      <Close t={t} />
    </div>
  )
}
