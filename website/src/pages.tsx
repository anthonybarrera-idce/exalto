import { useState, type FormEvent, type ReactNode } from 'react'
import type { Lang } from './i18n.ts'
import { Deco, SectionHead, TwoLines, ULink, i, useReveal } from './ui.tsx'

export const CONTACT_EMAIL = 'contact@exalto.app'

export type PageKey = 'privacy' | 'terms' | 'support' | 'contact' | 'studio'

export const PAGE_PATHS: Record<PageKey, string> = {
  privacy: '/privacy',
  terms: '/terms',
  support: '/support',
  contact: '/contact',
  studio: '/studio',
}

export function pageFromPath(path: string): PageKey | null {
  const clean = path.replace(/\/+$/, '') || '/'
  const hit = (Object.keys(PAGE_PATHS) as PageKey[]).find((k) => PAGE_PATHS[k] === clean)
  return hit ?? null
}

// Shown on the legal pages. Update it whenever the text changes.
const UPDATED = { es: '26 de noviembre de 2026', en: 'November 26, 2026' }

type Section = { h: string; p: ReactNode[] }

const Mail = () => (
  <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-cyan underline-offset-4 hover:underline">
    {CONTACT_EMAIL}
  </a>
)

/* ---------- Privacy ---------- */

const PRIVACY: Record<Lang, { title: string; intro: string; sections: Section[] }> = {
  es: {
    title: 'Política de privacidad',
    intro:
      'Exalto es un himnario digital creado por la Iglesia de Cristo en Elgin. Esta política explica qué información usan la app Exalto, la app de escritorio Exalto Hymn Studio y este sitio web, y para qué.',
    sections: [
      {
        h: 'La app Exalto',
        p: [
          'Puedes usar la app como invitado, sin crear una cuenta. No usamos publicidad ni herramientas de análisis o seguimiento.',
          'Como invitado, la app guarda en tu teléfono tus himnos favoritos, tus listas, el idioma que elijas y una copia de los himnos y himnarios que has cargado o descargado para usar sin conexión. Esa información se queda en tu dispositivo y no la recibimos.',
          'Para mostrar los himnos, la letra, las partituras y el audio, la app los descarga de nuestros servidores en Google Firebase. Como cualquier servicio en internet, Google procesa datos técnicos de esas conexiones (por ejemplo, tu dirección IP) para entregar el contenido.',
        ],
      },
      {
        h: 'Si creas una cuenta',
        p: [
          'La cuenta es opcional. Puedes entrar con Apple (en iPhone), con Google o con tu correo y una contraseña. El inicio de sesión lo maneja Firebase Authentication de Google; nunca vemos tu contraseña.',
          'Guardamos tu nombre, tu correo, tu foto de perfil si tu proveedor la comparte, el nombre de usuario (@) y la iglesia que elijas, tus himnos favoritos y tus listas, para que te acompañen en todos tus teléfonos.',
          'Tu nombre, tu nombre de usuario y tu iglesia pueden verlos otras personas en la app. Tu correo no se muestra.',
          'Si pides ser compositor, guardamos tu solicitud para que un administrador la revise. Los compositores tienen un perfil público con su nombre y sus himnos publicados.',
        ],
      },
      {
        h: 'Exalto Hymn Studio',
        p: [
          'Hymn Studio es para los músicos, editores y compositores de Exalto. Para subir himnos inicias sesión con tu cuenta de Google; usamos tu nombre y correo para identificarte y registrar quién subió o revisó cada himno.',
          'Las diapositivas y los archivos que conviertes se procesan en tu computadora. Solo se envían a Exalto los himnos que decides subir.',
          'El asistente de himnos y el revisor de ortografía son opcionales. Cuando los usas, la letra y las notas del himno que estás revisando se envían a Google Gemini o a Anthropic Claude, con la clave que tú guardas en Ajustes, para generar sugerencias. Esos servicios procesan el texto según sus propias políticas.',
        ],
      },
      {
        h: 'Este sitio web',
        p: [
          'exalto.app no usa cookies, publicidad ni herramientas de análisis. Solo guarda en tu navegador el idioma que eliges.',
          'El sitio se aloja en Firebase Hosting de Google, que registra datos técnicos de las visitas (como la dirección IP) para entregar y proteger el servicio.',
          'Si nos escribes desde la página de contacto, el mensaje se envía desde tu propia app de correo. Usamos tu correo y lo que nos cuentes solo para responderte.',
        ],
      },
      {
        h: 'Con quién compartimos información',
        p: [
          'No vendemos ni compartimos tu información con terceros para publicidad. Usamos Google (Firebase y Google Workspace) para alojar el contenido, manejar las cuentas y recibir correos, y Apple para iniciar sesión con Apple. En Hymn Studio, el asistente y el revisor de ortografía usan Google Gemini o Anthropic Claude solo cuando tú los usas.',
        ],
      },
      {
        h: 'Niños',
        p: [
          'La app no pide datos personales para usarse como invitado. Si tienes menos de 13 años, pide a tu madre, padre o tutor que te ayude antes de crear una cuenta. Hymn Studio está pensado para adultos del equipo de música.',
        ],
      },
      {
        h: 'Tus opciones',
        p: [
          'Puedes editar tu perfil o eliminar tu cuenta cuando quieras desde la app: toca tu foto de perfil para abrir Cuenta y ajustes y elige «Eliminar cuenta». Eso borra tu perfil, tu nombre de usuario, tus listas y favoritos guardados y tu acceso. Los himnos que hayas subido siguen publicados, salvo que nos pidas quitarlos.',
          'Puedes borrar los datos guardados en tu teléfono desinstalando la app o borrando sus datos. Si no puedes entrar a la app, quieres que eliminemos tu cuenta de Hymn Studio o tienes cualquier pregunta sobre tu información, escríbenos a ',
        ],
      },
      {
        h: 'Cambios',
        p: ['Si cambiamos esta política, actualizaremos esta página y la fecha de abajo.'],
      },
    ],
  },
  en: {
    title: 'Privacy policy',
    intro:
      'Exalto is a digital hymnal made by Iglesia de Cristo en Elgin. This policy explains what information the Exalto app, the Exalto Hymn Studio desktop app and this website use, and why.',
    sections: [
      {
        h: 'The Exalto app',
        p: [
          'You can use the app as a guest, without creating an account. We don’t use advertising, analytics or tracking tools.',
          'As a guest, the app stores your favorite hymns, your playlists, the language you choose and a copy of the hymns and hymnals you’ve loaded or downloaded for offline use on your phone. That information stays on your device and isn’t sent to us.',
          'To show hymns, lyrics, sheet music and audio, the app downloads them from our servers on Google Firebase. Like any internet service, Google processes technical data from those connections (such as your IP address) to deliver the content.',
        ],
      },
      {
        h: 'If you create an account',
        p: [
          'An account is optional. You can sign in with Apple (on iPhone), with Google, or with your email and a password. Sign-in is handled by Google’s Firebase Authentication; we never see your password.',
          'We store your name, your email, your profile photo if your provider shares it, the username (@) and church you choose, your favorite hymns and your playlists, so they follow you to every phone.',
          'Other people in the app can see your name, username and church. Your email isn’t shown.',
          'If you ask to become a composer, we keep your request so an admin can review it. Composers have a public profile with their name and published hymns.',
        ],
      },
      {
        h: 'Exalto Hymn Studio',
        p: [
          'Hymn Studio is for Exalto’s music leaders, editors and composers. To upload hymns you sign in with your Google account; we use your name and email to identify you and to record who uploaded or reviewed each hymn.',
          'The slides and files you convert are processed on your computer. Only the hymns you choose to upload are sent to Exalto.',
          'The hymn assistant and the spelling checker are optional. When you use them, the lyrics and notes of the hymn you’re reviewing are sent to Google Gemini or Anthropic Claude, using the key you save in Settings, to generate suggestions. Those services process the text under their own policies.',
        ],
      },
      {
        h: 'This website',
        p: [
          'exalto.app doesn’t use cookies, advertising or analytics. It only stores the language you choose in your browser.',
          'The site is hosted on Google’s Firebase Hosting, which logs technical data about visits (such as IP addresses) to deliver and protect the service.',
          'If you write to us from the contact page, the message is sent from your own email app. We use your email and what you tell us only to reply.',
        ],
      },
      {
        h: 'Who we share information with',
        p: [
          'We don’t sell your information or share it with third parties for advertising. We use Google (Firebase and Google Workspace) to host content, handle accounts and receive email, and Apple for Sign in with Apple. In Hymn Studio, the assistant and spelling checker use Google Gemini or Anthropic Claude only when you use them.',
        ],
      },
      {
        h: 'Children',
        p: [
          'The app doesn’t ask for personal information to be used as a guest. If you’re under 13, ask a parent or guardian to help you before creating an account. Hymn Studio is meant for adults on the music team.',
        ],
      },
      {
        h: 'Your choices',
        p: [
          'You can edit your profile or delete your account at any time in the app: tap your profile photo to open Account and settings, then choose “Delete account”. That erases your profile, username, saved playlists and favorites, and your sign-in. Hymns you uploaded stay published unless you ask us to remove them.',
          'You can erase the data stored on your phone by uninstalling the app or clearing its data. If you can’t get into the app, want us to delete your Hymn Studio account, or have any question about your information, write to ',
        ],
      },
      {
        h: 'Changes',
        p: ['If we change this policy, we’ll update this page and the date below.'],
      },
    ],
  },
}

