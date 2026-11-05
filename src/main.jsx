import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './index.css'
import App from './App.jsx'
import { ErrorBoundary } from './components/ErrorBoundary.jsx'
import { loadBig, startViewing } from './lib/storage.js'
import { cloudCall, cloudError } from './lib/cloud.js'

// Trades and fills live in IndexedDB, which is read asynchronously; the splash in index.html stays up meanwhile.
const root = createRoot(document.getElementById('root'))
const start = (big) => root.render(
  <StrictMode>
    <ErrorBoundary>
      <App big={big} />
    </ErrorBoundary>
  </StrictMode>,
)
// /?view=<member>: the owner looking at a member's data, read-only, with the passcode this device syncs with
const viewId = new URLSearchParams(window.location.search).get('view')
if (viewId) {
  let pass = ''
  try { pass = JSON.parse(localStorage.getItem('nsf_cloud') || '{}').passcode || '' } catch { /* no passcode */ }
  cloudCall('GET', pass, null, `/api/data?member=${encodeURIComponent(viewId)}`)
    .then(res => start(startViewing(viewId, res.status === 200 ? res.data : null, res.status === 200 ? null : cloudError(res))))
} else loadBig().then(start, () => start({}))

// Lets the app open offline (src/sw.js). Production builds only: the dev server changes files constantly.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* the app works without it */ }) })
}
