# NSF² · NotSoFolio Alpha

A trading journal built for one trader: Zerodha Kite (F&O, MCX, equity), offline MCX trades and USD prop accounts in one
place. It shows P&L **after** every charge and tax, discipline flags (revenge trades, overtrading, stops not followed),
weekly and monthly reviews, a position-size and options calculator, and the same data on phone and computer.

Live: <https://apex-terminal-chi.vercel.app> · deploys from `main` on Vercel (Hobby plan, functions in Mumbai `bom1`).

## How it fits together

```
 Browser (React 19 + Vite SPA, installable, works offline)
   ├─ IndexedDB ........ trades, fills, ignored fills, sync base      (src/lib/storage.js)
   ├─ localStorage ..... settings, reviews, UI state, cloud config, and a mirror of the trade data while it fits
   └─ service worker ... the app itself, for offline opens            (src/sw.js)
        │  fetch with x-nsf-passcode
        ▼
 Vercel Functions (api/)
   ├─ /api/data ........ cloud copy: GET / PUT, daily backups        (api/_lib/sync.js)
   ├─ /api/kite/start .. signed Zerodha login URL                     (api/_lib/kite-handlers.js)
   ├─ /api/kite/callback  token exchange, account pin
   └─ /api/kite/sync ... today's fills + open positions
        │
        ▼
 Private Vercel Blob store: nsf/state.json, nsf/backups/YYYY-MM-DD.json, nsf/kite-session.json
```

Every device keeps a **full copy** of the data and works without the cloud. The cloud copy exists to move changes
between devices and to keep daily backups.

### Source layout

| Path | What lives there |
| --- | --- |
| `src/lib/` | Pure logic, importable from Node for unit tests: charges (`charges.js`), trade maths (`trades.js`), Kite CSV/positions engine (`kite.js`), behaviour flags (`flags.js`), sync merge (`merge.js`), cloud client (`cloud.js`), storage, dates, money formatting, periods, chart series |
| `src/pages/` | Dashboard, Trades (journal), Calculator, Import |
| `src/components/` | Quick add, Settings (cloud, backups), weekly/monthly reviews, recovery screen, restore |
| `src/ui/` | Design kit, theme, hooks (`useDraft` for text fields over big data) |
| `api/` | Vercel functions; the logic is in `api/_lib/` with storage, clock and network passed in so it can be tested |
| `tests/` | Unit tests (`node --test`) and browser suites (Playwright, Python) — see [tests/README.md](tests/README.md) |

## Data model

| Key | Shape | Notes |
| --- | --- | --- |
| `trades` | `[{ id, source, platform, market, stockName, direction, entry, exitPrice, qty, multiplier, pnl, status, date, exitDate, entryTime, segment, … review fields }]` | `source: "manual"` (quick add) or `"kite_import"` (built from fills). Review fields: `grade`, `setupTag`, `mood`, `stopLoss`, `target`, notes, `checklist`, `dismissedFlags`… |
| `fills` | `[{ key, sym, side, qty, price, date, time, ts, orderId, exchange, segment, expiry }]` | One per broker fill, keyed `kite:EXCH:trade_id`, so CSV uploads and daily syncs never double count. Kite positions are **rebuilt** from fills (FIFO per symbol) and inherit review work by id or shared fill |
| `ignored` | `["kite:NFO:…"]` | Fill keys of Kite trades you deleted, so they stay deleted on re-import |
| `settings` | `{ totalCapital, weeklyCeilingPct, defaultRiskPct, maxRiskPct, propSizes, stopPresets, … }` | `totalCapital` is the **starting** capital (Kite + Offline); capital now = starting + net P&L |
| `reviews` | `{ "2026-09": {…}, "week_2026-10-05": {…} }` | Weekly and monthly reviews |
| `kiteLive` | `{ syncedAt, positions, missing }` | Last Kite snapshot (floating P&L, never counted in stats) |