/* ---------- Terms ---------- */

const TERMS: Record<Lang, { title: string; intro: string; sections: Section[] }> = {
  es: {
    title: 'Términos de uso',
    intro:
      'Estos términos se aplican a la app Exalto, a Exalto Hymn Studio y a este sitio web, creados por la Iglesia de Cristo en Elgin. Al usarlos, aceptas estos términos.',
    sections: [
      {
        h: 'Uso de Exalto',
        p: [
          'Exalto es gratis y está hecho para la adoración, el estudio y el ensayo, en la iglesia y en casa. Úsalo de forma respetuosa y no intentes dañar, copiar en masa ni interrumpir el servicio.',
        ],
      },
      {
        h: 'Himnos y derechos de autor',
        p: [
          'Muchos himnos son de dominio público; otros pertenecen a sus autores, traductores o editores. Los himnos se ofrecen para uso personal y congregacional. No los vendas ni los publiques en otro lugar sin permiso de quien tenga los derechos.',
          'Si crees que un himno se publicó sin permiso, escríbenos y lo revisaremos.',
        ],
      },
      {
        h: 'Tu cuenta',
        p: [
          'La cuenta es opcional. Si creas una, mantén tu acceso seguro y elige un nombre de usuario respetuoso. Podemos cambiar un nombre de usuario ofensivo o suspender una cuenta que se use para dañar a otros. Puedes eliminar tu cuenta cuando quieras desde la app.',
        ],
      },
      {
        h: 'Himnos de la comunidad, compositores y Hymn Studio',
        p: [
          'Si subes o escribes un himno, en Hymn Studio o en la app como compositor, confirmas que tienes derecho a compartirlo y nos permites mostrarlo en Exalto con tu nombre. Revisamos los himnos antes de publicarlos y podemos editarlos o no publicarlos.',
          'El acceso de compositor lo aprueba un administrador de la iglesia y se puede retirar.',
        ],
      },
      {
        h: 'Sin garantías',
        p: [
          'Hacemos lo posible por que la letra, las partituras y el audio sean correctos, pero Exalto se ofrece tal como está, sin garantías. Puede haber errores o interrupciones del servicio.',
        ],
      },
      {
        h: 'Cambios',
        p: [
          'Podemos cambiar Exalto o estos términos. Si los cambiamos, actualizaremos esta página y la fecha de abajo.',
        ],
      },
      {
        h: 'Contacto',
        p: ['Si tienes preguntas sobre estos términos, escríbenos a '],
      },
    ],
  },
  en: {
    title: 'Terms of use',
    intro:
      'These terms apply to the Exalto app, Exalto Hymn Studio and this website, made by Iglesia de Cristo en Elgin. By using them, you agree to these terms.',
    sections: [
      {
        h: 'Using Exalto',
        p: [
          'Exalto is free and made for worship, study and practice, at church and at home. Use it respectfully, and don’t try to harm, bulk-copy or disrupt the service.',
        ],
      },
      {
        h: 'Hymns and copyright',
        p: [
          'Many hymns are in the public domain; others belong to their authors, translators or publishers. Hymns are offered for personal and congregational use. Don’t sell them or publish them elsewhere without permission from whoever holds the rights.',
          'If you believe a hymn was published without permission, write to us and we’ll look into it.',
        ],
      },
      {
        h: 'Your account',
        p: [
          'An account is optional. If you create one, keep your sign-in secure and choose a respectful username. We may change an offensive username or suspend an account used to harm others. You can delete your account at any time in the app.',
        ],
      },
      {
        h: 'Community hymns, composers and Hymn Studio',
        p: [
          'If you upload or write a hymn, in Hymn Studio or in the app as a composer, you confirm you have the right to share it and allow us to show it in Exalto with your name. We review hymns before publishing them and may edit them or choose not to publish them.',
          'Composer access is approved by a church admin and can be withdrawn.',
        ],
      },
      {
        h: 'No warranty',
        p: [
          'We do our best to keep lyrics, sheet music and audio accurate, but Exalto is provided as is, without warranties. There may be mistakes or interruptions in the service.',
        ],
      },
      {
        h: 'Changes',
        p: ['We may change Exalto or these terms. If we change them, we’ll update this page and the date below.'],
      },
      {
        h: 'Contact',
        p: ['If you have questions about these terms, write to '],
      },
    ],
  },
}

