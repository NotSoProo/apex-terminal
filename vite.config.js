import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cspMeta(), serviceWorker()],
})
