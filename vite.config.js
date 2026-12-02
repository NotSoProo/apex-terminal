import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { CSP } from './security.config.js'

// Builds put the Content Security Policy into index.html (the dev server needs inline scripts, so it goes without)
const cspMeta = () => ({
  name: 'nsf-csp',
  apply: 'build',
  transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
})

// The service worker (src/sw.js) gets this build's file list, so the whole app is cached when it installs and opens
// offline. Rare scripts (Cyrillic, Greek, Vietnamese font files) are left out; they load on demand.
const serviceWorker = () => ({
  name: 'nsf-sw',
  apply: 'build',
  generateBundle(_, bundle) {
    const files = Object.keys(bundle).filter(f => /\.(js|css|woff2)$/.test(f) && !/(cyrillic|greek|vietnamese)/.test(f)).sort()
    const shell = ['/', ...files.map(f => '/' + f), '/favicon.svg', '/site.webmanifest', '/apple-touch-icon.png', '/android-chrome-192x192.png']
    const version = createHash('sha256').update(shell.join('\n')).digest('hex').slice(0, 12)
    const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
      .replace('const VERSION = "dev";', `const VERSION = "${version}";`)
      .replace('/*SHELL*/["/"]', JSON.stringify(shell))
    this.emitFile({ type: 'asset', fileName: 'sw.js', source })
  },
})

// NSF² Learn, the students' app (VITE_EDITION=student, src/lib/edition.js): the same app under its own name, so it
// installs on a phone as its own app beside NSF²
const STUDENT = process.env.VITE_EDITION === 'student'
const learnEdition = () => {
  let outDir = 'dist'
  return {
    name: 'nsf-learn',
    apply: 'build',
    configResolved: (c) => { outDir = resolve(c.root, c.build.outDir) },
    transformIndexHtml: (html) => html
      .replace(/<title>[^<]*<\/title>/, '<title>NSF² Learn</title>')
      .replace('<meta name="apple-mobile-web-app-title" content="NSF²" />', '<meta name="apple-mobile-web-app-title" content="NSF² Learn" />')
      .replace('aria-label="Loading NSF²"', 'aria-label="Loading NSF² Learn"').replace('<span>NSF²</span>', '<span>NSF² Learn</span>'),
    closeBundle() {
      const file = resolve(outDir, 'site.webmanifest')
      const m = JSON.parse(readFileSync(file, 'utf8'))
      writeFileSync(file, JSON.stringify({ ...m, name: 'NSF² Learn', short_name: 'NSF² Learn', description: 'Your prop trading journal and daily review.' }, null, 2) + '\n')
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cspMeta(), serviceWorker(), ...(STUDENT ? [learnEdition()] : [])],
})
