import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import './index.css'
import App from './App.jsx'
import { ErrorBoundary } from './components/ErrorBoundary.jsx'
import { loadBig, startViewing } from './lib/storage.js'
import { cloudCall, cloudError } from './lib/cloud.js'
import { STUDENT } from './lib/edition.js'

// Trades and fills live in IndexedDB, which is read asynchronously; the splash in index.html stays up meanwhile.
const root = createRoot(document.getElementById('root'))
const start = (big) => root.render(
  <StrictMode>
    <ErrorBoundary>
      <App big={big} />
    </ErrorBoundary>
  </StrictMode>,
)
// /?view=<member>: the owner looking at a member's data, read-only (the Members tab), with the passcode this device
// syncs with. Only the owner's passcode gets a read-only copy back: a member's own passcode just gets their own data,
// which must not show as someone else's.
// NSF² Learn has no looking at someone else's journal: there the parameter is ignored.
const viewId = STUDENT ? '' : (new URLSearchParams(window.location.search).get('view') || '').trim().toLowerCase()
if (viewId) {
  let pass = ''
  try { const c = JSON.parse(localStorage.getItem('nsf_cloud') || '{}'); pass = c.enabled ? c.passcode || '' : '' } catch { /* no passcode */ }
  const open = (res) => {
    if (res.status === 200 && res.readOnly) {
      try { localStorage.setItem('nsf_last_member', JSON.stringify(viewId)) } catch { /* fine */ }
      return start(startViewing(viewId, { data: res.data, updatedAt: res.updatedAt }))
    }
    start(startViewing(viewId, { error: res.status === 200 ? "only the owner's app can look at members' journals" : cloudError(res) }))
  }
  if (!pass) open({ status: 0, error: 'cloud sync is off on this device (Settings → Cloud sync)' })
  else cloudCall('GET', pass, null, `/api/data?member=${encodeURIComponent(viewId)}`).then(open)
} else loadBig().then(start, () => start({}))

// Lets the app open offline (src/sw.js). Production builds only: the dev server changes files constantly.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* the app works without it */ }) })
}