/* ---------- Support ---------- */

const SUPPORT: Record<
  Lang,
  { title: string; intro: string; faqs: { q: string; a: string }[]; moreTitle: string; moreBody: string; cta: string }
> = {
  es: {
    title: 'Soporte',
    intro: 'Respuestas a las preguntas más comunes sobre Exalto y Hymn Studio.',
    faqs: [
      {
        q: '¿Necesito crear una cuenta?',
        a: 'No. Puedes cantar como invitado. Si creas una cuenta con Apple, Google o tu correo, tus favoritos y tus listas te acompañan en todos tus teléfonos.',
      },
      {
        q: '¿Cómo elimino mi cuenta?',
        a: 'En la app, toca tu foto de perfil para abrir Cuenta y ajustes y elige «Eliminar cuenta». Escribe ELIMINAR para confirmar. Se borran tu perfil, tu nombre de usuario, tus listas y favoritos guardados y tu acceso. Si no puedes entrar a la app, escríbenos desde la página de contacto y la eliminamos por ti.',
      },
      {
        q: '¿Cómo me hago compositor?',
        a: 'Crea una cuenta y, en Cuenta y ajustes, elige «Hazte compositor». Un administrador de la iglesia revisa tu solicitud. Cuando la aprueba, aparece la sección de creador con tu perfil y tus himnos.',
      },
      {
        q: '¿Cuánto cuesta?',
        a: 'Exalto es gratis en iPhone y Android.',
      },
      {
        q: '¿Puedo usar la app sin internet?',
        a: 'Sí. Los himnarios marcados para usar sin conexión se descargan en tu teléfono, y los himnos que ya abriste también quedan guardados. Para escuchar el audio y ver himnos nuevos necesitas internet.',
      },
      {
        q: '¿En qué idiomas está?',
        a: 'En español y en inglés. Puedes cambiar el idioma en Cuenta y ajustes.',
      },
      {
        q: '¿Por qué un himno no tiene la opción Practicar?',
        a: 'La práctica por voces solo aparece en los himnos que ya tienen notas de práctica. El equipo de música las va agregando con Hymn Studio.',
      },
      {
        q: 'Encontré un error en la letra o en la música.',
        a: 'Gracias por avisarnos. Escríbenos desde la página de contacto con el nombre o número del himno y lo que hay que corregir.',
      },
      {
        q: '¿Cómo consigo Hymn Studio?',
        a: 'Hymn Studio es para los músicos, editores y compositores de Exalto, en Mac y Windows. Escríbenos para pedir acceso.',
      },
    ],
    moreTitle: '¿No encontraste tu respuesta?',
    moreBody: 'Escríbenos y te responderemos lo antes posible.',
    cta: 'Contáctanos',
  },
  en: {
    title: 'Support',
    intro: 'Answers to the most common questions about Exalto and Hymn Studio.',
    faqs: [
      {
        q: 'Do I need an account?',
        a: 'No. You can sing as a guest. If you create an account with Apple, Google or your email, your favorites and playlists follow you to every phone.',
      },
      {
        q: 'How do I delete my account?',
        a: 'In the app, tap your profile photo to open Account and settings, then choose “Delete account”. Type DELETE to confirm. Your profile, username, saved playlists and favorites, and your sign-in are erased. If you can’t get into the app, write to us from the contact page and we’ll delete it for you.',
      },
      {
        q: 'How do I become a composer?',
        a: 'Create an account, then choose “Become a composer” in Account and settings. A church admin reviews your request. Once it’s approved, a Creator section appears with your profile and your hymns.',
      },
      { q: 'How much does it cost?', a: 'Exalto is free on iPhone and Android.' },
      {
        q: 'Can I use the app without internet?',
        a: 'Yes. Hymnals marked for offline use are downloaded to your phone, and hymns you’ve already opened stay saved too. You need internet to play audio and see new hymns.',
      },
      {
        q: 'What languages is it in?',
        a: 'Spanish and English. You can change the language in Account and settings.',
      },
      {
        q: 'Why doesn’t a hymn have the Practice option?',
        a: 'Practice by voice part only appears on hymns that already have practice notes. The music team adds them with Hymn Studio.',
      },
      {
        q: 'I found a mistake in the lyrics or the music.',
        a: 'Thanks for letting us know. Write to us from the contact page with the hymn’s name or number and what needs fixing.',
      },
      {
        q: 'How do I get Hymn Studio?',
        a: 'Hymn Studio is for Exalto’s music leaders, editors and composers, on Mac and Windows. Write to us to ask for access.',
      },
    ],
    moreTitle: 'Didn’t find your answer?',
    moreBody: 'Write to us and we’ll get back to you as soon as we can.',
    cta: 'Contact us',
  },
}

