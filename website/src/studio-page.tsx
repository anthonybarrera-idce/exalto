import { useState } from 'react'
import type { Lang } from './i18n.ts'
import { LINKS } from './i18n.ts'
import { SOON, Soon, useFeatures } from './features.tsx'
import { Deco, SectionHead, Stage, TwoLines, ULink, i, useReveal, type StageNote } from './ui.tsx'

type Step = { img: string; eyebrow: string; title: string; body: string; bullets: string[]; alt: string }
type Card = { icon: string; title: string; body: string }


type StudioCopy = {
  title: string
  eyebrow: string
  lead: string
  accent: string
  body: string
  heroLead: string
  download: string
  access: string
  platforms: string
  heroAlt: string
  stepsTitle: string
  steps: Step[]
  filesTitle: string
  filesBody: string
  files: Card[]
  infoTitle: string
  info: Card[]
  ctaTitle: string
  ctaBody: string
  ctaButton: string
  c: {
    label: string
    aside: string[]
    tag: [string, string]
    s1: [string, string]
    stepOf: (n: number, of: number) => string
    s2: [string, string]
    filesLines: [string, string]
    s3: [string, string]
    closeLabel: string
    closeLines: [string, string]
  }
}

export const STUDIO_COPY: Record<Lang, StudioCopy> = {
  es: {
    title: 'Hymn Studio',
    eyebrow: 'PARA MÚSICOS',
    lead: 'De las diapositivas del culto ',
    accent: 'a un himno listo para cantar.',
    body: 'Exalto Hymn Studio es la app de escritorio del equipo de música. Lee las diapositivas o el PDF de un himno y crea la partitura para piano, la letra y el audio de práctica para cada voz. Tú revisas cada paso y, cuando está listo, lo envías a Exalto para que toda la iglesia lo cante.',
    heroLead: 'La app de escritorio del equipo de música lee el himno y crea la partitura, la letra y el audio de cada voz.',
    download: 'Descargar Hymn Studio',
    access: 'Pedir acceso de editor',
    platforms: 'Para Mac y Windows, en español y en inglés.',
    heroAlt: 'La pantalla de inicio de Hymn Studio, con los himnos recientes y el estado del convertidor.',
    stepsTitle: 'Cómo funciona',
    steps: [
      {
        img: '/img/studio-import.webp',
        eyebrow: 'PASO 1',
        title: 'Importa las diapositivas',
        body: 'Arrastra archivos .pptx o PDF, o pega un enlace de Google Slides o Drive. Cada diapositiva es una página escaneada del himno.',
        bullets: [
          'Convierte varias presentaciones a la vez',
          'Elige el himnario y el tempo antes de empezar',
          'Sigue el progreso de cada una en la cola',
        ],
        alt: 'Hymn Studio en la pantalla Importar, con varias presentaciones en la cola.',
      },
      {
        img: '/img/studio-review.webp',
        eyebrow: 'PASO 2',
        title: 'Revisa la partitura',
        body: 'Hymn Studio lee las notas escaneadas y te muestra lo que encontró: tonalidad, compás, voces y cada compás revisado.',
        bullets: [
          'Marca con «Por revisar» las notas que no tiene claras',
          'Corriges con un clic y la marca desaparece',
          'Un asistente sugiere arreglos que tú aceptas o rechazas',
        ],
        alt: 'Hymn Studio revisando una partitura, con una nota marcada para confirmar.',
      },
      {
        img: '/img/studio-lyrics.webp',
        eyebrow: 'PASO 3',
        title: 'Corrige la letra',
        body: 'La letra se lee de las diapositivas y un revisor con IA corrige la ortografía y los acentos. Cada cambio queda a la vista para que lo aceptes o lo deshagas.',
        bullets: [
          'Ortografía y acentos en español',
          'Cada corrección se puede deshacer',
          'Las sílabas se colocan sobre sus notas',
        ],
        alt: 'Hymn Studio en la pantalla Letra, con las correcciones de ortografía a un lado.',
      },
      {
        img: '/img/studio-practice.webp',
        eyebrow: 'PASO 4',
        title: 'Escucha cada voz',
        body: 'Un piano integrado toca las cuatro voces juntas o una a la vez, para que confirmes que el himno suena bien antes de publicarlo.',
        bullets: [
          'Soprano, contralto, tenor y bajo',
          'Mezclas rápidas para ensayar una voz',
          'Cambia el tempo',
        ],
        alt: 'Hymn Studio en la pantalla Practicar, con controles para cada voz.',
      },
      {
        img: '/img/studio-export.webp',
        eyebrow: 'PASO 5',
        title: 'Envíalo a Exalto',
        body: 'Guarda los archivos o envía el himno a Exalto como borrador. Un editor lo revisa antes de que aparezca en la app.',
        bullets: [
          'Elige el himnario, el número y el autor',
          'Se envía como borrador para revisión',
          'Guarda también todos los archivos en tu computadora',
        ],
        alt: 'Hymn Studio en la pantalla Exportar, con los archivos y el envío a Exalto.',
      },
    ],
    filesTitle: 'Lo que obtienes de cada himno',
    filesBody: 'Además de publicarlo en Exalto, puedes guardar estos archivos para el equipo de música.',
    files: [
      { icon: 'file-music', title: 'Partitura MusicXML', body: 'Se abre en MuseScore, Finale y Sibelius.' },
      { icon: 'presentation', title: 'Archivo MIDI', body: 'El piano del himno para cualquier reproductor.' },
      { icon: 'headphones', title: 'Audio de práctica', body: 'Un archivo .m4a con todas las voces y uno por cada voz.' },
      { icon: 'book-open', title: 'Letra lista', body: 'Corregida y lista para el editor de Exalto.' },
    ],
    infoTitle: 'Bueno saber',
    info: [
      {
        icon: 'check',
        title: 'Convierte sin conexión',
        body: 'La conversión se hace en tu computadora. El asistente y el revisor de ortografía necesitan internet. Solo se envía a Exalto lo que decides subir.',
      },
      {
        icon: 'users',
        title: 'Para editores y compositores',
        body: 'Inicias sesión con tu cuenta de Google. Los editores suben a los himnarios de la iglesia y los compositores, a sus propios himnarios.',
      },
      {
        icon: 'search',
        title: 'Nada se publica sin revisión',
        body: 'Los himnos llegan como borradores y un editor los aprueba antes de que la iglesia los vea.',
      },
    ],
    ctaTitle: '¿Eres músico en tu iglesia?',
    ctaBody: 'Escríbenos para recibir Hymn Studio y tu acceso. Si eres compositor, pide el acceso de compositor desde la app Exalto.',
    ctaButton: 'Contáctanos',
    c: {
      label: 'Para músicos.',
      aside: ['Para Mac y Windows.', 'En español y en inglés.'],
      tag: ['De las diapositivas del culto.', 'A un himno listo para cantar.'],
      s1: ['01 / Cómo funciona', 'Cinco pasos.'],
      stepOf: (n, of) => `Paso ${n} de ${of}.`,
      s2: ['02 / Los archivos', 'Para el equipo de música.'],
      filesLines: ['Lo que obtienes', 'de cada himno.'],
      s3: ['03 / Bueno saber', 'Antes de empezar.'],
      closeLabel: 'Pide tu acceso.',
      closeLines: ['¿Eres músico en tu iglesia?', 'Escríbenos.'],
    },
  },
  en: {
    title: 'Hymn Studio',
    eyebrow: 'FOR MUSIC LEADERS',
    lead: 'From the slides on Sunday ',
    accent: 'to a hymn ready to sing.',
    body: 'Exalto Hymn Studio is the music team’s desktop app. It reads a hymn’s slides or PDF and builds the piano score, the lyrics and practice audio for each voice. You check every step and, when it’s ready, send it to Exalto for the whole church to sing.',
    heroLead: 'The music team’s desktop app reads the hymn and builds the score, the lyrics and audio for each voice.',
    download: 'Download Hymn Studio',
    access: 'Request editor access',
    platforms: 'For Mac and Windows, in Spanish and English.',
    heroAlt: 'The Hymn Studio home screen, with recent hymns and the converter status.',
    stepsTitle: 'How it works',
    steps: [
      {
        img: '/img/studio-import.webp',
        eyebrow: 'STEP 1',
        title: 'Import the slides',
        body: 'Drop in .pptx or PDF files, or paste a Google Slides or Drive link. Each slide is one scanned page of the hymn.',
        bullets: [
          'Convert several decks at once',
          'Pick the hymnal and tempo before you start',
          'Follow each deck’s progress in the queue',
        ],
        alt: 'Hymn Studio on the Import screen, with several slide decks in the queue.',
      },
      {
        img: '/img/studio-review.webp',
        eyebrow: 'STEP 2',
        title: 'Check the score',
        body: 'Hymn Studio reads the scanned notes and shows what it found: key, time signature, voices and every measure checked.',
        bullets: [
          'Marks the notes it isn’t sure about with “Needs a look”',
          'Fix them with one click and the flag clears',
          'An assistant suggests fixes you accept or reject',
        ],
        alt: 'Hymn Studio reviewing a score, with one note flagged to confirm.',
      },
      {
        img: '/img/studio-lyrics.webp',
        eyebrow: 'STEP 3',
        title: 'Correct the lyrics',
        body: 'The lyrics are read from the slides and an AI checker fixes their spelling and accents. Every change is shown so you can accept or undo it.',
        bullets: [
          'Spanish spelling and accents',
          'Every correction can be undone',
          'Syllables are placed on their notes',
        ],
        alt: 'Hymn Studio on the Lyrics screen, with spelling corrections listed beside the text.',
      },
      {
        img: '/img/studio-practice.webp',
        eyebrow: 'STEP 4',
        title: 'Hear every voice',
        body: 'A built-in piano plays all four voices together or one at a time, so you can confirm the hymn sounds right before it’s published.',
        bullets: ['Soprano, alto, tenor and bass', 'Quick mixes for practicing one part', 'Change the tempo'],
        alt: 'Hymn Studio on the Practice screen, with controls for each voice.',
      },
      {
        img: '/img/studio-export.webp',
        eyebrow: 'STEP 5',
        title: 'Send it to Exalto',
        body: 'Save the files, or send the hymn to Exalto as a draft. An editor reviews it before it appears in the app.',
        bullets: [
          'Choose the hymnal, number and author',
          'Sent as a draft for review',
          'Save every file to your computer too',
        ],
        alt: 'Hymn Studio on the Export screen, with the files and sending to Exalto.',
      },
    ],
    filesTitle: 'What you get for each hymn',
    filesBody: 'Besides publishing it in Exalto, you can save these files for the music team.',
    files: [
      { icon: 'file-music', title: 'MusicXML score', body: 'Opens in MuseScore, Finale and Sibelius.' },
      { icon: 'presentation', title: 'MIDI file', body: 'The hymn’s piano for any player.' },
      { icon: 'headphones', title: 'Practice audio', body: 'An .m4a with all voices, plus one for each voice.' },
      { icon: 'book-open', title: 'Ready lyrics', body: 'Corrected and ready for the Exalto editor.' },
    ],
    infoTitle: 'Good to know',
    info: [
      {
        icon: 'check',
        title: 'Converts offline',
        body: 'Conversion happens on your computer. Only what you choose to upload is sent to Exalto.',
      },
      {
        icon: 'users',
        title: 'For editors and composers',
        body: 'You sign in with your Google account. Editors upload to the church’s hymnals, and composers to their own.',
      },
      {
        icon: 'search',
        title: 'Nothing goes live unreviewed',
        body: 'Hymns arrive as drafts, and an editor approves them before the church sees them.',
      },
    ],
    ctaTitle: 'Are you a music leader in your church?',
    ctaBody: 'Write to us to get Hymn Studio and your access. Composers can request composer access in the Exalto app.',
    ctaButton: 'Contact us',
    c: {
      label: 'For music leaders.',
      aside: ['For Mac and Windows.', 'In Spanish and English.'],
      tag: ['From the slides on Sunday.', 'To a hymn ready to sing.'],
      s1: ['01 / How it works', 'Five steps.'],
      stepOf: (n, of) => `Step ${n} of ${of}.`,
      s2: ['02 / The files', 'For the music team.'],
      filesLines: ['What you get', 'for each hymn.'],
      s3: ['03 / Good to know', 'Before you start.'],
      closeLabel: 'Request your access.',
      closeLines: ['Are you a music leader in your church?', 'Write to us.'],
    },
  },
}

