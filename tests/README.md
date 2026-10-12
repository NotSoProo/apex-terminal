# Tests

| Command | What it checks |
| --- | --- |
| `npm run test:unit` | Cloud-sync and Kite API helpers (`api/_lib`) |
| `npm run build && npm run test:e2e` | Nine browser suites against the built app (starts `vite preview` itself) |
| `npm test` | Lint, build, unit and browser suites — what CI runs on every PR |

The browser suites need Python 3 with `pip install playwright` and `python -m playwright install chromium`
(or set `NSF_CHROME` to an existing Chromium). Run a single suite with `python3 tests/e2e/run_all.py test_charges`.

- **test_calc** recomputes every dashboard number in Python (its own charges and formatting code) for every period × account, before and after adding and deleting a trade.
- **test_charges** imports a tradebook and checks gross, charges & taxes (each part), net and the custom date range against a calculation done straight from the CSV rows. `NSF_TRADEBOOK=/path/to/your-tradebook.csv` runs the same checks on a real Kite export, locally.
- **test_engine**, **test_dedupe**: partial closes, expiry, settlement, "closed in Kite", re-uploads, and the CSV-vs-API (NSE vs NFO) dedupe migration.
- **test_kite**, **test_kite_auto**, **test_sync**: Kite daily sync and two-device cloud sync against mocked APIs.
- **test_app**, **test_review**: import → review → quick add → calculator → modals on desktop and phone, axe accessibility, Needs-you, currency-aware prices, the weekly ceiling with open positions.

Fixtures in `tests/fixtures` are synthetic (`make_fixtures.py` regenerates them byte-for-byte).
**This repo is public: never commit a real tradebook, passcode or API key.** Mocks use a dummy passcode.
