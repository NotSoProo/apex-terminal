# Tests

| Command | What it checks |
| --- | --- |
| `npm run test:unit` | Logic without a browser: charges, CSV parsing, positions, flags, dates, money, drawdown (`lib`), accounts, capital over time, prop money, plans, plan matching and exact charges (`accounts`), Black-76, implied vol and the options calculator (`options`), sync merge (`merge`), the cloud endpoint against an etag-aware in-memory Blob (`sync`), the Kite endpoints against a fake Zerodha (`kite-handlers`, `kite`), CSP and headers (`security`), the MT5 reader (.xlsx and .html), trades from positions, re-import merging, payouts, the firm's clock, the cockpit maths, challenges and the two worlds (`prop`) |
| `npm run build && npm run test:e2e` | Thirteen browser suites against the built app (starts `vite preview` itself) |
| `npm test` | Lint, build, unit and browser suites — what CI runs on every PR |

The browser suites need Python 3 with `pip install playwright` and `python -m playwright install chromium`
(or set `NSF_CHROME` to an existing Chromium). Run a single suite with `python3 tests/e2e/run_all.py test_charges`.

- **test_calc** recomputes every dashboard number in Python (its own charges and formatting code) for every period × account (Personal in ₹, a prop account in $), before and after adding and deleting a trade, plus max drawdown, the weekly ceiling on Monday's capital and each world's journal totals (₹ in Personal, $ in Prop).
- **test_money**: accounts & capital (deposits, withdrawals, prop fees and payouts, editing and archiving accounts), the Your money card, prop views in $, plans (lock, edit history, a Kite fill linking itself, unlink/relink, logging a manual entry from a plan, not taken), exact Kite charges, chart links under the CSP, and all of it reaching a second device; Accounts & capital per world (Personal: deposits and withdrawals per account tab; Prop: the challenge fee with the account, payouts), and Kite and Offline each with its own starting capital, with risk per trade following the chip.
- **test_options**: the options calculator against an independent Black-76 in Python (premiums at the futures stop and target, lots for the risk, strike table), Kite cross-checks, IV after the move, saved contract details, picking a strike, logging and locking an option plan that keeps the futures levels and links to the Kite option fill, the old options pieces gone, and the phone layout.
- **test_charges** imports a tradebook and checks gross, charges & taxes (each part), net and the custom date range against a calculation done straight from the CSV rows. `NSF_TRADEBOOK=/path/to/your-tradebook.csv` runs the same checks on a real Kite export, locally.
- **test_engine**, **test_dedupe**: partial closes, expiry, settlement, "closed in Kite", re-uploads, and the CSV-vs-API (NSE vs NFO) dedupe migration.
- **test_sync**: two to four devices against a mocked `/api/data` — automatic merging (different trades, same trade different fields, deletions), connect choices, "unchanged" pulls, compressed uploads and replies, cloud backup restore.
- **test_kite**, **test_kite_auto**: Kite daily sync, the signed login flow, background sync and its throttle, and positions carried in from before the history (a long sold today closes as a long; a carried short stays open at Kite's price), and investments (a delivery buy and a sale of holdings kept out of the journal, the Investments card and tab, the 50% cash warning, pledged margin in risk per trade).
- **test_storage**: IndexedDB move-over, years of fills beyond localStorage, edits made right before closing, recovery screen, two-step restore, backups before clearing, refused saves; an add-only file adding trades without replacing anything.
- **test_offline**: service worker, the app opening with no network, no CSP violations, no third-party requests.
- **test_prop**: the Personal | Prop switch, a trade added by hand on the prop account, importing the made-up MT5 report (`fixtures/make_mt5.py`) with its preview and balance check, the hand-added trade taking the exact numbers, re-importing the HTML version, the cockpit's numbers, a payout's rupees, your own daily stop, deleting and re-importing, the prop calculator capped by your stop, passing a phase, and the phone header, the sidebar following the chip (account, All prop by firm, a firm's phases) and the firm chip after a phase pass.
- **test_paste**: pasting the made-up dashboard table (`fixtures/mt5_paste.txt`) on a device in India, desktop and phone: preview, saving, India time vs the firm's day, partial-close exits, the MT5 report upgrading pasted trades in place with the placed stops and kept grades, and pasting again adding nothing. Then FundedNext's table (`fixtures/fn_paste.txt`, days only) and two trades' details (`fixtures/fn_details.txt`): the account picked by the firm, day-only trades, the details filling in the same trades with their times and IDs, and the clock switch.
- **test_risk**: Personal risk per trade in the sidebar and the phone strip, capital hidden until tapped (and in Hide mode), 2.5% per trade + 2.5% per add, a trade with an add allowed both, and prop accounts keeping their own risk.
- **test_app**, **test_review**: import → review → quick add (and edit) → calculator → modals on desktop and phone, axe accessibility, Needs-you, currency-aware prices, the weekly ceiling with open positions.

Suites run with service workers blocked (so route mocks stay in charge) except `test_offline`. Uploads in tests use
`nsf_sync_timing` (see `FAST_SYNC` in `_nsf.py`) so they don't wait for the real 10 s pause. In `wait_for_function`,
pass a function (`"() => …"`): plain expressions need `eval`, which the app's CSP refuses.

Fixtures in `tests/fixtures` are synthetic (`make_fixtures.py` regenerates them byte-for-byte).
**Never commit a real tradebook, passcode or API key**, even though the repo is private. Mocks use a dummy passcode.
