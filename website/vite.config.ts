import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { SEO_PAGES, SEO_PATHS, seoUrl, type SeoLang, type SeoPage } from './src/seo.ts'

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/**
 * One HTML file per page (privacy.html, studio.html, ...) with that page's Spanish title, description, canonical
 * and link-preview tags, so crawlers and link previews that don't run JavaScript see the right page instead of
 * the home page. Firebase Hosting serves /privacy from privacy.html (`cleanUrls` in admin/firebase.json).
 * Also writes sitemap.xml from the same list (src/seo.ts).
 */
function pageHeads(): Plugin {
  let outDir = ''
  return {
    name: 'exalto-page-heads',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir)
    },
    closeBundle() {
      const base = readFileSync(resolve(outDir, 'index.html'), 'utf8')
      const swap = (html: string, re: RegExp, value: string) => {
        if (!re.test(html)) throw new Error(`exalto-page-heads: ${re} not found in index.html`)
        return html.replace(re, (_m, a: string, b: string) => a + escape(value) + b)
      }
      for (const page of Object.keys(SEO_PATHS) as SeoPage[]) {
        const url = seoUrl(SEO_PATHS[page], 'es')
        const { title, description } = SEO_PAGES.es[page]
        let html = base
        html = swap(html, /(<title>)[^<]*(<\/title>)/, title)
        html = swap(html, /(<meta\s+name="description"\s+content=")[^"]*(")/, description)
        html = swap(html, /(<meta property="og:title" content=")[^"]*(")/, title)
        html = swap(html, /(<meta\s+property="og:description"\s+content=")[^"]*(")/, description)
        html = swap(html, /(<meta property="og:url" content=")[^"]*(")/, url)
        html = swap(html, /(<link rel="canonical" href=")[^"]*(")/, url)
        html = swap(html, /(<link rel="alternate" hreflang="es" href=")[^"]*(")/, url)
        html = swap(html, /(<link rel="alternate" hreflang="en" href=")[^"]*(")/, seoUrl(SEO_PATHS[page], 'en'))
        html = swap(html, /(<link rel="alternate" hreflang="x-default" href=")[^"]*(")/, url)
        writeFileSync(resolve(outDir, `${page}.html`), html)
      }

      // Each page in both languages, each entry naming its Spanish and English versions.
      const day = new Date().toISOString().slice(0, 10)
      const entry = (path: string) => {
        const alt = [
          ...(['es', 'en'] as SeoLang[]).map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${escape(seoUrl(path, l))}"/>`),
          `    <xhtml:link rel="alternate" hreflang="x-default" href="${escape(seoUrl(path, 'es'))}"/>`,
        ].join('\n')
        return (['es', 'en'] as SeoLang[])
          .map((l) => `  <url>\n    <loc>${escape(seoUrl(path, l))}</loc>\n    <lastmod>${day}</lastmod>\n${alt}\n  </url>`)
          .join('\n')
      }
      const urls = ['/', ...Object.values(SEO_PATHS)].map(entry).join('\n')
      writeFileSync(
        resolve(outDir, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`,
      )
    },
  }
}

// Firebase Hosting only deploys folders inside the Firebase project (admin/),
// so the build goes to admin/web-dist, the `web` hosting target's public dir.
export default defineConfig({
  plugins: [react(), tailwindcss(), pageHeads()],
  build: { outDir: '../admin/web-dist', emptyOutDir: true },
})
