import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { COPY, LANG_STORAGE_KEY, LINKS, initialLang, type Copy, type Lang } from './i18n.ts'
import { ShapeStaff } from './music.tsx'
import { StudioPage } from './studio-page.tsx'
import { ContactPage, PAGE_TITLES, PrivacyPage, SupportPage, TermsPage, pageFromPath } from './pages.tsx'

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

function Logo({ size }: { size: 'nav' | 'footer' }) {
  const nav = size === 'nav'
  return (
    <span className={`flex items-center ${nav ? 'gap-2.5' : 'gap-2'}`}>
      <img
        src={nav ? '/exalto-mark.svg' : '/img/exalto-mark-footer.svg'}
        alt=""
        aria-hidden="true"
        width={nav ? 25.86 : 20.7}
        height={nav ? 30 : 24}
      />
      <span className={`font-extrabold text-text ${nav ? 'text-[21px]' : 'text-[17px]'}`}>Exalto</span>
    </span>
  )
}

function StoreButtons({ t, center }: { t: Copy; center?: boolean }) {
  const items = [
    { href: LINKS.appStore, icon: 'apple', top: t.store.appleTop, label: 'App Store', aria: t.store.appleLabel },
    { href: LINKS.googlePlay, icon: 'google-play', top: t.store.googleTop, label: 'Google Play', aria: t.store.googleLabel },
  ]
  return (
    <ul className={`flex flex-wrap gap-3 ${center ? 'justify-center' : ''}`}>
      {items.map((s) => (
        <li key={s.icon}>
          <a
            href={s.href}
            aria-label={s.aria}
            className="flex items-center gap-3 rounded-[14px] border border-pill bg-ink py-[10px] pr-[22px] pl-[18px] transition-[border-color,transform] hover:border-muted active:scale-[0.97]"
          >
            <Icon name={s.icon} size={26} />
            <span className="flex flex-col whitespace-nowrap">
              <span className="text-[11px] font-medium text-muted">{s.top}</span>
              <span className="text-[18px] leading-[22px] font-bold text-text">{s.label}</span>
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
      className={`rounded-full px-2.5 py-1 text-[13px] transition-colors ${lang === l ? 'bg-surface2 font-bold text-text' : 'font-semibold text-muted hover:text-text'}`}
    >
      {l.toUpperCase()}
    </button>
  )
  return (
    <div role="group" aria-label={t.langSwitch.label} className="flex items-center rounded-full border border-line p-0.5">
      {option('en')}
      {option('es')}
    </div>
  )
}

function Nav({ t, lang, setLang }: { t: Copy; lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <header className="site-header wrap flex items-center justify-between gap-4 py-4 lg:py-6">
      <div className="flex items-center gap-10">
        <a href="/" aria-label="Exalto" className="rounded-md">
          <Logo size="nav" />
        </a>
        <nav aria-label={t.nav.label} className="hidden lg:block">
          <ul className="flex gap-7 text-[15px] font-medium whitespace-nowrap text-muted">
            <li>
              <a href="/#features" className="transition-colors hover:text-text">
                {t.nav.features}
              </a>
            </li>
            <li>
              <a href="/#hymnals" className="transition-colors hover:text-text">
                {t.nav.hymnals}
              </a>
            </li>
            <li>
              <a href="/studio" className="transition-colors hover:text-text">
                {t.nav.leaders}
              </a>
            </li>
            <li>
              <a href={LINKS.help} className="transition-colors hover:text-text">
                {t.nav.help}
              </a>
            </li>
          </ul>
        </nav>
      </div>
      <div className="flex items-center gap-3 sm:gap-5">
        <LangToggle lang={lang} setLang={setLang} t={t} />
        <a href={LINKS.signIn} className="text-[15px] font-semibold whitespace-nowrap text-text transition-colors hover:text-amber">
          {t.nav.signIn}
        </a>
        {/* Phones show the language switch instead; the CTA returns once both fit. */}
        <a href="/#download" className="btn btn-primary hidden min-[520px]:inline-flex">
          {t.nav.cta}
        </a>
      </div>
    </header>
  )
}

/* ---------- Hero ---------- */

function Hero({ t, lang }: { t: Copy; lang: Lang }) {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-x-clip">
      {/* The signature: a staff of shape notes flowing edge to edge, passing behind the phone. */}
      <ShapeStaff className="staff-in absolute inset-x-0 bottom-0 h-[190px] w-full lg:bottom-4 lg:h-[300px]" />
      <div className="wrap relative grid items-start gap-12 pt-8 pb-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-16 lg:pt-14 lg:pb-16">
        <div className="flex flex-col items-start gap-6 lg:pt-10">
          <h1 id="hero-title" className="rise text-(length:--text-hero) text-text">
            <span className="block">{t.hero.titleLead}</span>
            <span className="block">{t.hero.titleAccent}</span>
          </h1>
          <p style={{ '--i': 1 } as CSSProperties} className="rise lead lg:text-[21px]">
            {t.hero.lead}
          </p>
          <div style={{ '--i': 2 } as CSSProperties} className="rise flex flex-wrap items-center gap-3">
            <StoreButtons t={t} />
            <a href={LINKS.webApp} className="btn btn-quiet">
              {t.web.open}
            </a>
          </div>
          <p style={{ '--i': 3 } as CSSProperties} className="rise text-[14px] text-muted">
            {t.hero.note}
          </p>
        </div>
        <div style={{ '--i': 2 } as CSSProperties} className="rise mx-auto w-full max-w-[280px] lg:max-w-none">
          <Phone src={`/img/phone-practice-${lang}.webp`} alt={t.practice.alt} eager />
        </div>
      </div>
    </section>
  )
}

/* ---------- The path of a hymn ---------- */

// Shape-note heads, one per stop: triangle, diamond, square, round.
const HEADS = ['M0,20 L12,1 L24,20 Z', 'M12,0 L24,11 L12,22 L0,11 Z', 'M0,2 H24 V20 H0 Z', 'M12,2 a12.5,9 0 1,0 0.01,0 Z']

/** How many stops are lit: they light up one by one as the row scrolls into view, and stay lit. */
function useLitStops(count: number) {
  const ref = useRef<HTMLOListElement>(null)
  const [lit, setLit] = useState(() => (matchMedia('(prefers-reduced-motion: reduce)').matches ? count : 0))
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let frame = 0
    const update = () => {
      frame = 0
      const top = el.getBoundingClientRect().top
      const vh = window.innerHeight
      const progress = (vh * 0.92 - top) / (vh * 0.45)
      const n = Math.max(0, Math.min(count, Math.ceil(progress * count)))
      setLit((prev) => Math.max(prev, n))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [count])
  return { ref, lit }
}

function HymnPath({ t }: { t: Copy }) {
  const links = [
    { href: '#composers', label: t.path.composersLink },
    { href: LINKS.studioHowItWorks, label: t.studio.how },
    null,
    { href: '#download', label: t.nav.cta },
  ]
  const { ref, lit } = useLitStops(t.path.steps.length)
  return (
    <section aria-labelledby="path-title" className="wrap pt-20 lg:pt-24">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
        <h2 id="path-title" className="text-text lg:shrink-0 lg:text-[52px]">
          {t.features.title}
        </h2>
        <p className="lead lg:max-w-[528px] lg:text-[21px]">{t.features.body}</p>
      </div>
      <ol ref={ref} aria-label={t.path.label} className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:mt-14 lg:grid-cols-4">
        {t.path.steps.map((s, i) => (
          <li key={s.who} data-lit={i < lit} className="stop flex flex-col gap-5">
            {/* One line runs through every stop; each note head sits on it, above its card. */}
            <span aria-hidden="true" className="relative flex h-7 items-center justify-center">
              <span className={`absolute top-1/2 h-px bg-line ${i === 0 ? 'left-0' : '-left-4'} ${i === t.path.steps.length - 1 ? 'right-0' : '-right-4'}`} />
              <svg viewBox="0 0 24 22" width="24" height="22" fill="currentColor" className="relative">
                <path d={HEADS[i]} />
              </svg>
            </span>
            <div className="flex flex-1 flex-col gap-3 rounded-[20px] bg-surface p-7">
              <p className={`text-[14px] font-medium ${i === t.path.steps.length - 1 ? 'text-cyan' : 'text-muted'}`}>{s.who}</p>
              <h3 className="text-[25px] leading-[30px] text-text">{s.what}</h3>
              <p className="text-[16px] leading-[25px] text-muted">{s.body}</p>
              {links[i] && (
                <a href={links[i].href} className="link self-start text-[15px] font-semibold text-text">
                  {links[i].label}
                </a>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

/* ---------- Features: one phone, five screens ---------- */

// The phone renders are cropped to the phone body, so the rounded corners are drawn here.
const PHONE_RADIUS = '10.3% / 4.76%'

function Phone({ src, alt, on, eager }: { src: string; alt: string; on?: boolean; eager?: boolean }) {
  return (
    <img
      src={src}
      alt={alt}
      width={537}
      height={1166}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      data-on={on}
      aria-hidden={on === false ? true : undefined}
      className="screen h-auto w-full"
      style={{ borderRadius: PHONE_RADIUS }}
    />
  )
}

type Fact = { title?: string; body: string }

function Facts({ items }: { items: Fact[] }) {
  return (
    <ul className="border-b border-line">
      {items.map((f) => (
        <li key={f.body} className="border-t border-line py-3.5 text-[16px] leading-[24px] text-text">
          {f.title && <span className="font-bold">{f.title}. </span>}
          <span className={f.title ? 'text-muted' : 'font-medium'}>{f.body}</span>
        </li>
      ))}
    </ul>
  )
}

function Switcher({ t, lang }: { t: Copy; lang: Lang }) {
  const f = t.features.items
  const plain = (items: string[]): Fact[] => items.map((body) => ({ body }))
  const tabs = [
    { shot: 'lyrics', alt: t.hero.phonesAlt.lyrics, title: f[0].title + '.', body: f[0].body, facts: [f[3], f[1]] as Fact[] },
    { shot: 'queue', alt: t.listen.alt, title: t.listen.title, body: t.listen.body, facts: plain(t.listen.bullets) },
    { shot: 'practice', alt: t.practice.alt, title: t.practice.title, body: t.practice.body, facts: plain(t.practice.bullets) },
    { shot: 'hymns', alt: t.hero.phonesAlt.list, title: f[4].title + '.', body: f[4].body, facts: plain(t.hymnals.bullets.slice(1, 3)) },
    { shot: 'playlists', alt: t.switcher.listsAlt, title: f[5].title + '.', body: f[5].body, facts: [] as Fact[] },
  ]
  const [active, setActive] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (active + step + tabs.length) % tabs.length
    setActive(next)
    tabRefs.current[next]?.focus()
  }
  const tab = tabs[active]
  // Where each phone stands on the stage: the open one in front, the next one waiting behind it on
  // the right, the rest out of sight. Offsets wrap, so the last screen is followed by the first.
  const place = (i: number): CSSProperties => {
    const n = tabs.length
    let off = (((i - active) % n) + n) % n
    if (off > n / 2) off -= n
    if (off === 0) return { transform: 'none', opacity: 1, zIndex: 3 }
    if (off === 1) return { transform: 'translate(82%, 6.5%) scale(0.843)', opacity: 0.45, zIndex: 2 }
    if (off === -1) return { transform: 'translate(-45%, 6.5%) scale(0.843)', opacity: 0, zIndex: 1 }
    return { transform: `translate(${off > 0 ? 150 : -90}%, 6.5%) scale(0.8)`, opacity: 0, zIndex: 0 }
  }
  return (
    <section
      id="features"
      aria-label={t.switcher.label}
      className="wrap grid items-center gap-12 pt-24 lg:grid-cols-[minmax(0,528px)_minmax(0,1fr)] lg:gap-16 lg:pt-36"
    >
      <div className="flex min-w-0 flex-col items-start gap-7">
        <div
          role="tablist"
          aria-label={t.switcher.label}
          onKeyDown={onKey}
          className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-surface p-[5px]"
        >
          {t.switcher.tabs.map((label, i) => (
            <button
              key={label}
              ref={(el) => {
                tabRefs.current[i] = el
              }}
              type="button"
              role="tab"
              id={`feature-tab-${i}`}
              aria-selected={i === active}
              aria-controls="feature-panel"
              tabIndex={i === active ? 0 : -1}
              onClick={() => setActive(i)}
              className={`rounded-full px-[18px] py-2.5 text-[15px] whitespace-nowrap transition-colors active:scale-[0.97] ${
                i === active ? 'bg-amber font-bold text-ink' : 'font-medium text-text hover:bg-surface2'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div id="feature-panel" role="tabpanel" aria-labelledby={`feature-tab-${active}`} className="flex w-full flex-col gap-7 lg:min-h-[500px]">
          <h2 className="text-text lg:text-[52px]">{tab.title}</h2>
          <p className="lead">{tab.body}</p>
          {tab.facts.length > 0 && <Facts items={tab.facts} />}
        </div>
      </div>
      <div className="relative aspect-[100/145] w-full overflow-hidden lg:aspect-[100/127]">
        {tabs.map((s, i) => {
          const next = i === (active + 1) % tabs.length
          return (
            <div
              key={s.shot}
              className={`carousel-phone absolute top-[2%] left-[5%] w-[64%] lg:left-[8%] lg:w-[56%] ${next ? 'cursor-pointer' : ''}`}
              style={place(i)}
              onClick={next ? () => setActive(i) : undefined}
            >
              <Phone src={`/img/phone-${s.shot}-${lang}.webp`} alt={s.alt} on={i === active} eager={i === 0} />
            </div>
          )
        })}
      </div>
    </section>
  )
}

/* ---------- Hymnals ---------- */

function Hymnals({ t }: { t: Copy }) {
  return (
    <section id="hymnals" aria-labelledby="hymnals-title" className="wrap grid gap-10 pt-24 lg:grid-cols-12 lg:gap-8 lg:pt-36">
      <div className="flex flex-col gap-5 lg:col-span-5">
        <h2 id="hymnals-title" className="text-text">
          {t.hymnals.title}
        </h2>
        <p className="lead">{t.hymnals.body}</p>
      </div>
      <ol className="border-b border-line lg:col-span-6 lg:col-start-7">
        {t.hymnals.bullets.map((b, i) => (
          <li key={b} className="flex items-baseline gap-5 border-t border-line py-5">
            <span className="w-6 text-[15px] font-semibold text-amber tabular-nums">{i + 1}</span>
            <span className="text-[19px] leading-[27px] font-semibold text-text">{b}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/* ---------- Composers ---------- */

function ComposerCard({ t }: { t: Copy }) {
  const c = t.composers.card
  return (
    <div
      role="img"
      aria-label={t.composers.graphicLabel}
      className="screen mx-auto flex w-full max-w-[440px] flex-col gap-6 rounded-[28px] bg-surface p-6 lg:p-8"
    >
      <div aria-hidden="true" className="flex items-center gap-4">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-surface2">
          <Icon name="mic" size={26} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[20px] font-bold text-text">{c.name}</span>
          <span className="truncate text-[14px] text-muted">{c.handle}</span>
        </span>
        <span className="ml-auto rounded-full bg-surface2 px-3 py-1 text-[13px] font-semibold text-amber">{c.role}</span>
      </div>
      <div aria-hidden="true" className="flex gap-6 border-b border-line text-[15px] font-semibold">
        <span className="border-b-2 border-amber pb-2.5 text-text">{c.hymns}</span>
        <span className="pb-2.5 text-muted">{c.hymnals}</span>
      </div>
      <ul aria-hidden="true" className="flex flex-col gap-3">
        {['w-2/3', 'w-1/2', 'w-3/5'].map((w) => (
          <li key={w} className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface2">
              <Icon name="file-music" size={20} />
            </span>
            <span className="flex flex-1 flex-col gap-2">
              <span className={`h-2 rounded-full bg-pill ${w}`} />
              <span className="h-2 w-1/4 rounded-full bg-line" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Composers({ t }: { t: Copy }) {
  return (
    <section
      id="composers"
      aria-labelledby="composers-title"
      className="wrap grid items-center gap-12 pt-24 lg:grid-cols-12 lg:gap-8 lg:pt-36"
    >
      <div className="lg:col-span-5">
        <ComposerCard t={t} />
      </div>
      <div className="flex flex-col gap-5 lg:col-span-6 lg:col-start-7">
        <h2 id="composers-title" className="text-text">
          {t.composers.title}
        </h2>
        <p className="lead">{t.composers.body}</p>
        <Facts items={t.composers.bullets.map((body) => ({ body }))} />
      </div>
    </section>
  )
}

/* ---------- Hymn Studio ---------- */

function Studio({ t }: { t: Copy }) {
  const [active, setActive] = useState(0)
  return (
    <section id="studio" aria-labelledby="studio-title" className="mt-24 bg-surface lg:mt-36">
      <div className="wrap py-20 lg:py-28">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-16">
          <h2 id="studio-title" className="max-w-[17em] text-text">
            {t.studio.title}
          </h2>
          <div className="flex shrink-0 flex-col gap-3 lg:items-end">
            <div className="flex flex-wrap gap-3">
              <a href={LINKS.studioDownload} className="btn btn-primary">
                {t.studio.download}
              </a>
              <a href={LINKS.studioHowItWorks} className="btn btn-quiet">
                {t.studio.how}
              </a>
            </div>
            <p className="text-[14px] text-muted">{t.studio.platforms}</p>
          </div>
        </div>
        <p className="lead mt-6">{t.studio.body}</p>
        <div className="swap mt-12 lg:mt-16">
          {t.studio.shots.map((s, i) => (
            <img
              key={s.img}
              src={s.img}
              alt={s.alt}
              width={1276}
              height={787}
              loading="lazy"
              decoding="async"
              data-on={i === active}
              aria-hidden={i === active ? undefined : true}
              className="screen h-auto w-full rounded-[10px]"
            />
          ))}
        </div>
        <ol aria-label={t.studio.stepsLabel} className="mt-8 grid gap-x-8 gap-y-2 md:grid-cols-3">
          {t.studio.shots.map((s, i) => (
            <li key={s.img}>
              <button
                type="button"
                aria-pressed={i === active}
                onClick={() => setActive(i)}
                className={`flex w-full flex-col gap-2 border-t-2 py-4 text-left transition-colors ${
                  i === active ? 'border-cyan' : 'border-line hover:border-pill'
                }`}
              >
                <span className="text-[19px] leading-[26px] font-bold text-text">{s.title}</span>
                <span className={`text-[15px] leading-[23px] text-muted ${i === active ? '' : 'max-md:hidden'}`}>{s.body}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

/* ---------- Close + footer ---------- */

function Close({ t, lang }: { t: Copy; lang: Lang }) {
  return (
    <section id="download" aria-labelledby="cta-title" className="wrap grid gap-12 pt-24 lg:grid-cols-12 lg:gap-8 lg:pt-36">
      <div className="flex flex-col gap-6 lg:col-span-7 lg:pb-32">
        <h2 id="cta-title" className="max-w-[12em] text-(length:--text-display-s) text-text">
          {t.cta.title}
        </h2>
        <p className="lead">{t.cta.body}</p>
        <StoreButtons t={t} />
        <p className="text-[15px] text-muted">
          {t.web.note}{' '}
          <a href={LINKS.webApp} className="link font-semibold text-text">
            {t.web.open}
          </a>
        </p>
      </div>
      {/* The phone stands on the footer: its lower half is cut by the fold. */}
      <div className="mx-auto h-[380px] w-full max-w-[300px] overflow-hidden lg:col-span-4 lg:col-start-9 lg:h-auto lg:max-w-none lg:self-stretch">
        <Phone src={`/img/phone-hymns-${lang}.webp`} alt={t.cta.phoneAlt} />
      </div>
    </section>
  )
}

function Footer({ t, lang, setLang }: { t: Copy; lang: Lang; setLang: (l: Lang) => void }) {
  const other: Lang = lang === 'es' ? 'en' : 'es'
  return (
    <footer className="bg-ink">
      <div className="wrap flex flex-col gap-8 pt-12 pb-14">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <Logo size="footer" />
          <nav aria-label={t.footer.label}>
            <ul className="flex flex-wrap gap-x-7 gap-y-2 text-[15px] font-medium text-muted">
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
            </ul>
          </nav>
        </div>
        <p className="border-t border-line pt-6 text-[14px] leading-[22px] text-muted">{t.footer.colophon}</p>
      </div>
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

  // Hymn Studio's page fades into the Studio app's neutral palette (see .theme-studio in index.css).
  useEffect(() => {
    if (page !== 'studio') return
    const root = document.documentElement
    const meta = document.querySelector('meta[name="theme-color"]')
    // Let the page paint in Exalto's colours first, then transition.
    const id = window.setTimeout(() => root.classList.add('theme-studio'), 150)
    meta?.setAttribute('content', '#0a0a0a')
    return () => {
      window.clearTimeout(id)
      root.classList.remove('theme-studio')
      meta?.setAttribute('content', '#1a120a')
    }
  }, [page])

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
        className="sr-only z-50 rounded-full bg-text px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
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
        {page === null && <Landing t={t} lang={lang} />}
      </main>
      <Footer t={t} lang={lang} setLang={setLang} />
    </div>
  )
}

function Landing({ t, lang }: { t: Copy; lang: Lang }) {
  return (
    <>
      <Hero t={t} lang={lang} />
      <HymnPath t={t} />
      <Switcher t={t} lang={lang} />
      <Hymnals t={t} />
      <Composers t={t} />
      <Studio t={t} />
      <Close t={t} lang={lang} />
    </>
  )
}