/* ---------- Contact ---------- */

const CONTACT: Record<
  Lang,
  {
    title: string
    intro: string
    name: string
    topic: string
    topics: string[]
    message: string
    placeholder: string
    send: string
    note: string
    direct: string
    required: string
  }
> = {
  es: {
    title: 'Contacto',
    intro: 'Cuéntanos qué necesitas: preguntas, correcciones de himnos, acceso a Hymn Studio o ideas para Exalto.',
    name: 'Tu nombre',
    topic: 'Tema',
    topics: ['Pregunta general', 'Corrección de un himno', 'Acceso a Hymn Studio', 'Problema con la app', 'Otro'],
    message: 'Mensaje',
    placeholder: 'Escribe tu mensaje aquí…',
    send: 'Abrir en mi correo',
    note: 'Al enviar, se abrirá tu app de correo con el mensaje listo para mandar a',
    direct: 'También puedes escribirnos directamente a',
    required: 'Escribe un mensaje antes de continuar.',
  },
  en: {
    title: 'Contact',
    intro: 'Tell us what you need: questions, hymn corrections, Hymn Studio access or ideas for Exalto.',
    name: 'Your name',
    topic: 'Topic',
    topics: ['General question', 'Hymn correction', 'Hymn Studio access', 'Problem with the app', 'Other'],
    message: 'Message',
    placeholder: 'Write your message here…',
    send: 'Open in my email',
    note: 'When you send, your email app opens with the message ready to go to',
    direct: 'You can also write to us directly at',
    required: 'Write a message before continuing.',
  },
}

