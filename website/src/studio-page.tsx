import { useState, type CSSProperties } from 'react'
import type { Lang } from './i18n.ts'
import { LINKS } from './i18n.ts'
import { FlowingStaff } from './music.tsx'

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
  },
}

/** A desktop window screenshot, cropped to the window. */
function Shot({ src, alt, eager, on }: { src: string; alt: string; eager?: boolean; on?: boolean }) {
  return (
    <img
      src={src}
      alt={alt}
      width={1276}
      height={787}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      data-on={on}
      aria-hidden={on === false ? true : undefined}
      className="screen h-auto w-full rounded-[10px]"
    />
  )
}

export function StudioPage({ lang }: { lang: Lang }) {
  const c = STUDIO_COPY[lang]
  const [active, setActive] = useState(0)
  return (
    <>
      {/* Hero: the copy on the left, the Studio home screen running off the right edge. */}
      <section aria-labelledby="page-title" className="relative overflow-x-clip">
        <div className="wrap grid items-center gap-12 pt-8 lg:grid-cols-12 lg:gap-8 lg:pt-14">
          <div className="flex flex-col items-start gap-6 lg:col-span-5">
            <h1 id="page-title" className="rise text-(length:--text-display-s) text-text">
              {c.lead}
              {c.accent}
            </h1>
            <p style={{ '--i': 1 } as CSSProperties} className="rise lead">
              {c.heroLead}
            </p>
            <div style={{ '--i': 2 } as CSSProperties} className="rise flex flex-wrap gap-3">
              <a href={LINKS.studioDownload} className="btn btn-primary">
                {c.download}
              </a>
              <a href="/contact" className="btn btn-quiet">
                {c.access}
              </a>
            </div>
            <p style={{ '--i': 3 } as CSSProperties} className="rise text-[14px] text-muted">
              {c.platforms}
            </p>
          </div>
          <div style={{ '--i': 2 } as CSSProperties} className="rise lg:col-span-7 lg:w-[135%]">
            <Shot src="/img/studio-home.webp" alt={c.heroAlt} eager />
          </div>
        </div>
        <FlowingStaff id="studio-hero" mono wave className="mt-6 h-[120px] w-full lg:h-[160px]" opacity={0.25} />
      </section>

      {/* How it works: five steps beside one screen that follows the open step. */}
      <section aria-labelledby="studio-steps" className="wrap pt-16 lg:pt-24">
        <h2 id="studio-steps" className="text-text">
          {c.stepsTitle}
        </h2>
        <div className="mt-10 grid gap-10 lg:mt-14 lg:grid-cols-12 lg:gap-8">
          <ol className="border-b border-line lg:col-span-5">
            {c.steps.map((s, i) => {
              const open = i === active
              return (
                <li key={s.img} className="border-t border-line">
                  <h3>
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`studio-step-${i}`}
                      onClick={() => setActive(i)}
                      className={`flex w-full items-baseline gap-4 py-5 text-left transition-colors ${open ? 'text-text' : 'text-muted hover:text-text'}`}
                    >
                      <span className="w-6 text-[15px] font-semibold tabular-nums">{i + 1}</span>
                      <span>{s.title}</span>
                    </button>
                  </h3>
                  <div id={`studio-step-${i}`} hidden={!open} className="flex flex-col gap-4 pb-6 pl-10">
                    <p className="text-[16px] leading-[25px] text-muted">{s.body}</p>
                    <ul className="flex flex-col gap-2 text-[15px] leading-[23px] font-medium text-text">
                      {s.bullets.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                    <div className="pt-2 lg:hidden">
                      <Shot src={s.img} alt={s.alt} />
                    </div>
                  </div>
                </li>
              )
            })}
          </ol>
          <div className="hidden lg:col-span-7 lg:block">
            <div className="swap sticky top-8">
              {c.steps.map((s, i) => (
                <Shot key={s.img} src={s.img} alt={s.alt} on={i === active} />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Files */}
      <section aria-labelledby="studio-files" className="wrap grid gap-10 pt-24 lg:grid-cols-12 lg:gap-8 lg:pt-36">
        <div className="flex flex-col gap-5 lg:col-span-5">
          <h2 id="studio-files" className="text-text">
            {c.filesTitle}
          </h2>
          <p className="lead">{c.filesBody}</p>
        </div>
        <dl className="border-b border-line lg:col-span-6 lg:col-start-7">
          {c.files.map((f) => (
            <div key={f.title} className="flex flex-col gap-1 border-t border-line py-5 sm:flex-row sm:items-baseline sm:gap-6">
              <dt className="text-[19px] leading-[27px] font-semibold text-text sm:w-[45%] sm:shrink-0">{f.title}</dt>
              <dd className="text-[16px] leading-[24px] text-muted">{f.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Good to know */}
      <section aria-labelledby="studio-info" className="wrap pt-24 lg:pt-36">
        <h2 id="studio-info" className="text-text">
          {c.infoTitle}
        </h2>
        <ul className="mt-10 grid gap-5 md:grid-cols-3">
          {c.info.map((f) => (
            <li key={f.title} className="flex flex-col gap-3 rounded-[18px] border border-line bg-surface p-6 lg:p-7">
              <h3 className="text-text">{f.title}</h3>
              <p className="text-[16px] leading-[24px] text-muted">{f.body}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Contact band */}
      <section aria-labelledby="studio-cta" className="mt-24 bg-surface lg:mt-36">
        <div className="wrap flex flex-col gap-6 py-16 lg:flex-row lg:items-center lg:justify-between lg:gap-16 lg:py-20">
          <div className="flex flex-col gap-4">
            <h2 id="studio-cta" className="text-text">
              {c.ctaTitle}
            </h2>
            <p className="lead">{c.ctaBody}</p>
          </div>
          <a href="/contact" className="btn btn-primary shrink-0 self-start lg:self-center">
            {c.ctaButton}
          </a>
        </div>
      </section>
    </>
  )
}
