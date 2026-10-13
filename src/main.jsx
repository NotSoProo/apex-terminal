import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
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