export const PAGE_TITLES: Record<Lang, Record<PageKey, string>> = {
  es: { privacy: PRIVACY.es.title, terms: TERMS.es.title, support: SUPPORT.es.title, contact: CONTACT.es.title, studio: 'Hymn Studio' },
  en: { privacy: PRIVACY.en.title, terms: TERMS.en.title, support: SUPPORT.en.title, contact: CONTACT.en.title, studio: 'Hymn Studio' },
}

/* ---------- Page copy for the headings and labels ---------- */

const HEADS: Record<
  Lang,
  {
    legal: string
    updated: string
    privacy: [string, string]
    terms: [string, string]
    support: [string, string]
    supportAside: string
    more: string
    contact: [string, string]
    contactAside: string
  }
> = {
  es: {
    legal: 'Legal',
    updated: 'Última actualización: ',
    privacy: ['Política de', 'privacidad.'],
    terms: ['Términos', 'de uso.'],
    support: ['¿Cómo podemos', 'ayudarte?'],
    supportAside: 'Preguntas frecuentes.',
    more: 'Escríbenos.',
    contact: ['Cuéntanos', 'qué necesitas.'],
    contactAside: 'Te respondemos por correo.',
  },
  en: {
    legal: 'Legal',
    updated: 'Last updated: ',
    privacy: ['Privacy', 'policy.'],
    terms: ['Terms', 'of use.'],
    support: ['How can we', 'help?'],
    supportAside: 'Common questions.',
    more: 'Write to us.',
    contact: ['Tell us', 'what you need.'],
    contactAside: 'We reply by email.',
  },
}

