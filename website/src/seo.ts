/**
 * What search engines and link previews see for each page: title, description and address, in Spanish and English.
 *
 * Used twice: vite.config.ts writes one HTML file per page from it at build time (so a crawler that doesn't run
 * JavaScript, and link previews, get the right title and canonical), and App.tsx keeps the <head> in step when the
 * page or the language changes. Plain data only: vite.config.ts imports this file.
 *
 * Spanish is the default at the bare address; English is the same address with `?lang=en`.
 */
export const SITE = 'https://exalto.app'

export type SeoLang = 'es' | 'en'
export type SeoPage = 'studio' | 'composers' | 'support' | 'contact' | 'privacy' | 'terms'
type Head = { title: string; description: string }

export const SEO_PATHS: Record<SeoPage, string> = {
  studio: '/studio',
  composers: '/composers',
  support: '/support',
  contact: '/contact',
  privacy: '/privacy',
  terms: '/terms',
}

export const SEO_HOME: Record<SeoLang, Head> = {
  es: {
    title: 'Exalto · Himnario digital para toda la iglesia',
    description: 'Lee la letra, escucha la música y ensaya tu voz con los himnos que canta tu iglesia. En español y en inglés.',
  },
  en: {
    title: 'Exalto · A digital hymnal for the whole church',
    description: 'Read the lyrics, listen to the music and practice your part with the hymns your church sings. In Spanish and English.',
  },
}

export const SEO_PAGES: Record<SeoLang, Record<SeoPage, Head>> = {
  es: {
    studio: {
      title: 'Exalto Hymn Studio · Convierte diapositivas en himnos',
      description:
        'La app de escritorio del equipo de música: lee las diapositivas o el PDF de un himno y crea la partitura, la letra y el audio de práctica para cada voz.',
    },
    composers: {
      title: 'Compositores · Exalto',
      description: 'Comparte tus himnos con la iglesia: crea tu cuenta, pide acceso de compositor y publica tus himnos en Exalto.',
    },
    support: {
      title: 'Soporte · Exalto',
      description: 'Respuestas a las preguntas más comunes sobre Exalto y Hymn Studio.',
    },
    contact: {
      title: 'Contacto · Exalto',
      description: 'Escríbenos con preguntas, correcciones de himnos, acceso a Hymn Studio o ideas para Exalto.',
    },
    privacy: {
      title: 'Política de privacidad · Exalto',
      description: 'Qué información usan la app Exalto, Exalto Hymn Studio y exalto.app, y por qué.',
    },
    terms: {
      title: 'Términos de uso · Exalto',
      description: 'Los términos para usar la app Exalto, Exalto Hymn Studio y exalto.app.',
    },
  },
  en: {
    studio: {
      title: 'Exalto Hymn Studio · Turn slides into hymns',
      description:
        'The music team’s desktop app: it reads a hymn’s slides or PDF and creates the score, the lyrics and practice audio for every voice.',
    },
    composers: {
      title: 'Composers · Exalto',
      description: 'Share your hymns with the church: create an account, request composer access and publish your hymns on Exalto.',
    },
    support: {
      title: 'Support · Exalto',
      description: 'Answers to the most common questions about Exalto and Hymn Studio.',
    },
    contact: {
      title: 'Contact · Exalto',
      description: 'Write to us with questions, hymn corrections, Hymn Studio access or ideas for Exalto.',
    },
    privacy: {
      title: 'Privacy policy · Exalto',
      description: 'What information the Exalto app, Exalto Hymn Studio and exalto.app use, and why.',
    },
    terms: {
      title: 'Terms of use · Exalto',
      description: 'The terms for using the Exalto app, Exalto Hymn Studio and exalto.app.',
    },
  },
}

/** The page's address in a language: Spanish at the bare path, English with `?lang=en`. */
export function seoUrl(path: string, lang: SeoLang) {
  return SITE + path + (lang === 'en' ? '?lang=en' : '')
}
