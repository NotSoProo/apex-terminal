import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './index.css'
import App from './App.jsx'
import { ErrorBoundary } from './components/ErrorBoundary.jsx'
import { loadBig } from './lib/storage.js'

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