const LETTERS = 'STUDIO'.split('')

// The notes behind the window, as on the home page's hero (see `StageNote` in ui.tsx).
const NOTES: StageNote[] = [
  { head: 'oval', left: 12, top: 20, size: 9, tone: 'text-tint-peach' },
  { head: 'triangle', left: 17, top: 48, size: 7, tone: 'text-tint-teal' },
  { head: 'square', left: 73, top: 6, size: 6, tone: 'text-tint-orange' },
  { head: 'diamond', left: 78, top: 44, size: 8.3, tone: 'text-tint-sky' },
]

export function StudioPage({ lang }: { lang: Lang }) {
  const t = STUDIO_COPY[lang]
  const [active, setActive] = useState(0)
  const root = useReveal<HTMLDivElement>()
  // Until the "Composers" feature is on (see features.tsx) Studio is coming soon: the page still shows how it
  // works, without the download, access and contact actions.
  const { composers: open } = useFeatures()
  return (
    <div ref={root}>
      {/* Hero: the app window with the STUDIO wordmark across it. */}
      <section aria-labelledby="page-title" data-reveal className="relative">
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
        <Stage notes={NOTES} className="stage-wide mt-6 lg:mt-0">
          <div className="stage-win">
            {/* A light window on the light theme and a dark one on the dark theme, so the wordmark reads on both. */}
            <img src="/img/studio-import.webp" alt="" width={1276} height={787} fetchPriority="high" className="only-light" />
            <img src="/img/studio-home.webp" alt="" width={1276} height={787} className="only-dark" />
          </div>
          <div className="word">
            {LETTERS.map((ch, n) => (
              <span key={n} style={i(n)}>
                {ch}
              </span>
            ))}
          </div>
        </Stage>
        <div className="wrap grid gap-8 pt-10 pb-6 lg:grid-cols-12 lg:items-end lg:pt-4">
          <h1 id="page-title" className="text-[clamp(2rem,2.6vw+1rem,3.25rem)] text-text lg:col-span-7">
            <TwoLines lines={t.c.tag} />
          </h1>
          <div className="flex flex-col items-start gap-6 lg:col-span-5 lg:col-start-8">
            <p className="fade max-w-[340px] text-[16px] leading-[25px] text-text" style={i(2)}>
              {t.heroLead}
            </p>
            {open ? (
              <div className="fade flex flex-wrap gap-x-9 gap-y-5" style={i(3)}>
                <ULink href={LINKS.studioDownload} down>
                  {t.download}
                </ULink>
                <ULink href="/contact">{t.access}</ULink>
              </div>
            ) : (
              <div className="fade flex max-w-[340px] flex-col gap-3" style={i(3)}>
                <Soon lang={lang} />
                <p className="text-[14px] leading-[22px] text-muted">{SOON[lang].studio}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 01 · How it works: five steps beside the screen for the open step. */}
      <section aria-labelledby="studio-steps" data-reveal className="wrap pt-24 lg:pt-36">
        <SectionHead left={t.c.s1[0]} right={t.c.s1[1]} />
        <div className="grid gap-12 pt-12 lg:grid-cols-12 lg:gap-8 lg:pt-20">
          <div className="flex flex-col lg:col-span-5 lg:pt-6">
            <h2 id="studio-steps" className="max-w-[6em] text-text">
              <span className="line">
                <span>{t.stepsTitle}.</span>
              </span>
            </h2>
            <ol className="fade mt-10 border-b border-line" style={i(1)}>
              {t.steps.map((s, n) => {
                const open = n === active
                return (
                  <li key={s.img} className="border-t border-line">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`studio-step-${n}`}
                      onClick={() => setActive(n)}
                      className="group flex w-full items-baseline gap-5 py-5 text-left"
                    >
                      <span className="w-5 text-[11px] font-medium text-muted tabular-nums">0{n + 1}</span>
                      <span className="flex-1 text-[21px] leading-[28px] font-medium tracking-[-0.02em] text-text">{s.title}.</span>
                      <span
                        aria-hidden="true"
                        className={`text-[20px] leading-none transition-[transform,color] duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${open ? 'text-text' : 'text-muted'}`}
                      >
                        ↗
                      </span>
                    </button>
                    <div id={`studio-step-${n}`} className="fold" data-open={open}>
                      <div>
                        <div className="flex max-w-[420px] flex-col gap-3 pb-6 pl-10">
                          <p className="text-[14px] leading-[22px] text-muted">{s.body}</p>
                          <ul className="flex flex-col gap-1.5 text-[14px] leading-[22px] font-medium text-text">
                            {s.bullets.map((b) => (
                              <li key={b}>{b}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          </div>
          <div className="open relative self-start overflow-hidden bg-surface lg:sticky lg:top-8 lg:col-span-7">
            <Deco head="oval" className="-top-[42%] right-[-8%] w-[46%] rotate-180 text-tint-amber" />
            <div className="settle relative px-[7%] pt-[12%] pb-[16%]">
              <div className="reel">
                {t.steps.map((s, n) => (
                  <img
                    key={s.img}
                    src={s.img}
                    alt={s.alt}
                    width={1276}
                    height={787}
                    loading="lazy"
                    decoding="async"
                    data-pos={n === active ? 'on' : n < active ? 'before' : 'after'}
                    aria-hidden={n === active ? undefined : true}
                    className="screen h-auto w-full rounded-[8px]"
                  />
                ))}
              </div>
            </div>
            <p className="label absolute bottom-5 left-6 text-text">{t.c.stepOf(active + 1, t.steps.length)}</p>
          </div>
        </div>
      </section>

      {/* 02 · The files */}
      <section aria-labelledby="studio-files" data-reveal className="wrap pt-24 lg:pt-36">
        <SectionHead left={t.c.s2[0]} right={t.c.s2[1]} />
        <div className="grid gap-12 pt-12 lg:grid-cols-12 lg:gap-8 lg:pt-20">
          <div className="lg:col-span-5">
            <h2 id="studio-files" className="text-text">
              <TwoLines lines={t.c.filesLines} />
            </h2>
            <p className="lead fade pt-6" style={i(2)}>
              {t.filesBody}
            </p>
          </div>
          <dl className="fade border-b border-line lg:col-span-6 lg:col-start-7" style={i(2)}>
            {t.files.map((f, n) => (
              <div key={f.title} className="flex flex-col gap-1 border-t border-line py-6 sm:flex-row sm:items-baseline sm:gap-5">
                <span aria-hidden="true" className="w-5 text-[11px] font-medium text-muted tabular-nums">
                  0{n + 1}
                </span>
                <dt className="text-[21px] leading-[28px] font-medium tracking-[-0.02em] text-text sm:w-[42%] sm:shrink-0">{f.title}</dt>
                <dd className="text-[14px] leading-[22px] text-muted">{f.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 03 · Good to know */}
      <section aria-labelledby="studio-info" data-reveal className="wrap pt-24 lg:pt-36">
        <SectionHead left={t.c.s3[0]} right={t.c.s3[1]} />
        <h2 id="studio-info" className="sr-only">
          {t.infoTitle}
        </h2>
        <ul className="grid gap-12 pt-12 md:grid-cols-3 md:gap-10 lg:pt-20">
          {t.info.map((f, n) => (
            <li key={f.title} className="fade flex flex-col gap-4" style={i(n)}>
              <span aria-hidden="true" className="text-[11px] font-medium text-muted tabular-nums">
                0{n + 1}
              </span>
              <h3 className="max-w-[12em] text-[28px] leading-[32px] tracking-[-0.03em] text-text">{f.title}.</h3>
              <p className="max-w-[340px] text-[15px] leading-[24px] text-muted">{f.body}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Contact band */}
      <section aria-labelledby="studio-cta" data-reveal className="relative mt-24 overflow-hidden bg-surface lg:mt-36">
        <Deco head="triangle" className="right-[-4%] bottom-[-22%] w-[28%] text-tint-amber max-lg:hidden" />
        <Deco head="oval" className="top-[-34%] left-[56%] w-[10%] rotate-180 text-tint-cyan max-lg:hidden" speed={-0.05} />
        <div className="wrap relative flex flex-col items-start py-20 lg:py-28">
          {open ? (
            <>
              <p className="label fade font-bold text-text">{t.c.closeLabel}</p>
              <h2 id="studio-cta" className="pt-6 text-(length:--text-display-s) text-text">
                <TwoLines lines={t.c.closeLines} />
              </h2>
              <p className="lead fade pt-8" style={i(2)}>
                {t.ctaBody}
              </p>
              <span className="fade pt-8" style={i(3)}>
                <ULink href="/contact">{t.ctaButton}</ULink>
              </span>
            </>
          ) : (
            <>
              <h2 id="studio-cta" className="text-(length:--text-display-s) text-text">
                <span className="line">
                  <span>{SOON[lang].label}.</span>
                </span>
              </h2>
              <p className="lead fade pt-8" style={i(2)}>
                {SOON[lang].studio}
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