/* ---------- Layout ---------- */

/** A subpage: the rule and labels, then a heading column beside the content column. */
function PageShell({
  left,
  right,
  lines,
  intro,
  aside,
  children,
}: {
  left: string
  right: string
  lines: [string, string]
  intro?: string
  aside?: ReactNode
  children: ReactNode
}) {
  const root = useReveal<HTMLDivElement>()
  return (
    <div ref={root} className="wrap pt-4 pb-24 lg:pt-6 lg:pb-32">
      <section aria-labelledby="page-title" data-reveal>
        <SectionHead left={left} right={right} />
        <div className="grid gap-12 pt-12 lg:grid-cols-12 lg:gap-8 lg:pt-20">
          <div className="relative lg:col-span-5">
            <div className="lg:sticky lg:top-8">
              <h1 id="page-title" className="text-(length:--text-display-s) text-text">
                <TwoLines lines={lines} />
              </h1>
              {intro && (
                <p className="lead fade pt-6" style={i(2)}>
                  {intro}
                </p>
              )}
              {aside}
            </div>
          </div>
          <div className="fade lg:col-span-6 lg:col-start-7" style={i(2)}>
            {children}
          </div>
        </div>
      </section>
    </div>
  )
}

function LegalPage({ c, lines, lang }: { c: { title: string; intro: string; sections: Section[] }; lines: [string, string]; lang: Lang }) {
  const h = HEADS[lang]
  return (
    <PageShell
      left={h.legal}
      right={h.updated + UPDATED[lang]}
      lines={lines}
      aside={
        <nav aria-label={c.title} className="fade hidden pt-10 lg:block" style={i(2)}>
          <ol className="max-w-[420px] border-b border-line">
            {c.sections.map((s, n) => (
              <li key={s.h} className="border-t border-line">
                <a href={`#sec-${n + 1}`} className="flex items-baseline gap-5 py-3 text-[15px] font-medium text-muted transition-colors hover:text-text">
                  <span className="w-5 text-[11px] tabular-nums">{String(n + 1).padStart(2, '0')}</span>
                  {s.h}
                </a>
              </li>
            ))}
          </ol>
        </nav>
      }
    >
      <p className="text-[21px] leading-[31px] font-medium tracking-[-0.02em] text-text">{c.intro}</p>
      <div className="mt-12 border-b border-line">
        {c.sections.map((s, n) => (
          <section key={s.h} id={`sec-${n + 1}`} aria-labelledby={`sec-${n + 1}-title`} className="flex gap-5 border-t border-line py-8">
            <span aria-hidden="true" className="w-5 shrink-0 pt-3 text-[11px] font-medium text-muted tabular-nums">
              {String(n + 1).padStart(2, '0')}
            </span>
            <div className="flex flex-col gap-4">
              <h2 id={`sec-${n + 1}-title`} className="text-[30px] leading-[34px] tracking-[-0.035em] text-text">
                {s.h}.
              </h2>
              {s.p.map((para, k) => {
                const text = String(para)
                // Paragraphs that end mid-sentence ("… write to ") get the contact address appended.
                const withMail = text.endsWith(' ')
                return (
                  <p key={k} className="text-[16px] leading-[27px] text-muted">
                    {text}
                    {withMail && (
                      <>
                        <Mail />.
                      </>
                    )}
                  </p>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </PageShell>
  )
}

export function PrivacyPage({ lang }: { lang: Lang }) {
  return <LegalPage c={PRIVACY[lang]} lines={HEADS[lang].privacy} lang={lang} />
}

export function TermsPage({ lang }: { lang: Lang }) {
  return <LegalPage c={TERMS[lang]} lines={HEADS[lang].terms} lang={lang} />
}

export function SupportPage({ lang }: { lang: Lang }) {
  const c = SUPPORT[lang]
  const h = HEADS[lang]
  return (
    <PageShell
      left={c.title}
      right={h.supportAside}
      lines={h.support}
      intro={c.intro}
      aside={
        <div aria-hidden="true" className="relative hidden h-[280px] lg:block">
          <Deco head="triangle" className="top-[10%] left-[34%] w-[100px] text-tint-amber" />
          <Deco head="oval" className="top-[38%] left-[2%] w-[64px] rotate-180 text-tint-cyan" />
        </div>
      }
    >
      <div className="border-b border-line">
        {c.faqs.map((f, n) => (
          <details key={f.q} className="group border-t border-line">
            <summary className="flex cursor-pointer list-none items-baseline gap-5 py-5 [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="w-5 text-[11px] font-medium text-muted tabular-nums">
                {String(n + 1).padStart(2, '0')}
              </span>
              <span className="flex-1 text-[21px] leading-[28px] font-medium tracking-[-0.02em] text-text">{f.q}</span>
              <span aria-hidden="true" className="text-[22px] leading-none text-muted transition-transform duration-300 group-open:rotate-45 group-open:text-text">
                +
              </span>
            </summary>
            <p className="max-w-[460px] pb-6 pl-10 text-[14px] leading-[22px] text-muted">{f.a}</p>
          </details>
        ))}
      </div>
      <div className="relative mt-14 flex flex-col items-start overflow-hidden bg-surface p-8 lg:p-12">
        <Deco head="diamond" className="top-[8%] right-[4%] w-[26%] text-tint-cyan" />
        <h2 className="relative text-[clamp(1.75rem,2vw+1rem,2.75rem)] text-text">
          <span className="block">{c.moreTitle}</span>
          <span className="serif-line block">{h.more}</span>
        </h2>
        <p className="relative pt-4 text-[15px] leading-[24px] text-muted">{c.moreBody}</p>
        <span className="relative pt-7">
          <ULink href={PAGE_PATHS.contact}>{c.cta}</ULink>
        </span>
      </div>
    </PageShell>
  )
}

export function ContactPage({ lang }: { lang: Lang }) {
  const c = CONTACT[lang]
  const h = HEADS[lang]
  const [error, setError] = useState('')

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    const topic = String(data.get('topic') ?? '').trim()
    const message = String(data.get('message') ?? '').trim()
    if (!message) {
      setError(c.required)
      return
    }
    setError('')
    // Nothing is sent to a server: the visitor's own email app opens with the message filled in.
    const subject = `Exalto · ${topic}`
    const body = name ? `${message}\n\n— ${name}` : message
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  }

  const num = (n: number) => (
    <span aria-hidden="true" className="w-5 pt-1 text-[11px] font-medium text-muted tabular-nums">
      0{n}
    </span>
  )

  return (
    <PageShell
      left={c.title}
      right={h.contactAside}
      lines={h.contact}
      intro={c.intro}
      aside={
        <div aria-hidden="true" className="relative hidden h-[300px] lg:block">
          <Deco head="oval" className="top-[6%] left-[52%] w-[110px] text-tint-amber" />
          <Deco head="diamond" className="top-[40%] left-[10%] w-[76px] text-tint-cyan" />
        </div>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-9">
        <div className="flex gap-5">
          {num(1)}
          <div className="flex flex-1 flex-col">
            <label htmlFor="contact-name" className="label text-text">
              {c.name}
            </label>
            <input id="contact-name" name="name" type="text" autoComplete="name" className="field" />
          </div>
        </div>
        <div className="flex gap-5">
          {num(2)}
          <div className="flex flex-1 flex-col">
            <label htmlFor="contact-topic" className="label text-text">
              {c.topic}
            </label>
            <select id="contact-topic" name="topic" className="field" defaultValue={c.topics[0]}>
              {c.topics.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex gap-5">
          {num(3)}
          <div className="flex flex-1 flex-col">
            <label htmlFor="contact-message" className="label text-text">
              {c.message}
            </label>
            <textarea
              id="contact-message"
              name="message"
              rows={6}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'contact-error' : 'contact-note'}
              placeholder={c.placeholder}
              className="field resize-y"
            />
            {error && (
              <p id="contact-error" role="alert" className="pt-3 text-[14px] font-medium text-amber">
                {error}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-col items-start gap-5 pl-10">
          <button type="submit" className="ulink text-text">
            {c.send}
            <span aria-hidden="true" className="arrow">
              ↗
            </span>
          </button>
          <p id="contact-note" className="max-w-[440px] text-[13px] leading-[20px] text-muted">
            {c.note} <Mail />.
          </p>
        </div>
      </form>
      <p className="mt-12 border-t border-line pt-6 pl-10 text-[14px] text-muted">
        {c.direct} <Mail />.
      </p>
    </PageShell>
  )
}