**Money.** Net P&L = gross − charges. Charges follow Zerodha's rate card by segment and by the date of each side
(F&O STT changed on 1 Oct 2024 and 1 Apr 2026): brokerage per executed order, STT/CTT, exchange, SEBI, stamp duty, GST,
DP charges on delivery sells. USD prop trades have no Indian charges and convert at a fixed ₹100/$ (`USD_INR`).
All dates are India dates (IST), whatever the device's timezone.

## Cloud sync

- **Turning it on:** Settings → Cloud sync → passcode (the `APP_PASSCODE` set in Vercel). A device that already has data
  is offered **Combine both** (recommended), *Use cloud only* or *Use this device only*.
- **Versions:** the cloud copy carries a version id. An upload names the version it was based on; if the cloud moved on,
  the server answers 409 with its copy and the app **merges** (`src/lib/merge.js`): a three-way merge against the
  copy both sides last agreed on (kept in IndexedDB). A change on one side wins; the same field changed on both → this
  device wins; deleted on one side and untouched on the other → deleted; deleted vs edited → the edit is kept (for a
  Kite position the delete wins, since its fills stay ignored). Values the app computes (behaviour flags, a Kite
  position's prices and P&L) don't count as edits. Kite positions are rebuilt from the combined fills. Writes are
  conditional (`ifMatch`), so two racing uploads can't silently overwrite each other. A reply that can't be read is
  an error — never mistaken for an empty cloud.
- **Timing:** uploads go 10 s after you stop editing (or straight away when you leave the app); pulls happen on open
  and then at most every 5 minutes; an unchanged cloud answers "unchanged" (etag) without sending data.
- **Size:** uploads and large replies are gzip (≈10× smaller), so many years of fills stay far inside Vercel's 4.5 MB
  request/response limits. The live copy is stored as plain JSON so an older deployment (a rollback, or a preview that
  shares the store) can still read it; daily backups are gzip.
- **Backups:** the first upload of each India day archives the previous day's final state to
  `nsf/backups/YYYY-MM-DD.json`. Settings → Cloud sync → *Daily cloud backups* lists and restores them (two steps; your
  current data downloads first). Export a file backup any time from Settings.

### Staying inside Vercel's free plan

Vercel Blob on Hobby allows **2,000 writes** (`put`/`copy`/`list`) and **10,000 reads** a month, 1 GB storage and
10 GB transfer — and **locks the store for 30 days** if any limit is exceeded (Kite sync stops too: its session lives
there). The app is built around that:

| Guard | Where |
| --- | --- |
| Upload only when the synced data really changed; 10 s debounce | `src/App.jsx` push, `src/lib/cloud.js` |
| Server counts its own writes per India day over a rolling 30 days, inside the state (no extra writes), and roughly counts reads too. ≥ 1,200 writes or ≥ 6,000 reads → devices space out uploads (2 min) and automatic checks (15 min); ≥ 1,800 writes → uploads pause (data stays safe on each device) | `api/_lib/sync.js` |
| One backup write per day, backup list kept in the state (no `list` calls) | `api/_lib/sync.js` |
| Pull at most every 5 min on return to the app, ≤ 40 automatic pulls and 40 automatic Kite syncs per device per day | `src/lib/cloud.js` |
| Kite session cached in the warm function, so most Kite syncs read nothing from Blob | `api/_lib/kite-handlers.js` |

Settings shows the 30-day counts. **Browsing the Blob store in the Vercel dashboard also counts as operations** —
avoid doing it often.

## Kite (Zerodha) daily sync

1. Create a Kite Connect app (Personal) at developers.kite.trade with redirect URL
   `https://<your-domain>/api/kite/callback`.
2. In Vercel → Project → Settings → Environment Variables set `KITE_API_KEY` and `KITE_API_SECRET`
   (optional: `KITE_USER_ID`, your Zerodha client id, to pin the account explicitly).
3. In the app: turn on cloud sync, then Import → *Sync Kite now* and log in. One login a day (tokens expire at 6 AM IST)
   keeps every device syncing on its own.

Logins start inside the app: `/api/kite/start` (needs the passcode) returns Zerodha's login URL carrying a signed,
10-minute `state`, which the callback checks. Only the linked Zerodha account (`KITE_USER_ID`, or the first one that
logged in) can replace the session. NSF² only ever calls Kite's read endpoints (`/trades`, `/portfolio/positions`).

## Security

- `APP_PASSCODE` protects every API call. Use a **passphrase of 12+ characters** — Settings warns if it is short or
  all digits. Wrong guesses wait 600 ms each; an address gets 20 wrong guesses a minute, and 200 a minute across all
  addresses close the door for everyone for that minute. To change it: set the new value in Vercel, redeploy, then on
  each device Settings → Cloud sync shows "Passcode rejected" with a field for the new one (no reconnecting needed).
- Content Security Policy (`security.config.js`, sent by `vercel.json` and baked into the built page): only this site's
  scripts, styles, fonts and API; no inline scripts; no framing. Plus nosniff, `Referrer-Policy: no-referrer`,
  a restrictive `Permissions-Policy` and COOP. Fonts are bundled, so the app makes no third-party requests.
- The passcode is stored on each device you connect (localStorage) so sync works in the background; the CSP is what
  keeps injected code from reading it.
- **Never commit** a real tradebook, the passcode, API keys or personal P&L — that includes commit messages and PR text.
  Tests use synthetic fixtures and the dummy passcode `test-passcode-not-real`.

### Environment variables (Vercel)

| Name | Required | Purpose |
| --- | --- | --- |
| `APP_PASSCODE` | for cloud sync | Passphrase every device uses |
| `BLOB_READ_WRITE_TOKEN` | for cloud sync | Added automatically when the Blob store is connected to the project |
| `KITE_API_KEY`, `KITE_API_SECRET` | for Kite sync | From your Kite Connect app |
| `KITE_USER_ID` | optional | Pins the Zerodha account; otherwise the first login is pinned |

## Operations

- **Deploy:** merge to `main`; Vercel builds and deploys. CI (lint, build, unit and browser suites) runs on every PR.
- **Roll back:** Vercel → Deployments → Instant Rollback. The live cloud copy stays plain JSON that older versions read,
  and each device mirrors its trade data in localStorage (where versions before IndexedDB look) while it fits — about
  1.5M characters, roughly two years at a normal pace — so an older version still finds it. Every save carries a
  sequence number in both places; when you roll forward, a copy changed by the older version is combined with
  IndexedDB's (records from both kept), never swapped in wholesale, and an empty copy never wins. Past the mirror size a
  pre-IndexedDB version would start from an empty journal (and could upload it), so export a backup and turn off cloud
  sync on your devices before rolling back that far.
- **Offline / service worker:** pages load network-first (new deploys show at once) and fall back to the cached app
  after 4 s or when offline. If a service worker ever needed removing, deploy a `sw.js` that calls
  `self.registration.unregister()`.
- **Recovering data:** Settings → Restore backup (file) or Daily cloud backups; on a crash the recovery screen offers
  a backup download straight from the device's storage. If a device can't read its saved data at all, it says so and
  neither saves nor syncs until a reload works, so it can't overwrite the real data with an empty journal.
- **Debugging:** `window.__nsf.data()` (live data), `await window.__nsf.flush()` (save now), `await window.__nsf.sync()`
  (upload now). `localStorage.nsf_sync_timing = '{"push":500}'` shortens sync timings (milliseconds) for testing.

## Development

```bash
npm install
npm run dev            # http://localhost:5173 (no API: cloud and Kite calls fail gracefully)
npm test               # lint + build + unit + browser suites (needs Python 3 + Playwright, see tests/README.md)
```

Node 22, React 19, Vite 8, Recharts 3, `@vercel/blob` 2.

## Known limits and next decisions

- USD prop P&L converts at a fixed ₹100/$.
- Deposits and withdrawals aren't modelled: risk % and the weekly ceiling use the starting capital, not capital now.
- Daily backups are never pruned; gzip keeps that far below 1 GB for many years.
