import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/opsz.css'
import './index.css'
import App from './App.jsx'
import { ErrorBoundary } from './components/ErrorBoundary.jsx'
import { loadBig } from './lib/storage.js'
import { applyRouteToStore } from './app/routes.js'
import { STUDENT } from './lib/edition.js'

// NSF² Learn is silver throughout (#84 4g): its accent, dialogs included
if (STUDENT) document.documentElement.dataset.edition = 'student'

// An address that names a screen (/prop/trades, a refresh, a link) is the screen to open (app/routes.js)
applyRouteToStore()

// Trades and fills live in IndexedDB, which is read asynchronously; the splash in index.html stays up meanwhile.
const root = createRoot(document.getElementById('root'))
const start = (big) => root.render(
  <StrictMode>
    <ErrorBoundary>
      <App big={big} />
    </ErrorBoundary>
  </StrictMode>,
)
loadBig().then(start, () => start({}))

// Lets the app open offline (src/sw.js). Production builds only: the dev server changes files constantly.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* the app works without it */ }) })
}
