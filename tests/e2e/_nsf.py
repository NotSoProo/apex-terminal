"""Shared helpers for the NSF² browser suites.

Environment:
  NSF_BASE    app URL (default http://localhost:4173/, i.e. `npm run build && npx vite preview --port 4173`)
  NSF_CHROME  optional Chromium executable; without it Playwright's own Chromium is used
"""
import csv, collections, datetime as dt, gzip, json, math, os, re, sys, time, uuid
from decimal import Decimal, ROUND_HALF_UP

# The app's day is India's (lib/dates.js today()), so the suites' is too: dt.date.today() in a test or in _seed.py reads
# India's date, even on a runner in UTC between 18:30 and midnight, when the two days differ. Only this process: the
# variable is gone again before the browser starts, so the browser keeps the runner's own time zone.
if hasattr(time, "tzset"):
    _tz = os.environ.get("TZ")
    os.environ["TZ"] = "Asia/Kolkata"; time.tzset()
    if _tz is None: del os.environ["TZ"]
    else: os.environ["TZ"] = _tz

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FIXTURES = os.path.join(ROOT, "tests", "fixtures")
TMP = os.path.join(ROOT, "tests", ".tmp")
BASE = os.environ.get("NSF_BASE", "http://localhost:4173/")
PASSCODE = "test-passcode-not-real"   # mocks only; the real one lives in Vercel and never in this repo

fails = []
counts = {"checks": 0}

def check(cond, msg, quiet=False):
    counts["checks"] += 1
    if not quiet or not cond: print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)

def finish(errors=()):
    errors = [e for e in errors if e]
    if errors: print("page errors:", errors[:5])
    print(f"{counts['checks']} checks, {len(fails)} failed")
    for f in fails: print(" -", f)
    sys.exit(1 if fails or errors else 0)

# The app opens the weekly review by itself on Sundays and the monthly one on the 1st. Suites that aren't about that
# snooze both for the day (a suite can still open them, or clear these keys to test the nudge itself).
NO_NUDGES = """try { const d = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  for (const k of ['nsf_weekly_snooze', 'nsf_monthly_snooze']) if (localStorage.getItem(k) == null) localStorage.setItem(k, JSON.stringify(d)); } catch (e) {}"""

def launch(p):
    """Chromium for the suites. Service workers are off unless a test asks for them (service_workers="allow"):
    the app's offline cache would otherwise sit between the page and the mocked APIs."""
    exe = os.environ.get("NSF_CHROME")
    b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
    new_context, new_page = b.new_context, b.new_page
    def ctx(**kw):
        c = new_context(**{"service_workers": "block", **kw}); c.add_init_script(NO_NUDGES); return c
    def page(**kw):
        pg = new_page(**{"service_workers": "block", **kw}); pg.context.add_init_script(NO_NUDGES); return pg
    b.new_context, b.new_page = ctx, page
    return b

def tmp_path(name):
    os.makedirs(TMP, exist_ok=True)
    return os.path.join(TMP, name)

def axe_source():
    return open(os.path.join(ROOT, "node_modules", "axe-core", "axe.min.js")).read()

def settle(pg, timeout_ms=3000):
    """Wait for running CSS animations to finish (dialogs fade and pop in). Checked mid-fade, half-transparent text
    reads as failing contrast: on a slow CI machine a fixed short wait isn't enough."""
    pg.evaluate("""ms => Promise.race([
        Promise.all(document.getAnimations().filter(a => a.effect?.getTiming?.().iterations !== Infinity).map(a => a.finished.catch(() => {}))),
        new Promise(r => setTimeout(r, ms))])""", timeout_ms)

def axe(pg, label):
    # Injected through DevTools rather than a <script> tag, which the app's Content Security Policy (rightly) refuses
    if not pg.evaluate("typeof window.axe !== 'undefined'"): pg.evaluate(axe_source())
    settle(pg)
    res = pg.evaluate("""async () => { const r = await axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21aa','best-practice'], rules: { region: { enabled: false } } });
      return r.violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, ex: v.nodes.slice(0,2).map(x => x.target.join(' ')) })); }""")
    for v in res: print(f"   axe[{label}] {v['impact']} {v['id']} x{v['n']} {v['ex']}")
    check(not [v for v in res if v["impact"] in ("serious", "critical")], f"axe {label}: no serious/critical violations")

def ready(pg, timeout=15000):
    """Wait until the app has loaded its data and mounted (boot is asynchronous: IndexedDB)."""
    pg.wait_for_function("() => !!window.__nsf", timeout=timeout)

def reset(pg):
    """Fresh app state: clear localStorage and the IndexedDB data store. Waits for the app to finish booting
    first, otherwise its first save could land after the reset."""
    ready(pg)
    # ...and the address back to "/": a screen's own address (#84 phase 3b) would win over what the suite seeds next
    pg.evaluate("() => { localStorage.clear(); localStorage.setItem('nsf_split', 'false'); try { indexedDB.deleteDatabase('nsf'); } catch (e) {} history.replaceState(null, '', '/'); }")

def sheet(row, key, title):
    """Open one of a trade's review sheets (#53: mistakes, what failed, execution, mood, exit) and return the dialog"""
    row.locator(f"[data-sheet-row='{key}']").click(); row.page.wait_for_timeout(150)
    return row.page.get_by_role("dialog", name=title)

def open_trade(row, more=True, wait=250):
    """Open a trade row in the journal, and its More: Finish comes first and the rest (mistakes, bias, execution,
    plan, risk, details, notes) folds under More until the review is done (JR2). No-op on whatever is already open."""
    t = row.locator(".trade-toggle")
    if t.get_attribute("aria-expanded") != "true": t.click(); row.page.wait_for_timeout(wait)
    m = row.locator("[data-more]")
    if more and m.count() and m.get_attribute("aria-expanded") != "true": m.click(); row.page.wait_for_timeout(150)
    return row

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
def ist_today():
    """Today in India, as the app counts it (the machine running the tests may be on UTC: a day behind until 05:30 IST)"""
    return dt.datetime.now(IST).date()

def nse_trading_day(d):
    """A day NSE trades, by the app's own holiday list (src/lib/dates.js NSE_HOLIDAYS), so tests agree with it"""
    if not hasattr(nse_trading_day, "hols"):
        src = open(os.path.join(ROOT, "src", "lib", "dates.js")).read()
        block = src[src.index("NSE_HOLIDAYS = new Set(["):src.index("]);", src.index("NSE_HOLIDAYS"))]
        nse_trading_day.hols = set(re.findall(r'"(\d{4}-\d{2}-\d{2})"', block))
    return d.weekday() < 5 and d.isoformat() not in nse_trading_day.hols

def at_ist_noon(pg):
    """Run this page's clock from noon IST today, so suites that book trades "today" at set times hold at any hour"""
    pg.clock.set_system_time(dt.datetime.combine(ist_today(), dt.time(12, 0), tzinfo=IST))

# ── Moving around the new layout (#84 4a) ──
# The rail on a computer (nav.rail) and the dock on a phone (nav.dock) hold the five tabs; Offline, Tools, Students, Data,
# Accounts and Settings sit in the rail, or in More (the header's ⋯) on a phone. A book's page has Dashboard · Trades
# in its header; Review and Data say which books they show (Your books · Prop).
def _stored(pg, key, default=None):
    v = pg.evaluate("k => localStorage.getItem(k)", key)
    return json.loads(v) if v else default

def tab(pg, label):
    """One of the five tabs: Today, Invest, Kite, Prop, Review (NSF² Learn: Today, Trades, Review)"""
    pg.wait_for_selector("nav.rail, nav.dock", timeout=15000)
    nav = pg.locator("nav.rail") if pg.locator("nav.rail").count() else pg.locator("nav.dock")
    nav.get_by_role("button", name=re.compile("^" + re.escape(label))).first.click(); pg.wait_for_timeout(350)

def more(pg, key):
    """A row outside the tabs: offline, tools, data, accounts, settings; or a tool: calculator, options, prop"""
    pg.wait_for_selector("nav.rail, nav.dock", timeout=15000)
    rail = pg.locator("nav.rail")
    # NSF² Learn (#84 4g): the rail has the three tabs only; everything else is under More in the header
    if rail.count() and not rail.locator('[data-rail="tools"]').count(): rail = pg.locator("nav.rail-none")
    if key in ("calculator", "options", "prop-calc"):
        tool = "prop" if key == "prop-calc" else key
        if rail.count(): rail.locator('[data-rail="tools"]').click(); pg.wait_for_timeout(300); pg.locator(f'[data-tools-page] [data-tool="{tool}"]').click()
        else: pg.locator("header").get_by_role("button", name="More").click(); pg.wait_for_timeout(250); pg.locator(f'[data-more-menu] [data-tool="{tool}"]').click()
    elif rail.count():
        if key == "accounts": rail.get_by_role("button", name="Accounts & capital").click()
        elif key == "settings": rail.get_by_role("button", name="Settings").click()
        else: rail.locator(f'[data-rail="{key}"]').click()
    else:
        pg.locator("header").get_by_role("button", name="More").click(); pg.wait_for_timeout(250); pg.locator(f'[data-more="{key}"]').click()
    pg.wait_for_timeout(400)

def book_view(pg, label):
    """Dashboard or Trades on a book's page: Today and Prop switch in the header; Kite and Offline are one page each
    (#84 4b), their journal a step down from the page's Trades and back with the header's back step"""
    if pg.locator('header [aria-label="Book view"]').count():
        pg.locator('header [aria-label="Book view"]').get_by_role("button", name=label, exact=True).click(); pg.wait_for_timeout(350); return
    if pg.locator("[data-today]").count():  # Today (#84 4d): your ₹ books' journal is its last link
        if label == "Trades": pg.locator("[data-today-all-trades]").click(); pg.wait_for_timeout(350)
        return
    on_sub = pg.locator("[data-book-back]").count() > 0
    if label == "Dashboard":
        if on_sub: pg.locator("[data-book-back]").click(); pg.wait_for_timeout(350)
        return
    if on_sub and _stored(pg, "nsf_page", "") == "trades": return
    if on_sub: pg.locator("[data-book-back]").click(); pg.wait_for_timeout(350)
    pg.locator("[data-book-all-trades]").click(); pg.wait_for_timeout(350)

def open_book(pg, world=None):
    """The page of the book in view: Prop; your ₹ books' remembered one (Kite, Offline, else Today)"""
    world = world or _stored(pg, "nsf_world", "personal")
    if world == "prop":
        if pg.locator("nav.rail").count() and pg.locator("nav.rail").get_by_role("button", name=re.compile("^Prop")).count(): tab(pg, "Prop")
        elif pg.locator("nav.dock").get_by_role("button", name=re.compile("^Prop")).count(): tab(pg, "Prop")
        else: tab(pg, "Today")  # NSF² Learn
        return
    acct = (_stored(pg, "nsf_views", {}) or {}).get("personal")
    if acct == "Kite": tab(pg, "Kite")
    elif acct == "Offline": more(pg, "offline")
    else: tab(pg, "Today")

def go(pg, name):
    """The old sidebar's pages, in the new layout: Dashboard, Trades, Calculator, Import, Review (Daily review), Weekly
    review, Monthly review, Settings, Accounts & capital; or a tab or row by its name"""
    pg.wait_for_selector("nav.rail, nav.dock", timeout=15000)
    if name in ("Dashboard", "Trades"):
        learn = pg.locator("nav.rail, nav.dock").first.get_by_role("button", name=re.compile("^Trades")).count() > 0
        if learn: tab(pg, "Trades" if name == "Trades" else "Today"); return
        if not pg.locator('header [aria-label="Book view"], [data-book], [data-book-back]').count(): open_book(pg)
        book_view(pg, name)
    elif name == "Calculator": more(pg, "prop-calc" if _stored(pg, "nsf_world", "personal") == "prop" else "calculator")
    elif name in ("Import", "Data"): more(pg, "data")
    elif name in ("Review", "Daily review"): review_tab(pg, "Day")
    elif name in ("Weekly review", "Monthly review"): review_tab(pg, "Week" if name.startswith("Weekly") else "Month")
    elif name == "Settings": open_settings(pg)
    elif name.startswith("Accounts"): more(pg, "accounts")
    elif name in ("Offline", "Tools"): more(pg, name.lower())
    else: tab(pg, name)

def set_world(pg, world):
    """The old World switch: the same page, for your books (personal) or Prop"""
    page = _stored(pg, "nsf_page", "dashboard")
    if page in ("review", "import"):
        pg.locator('header [aria-label="Books"]').get_by_role("button", name="Prop" if world == "prop" else "Your books", exact=True).click(); pg.wait_for_timeout(350)
    elif page == "calculator": more(pg, "prop-calc" if world == "prop" else "calculator")
    else:
        open_book(pg, world)
        if page == "trades": book_view(pg, "Trades")

def open_offline(pg):
    """Offline lives under More (#84): the rail on a computer, the header's ⋯ on a phone"""
    more(pg, "offline")

def open_settings(pg):
    """Settings: the rail on a computer; on a phone, and in NSF² Learn, the header's ⋯ (More)"""
    rail = pg.locator("nav.rail")
    if rail.count() and rail.get_by_role("button", name="Settings").count(): rail.get_by_role("button", name="Settings").click()
    else: pg.locator("header").get_by_role("button", name="More").click(); pg.wait_for_timeout(250); pg.locator('[data-more="settings"]').click()
    pg.wait_for_timeout(250)

def add_trade(pg):
    """The + in the header of Kite, Offline and Prop (a book's page: opened first when you're elsewhere)"""
    btn = pg.locator("header [data-add-trade]")
    if not btn.count(): open_book(pg); btn = pg.locator("header [data-add-trade]")
    if not btn.count(): tab(pg, "Kite"); btn = pg.locator("header [data-add-trade]")
    btn.first.click(); pg.wait_for_timeout(250)

def nsf(pg, key):
    """The app's live data (trades, fills, ignored, settings, reviews) via its read-only test hook."""
    return pg.evaluate("k => { const d = window.__nsf && window.__nsf.data(); return d ? d[k] : null; }", key)

# Sync timing for tests: upload half a second after an edit instead of waiting for a long pause
FAST_SYNC = {"nsf_sync_timing": {"push": 400, "pull": 0, "kite": 0}}
def fast_sync_js():
    return "".join(f"localStorage.setItem({json.dumps(k)}, {json.dumps(json.dumps(v))});" for k, v in FAST_SYNC.items())

# ── a mocked /api/data that behaves like api/_lib/sync.js (gzip uploads, etags, conflicts, daily backups) ──
class Cloud:
    def __init__(self, gzip_replies=False):
        self.state = None; self.puts = 0; self.gets = 0; self.unchanged = 0; self.gzipped = 0; self._n = 0
        self.backups = {}  # day → data
        self.gzip_replies = gzip_replies  # answer data with gzip bytes, as the server does for big replies
    def _usage(self): return {"writes30": self.puts, "allowance": 2000, "slow": False, "stopped": False}
    def snapshot(self, day):
        """Keep the current cloud copy as the backup for `day` (the server does this on the first upload of a new day)."""
        self.backups[day] = json.loads(json.dumps(self.state["data"]))
    def _data(self, route, request, body, status=200):
        if self.gzip_replies and request.headers.get("x-nsf-gzip") == "1":
            return route.fulfill(status=status, body=gzip.compress(json.dumps(body).encode()),
                                 headers={"content-type": "application/octet-stream", "x-nsf-encoding": "gzip"})
        return route.fulfill(status=status, json=body)
    def handler(self, offline=lambda: False):
        def h(route, request):
            if offline(): return route.abort()
            if request.headers.get("x-nsf-passcode") != PASSCODE: return route.fulfill(status=401, json={"error": "Wrong passcode"})
            st = self.state
            q = request.url.split("?", 1)[1] if "?" in request.url else ""
            if request.method == "GET" and q.startswith("backups"):
                return route.fulfill(json={"days": sorted(self.backups, reverse=True)})
            if request.method == "GET" and q.startswith("backup="):
                day = q.split("=", 1)[1]
                if day not in self.backups: return route.fulfill(status=404, json={"error": "No backup for that day"})
                return self._data(route, request, {"data": self.backups[day], "updatedAt": day + "T15:00:00.000Z"})
            if request.method == "GET":
                self.gets += 1
                if st and request.headers.get("x-nsf-etag") == st["etag"]:
                    self.unchanged += 1
                    return route.fulfill(json={"unchanged": True, "etag": st["etag"]})
                return self._data(route, request, {"data": st and st["data"], "version": st and st["version"], "updatedAt": st and st["updatedAt"],
                                                   "etag": st and st["etag"], "usage": self._usage()})
            raw = request.post_data_buffer or b""
            if raw[:2] == b"\x1f\x8b": raw = gzip.decompress(raw); self.gzipped += 1
            body = json.loads(raw.decode() or "null")
            if not body.get("force") and st and st["version"] != body.get("baseVersion"):
                return self._data(route, request, {"error": "conflict", **st}, 409)
            self.puts += 1; self._n += 1
            self.state = {"data": body["data"], "version": str(uuid.uuid4()), "updatedAt": "2026-10-12T14:00:00.000Z", "etag": f'"e{self._n}"'}
            return route.fulfill(json={"version": self.state["version"], "updatedAt": self.state["updatedAt"], "etag": self.state["etag"], "usage": self._usage()})
        return h

# ── reference money formatting (mirrors fmtAbs/amt in src/lib/money.js, written independently) ──
def jsfix(x, d): return str(Decimal(x).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP))
def cut(x, d):
    f = 10 ** d
    return f"{math.floor(x * f + 1e-6) / f:.{d}f}"
def fmt_abs(a, cur="₹"):
    if a >= 1e7: return cur + cut(a / 1e7, 2) + "Cr"
    if a >= 1e5: return cur + cut(a / 1e5, 2) + "L"
    if a >= 1e3: return cur + cut(a / 1e3, 1) + "K"
    return cur + str(int(Decimal(a).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
def amt(n, signed=False):
    return ("−" if n < 0 and abs(n) >= 0.5 else "+" if signed and n >= 0.5 else "") + fmt_abs(abs(n))

# ── reference charges per fill (Zerodha rate card, rates by the date of each side) ──
def fo_rates(d):
    if d >= "2026-04-01": return dict(fs=0.0005, os=0.0015, fe=0.0000183, oe=0.0003553)
    if d >= "2024-10-01": return dict(fs=0.0002, os=0.001, fe=0.0000173, oe=0.0003503)
    return dict(fs=0.000125, os=0.000625, fe=0.000019, oe=0.0005)

def read_tradebook(path):
    return list(csv.DictReader(open(path)))

def tradebook_totals(rows):
    """Gross P&L and charges straight from Kite tradebook rows (F&O and MCX), brokerage per executed order."""
    gross = 0.0
    parts = collections.Counter()
    orders = collections.defaultdict(float)
    for r in rows:
        q, p = float(r["quantity"]), float(r["price"])
        v, sell, sym = q * p, r["trade_type"] == "sell", r["symbol"]
        gross += v if sell else -v
        opt = sym[-2:] in ("CE", "PE") and sym[-3].isdigit()
        mcx = r["exchange"] == "MCX"
        orders[(sym, r["order_id"], r["trade_type"], opt, mcx)] += v
        rt = fo_rates(r["trade_date"])
        if mcx:
            parts["stt"] += v * 0.0001 if sell else 0; parts["exchange"] += v * 0.000021; parts["stamp"] += 0 if sell else v * 0.00002
        elif opt:
            parts["stt"] += v * rt["os"] if sell else 0; parts["exchange"] += v * rt["oe"]; parts["stamp"] += 0 if sell else v * 0.00003
        else:
            parts["stt"] += v * rt["fs"] if sell else 0; parts["exchange"] += v * rt["fe"]; parts["stamp"] += 0 if sell else v * 0.00002
        parts["sebi"] += v * 1e-6
    for (_, _, _, opt, _), v in orders.items():
        parts["brokerage"] += 20 if opt else min(20, v * 0.0003)
    parts["gst"] = 0.18 * (parts["brokerage"] + parts["exchange"] + parts["sebi"])
    charges = sum(parts.values())
    return gross, charges, dict(parts)

def round_trips(rows):
    """Closed positions: walk each symbol in time order; a position closes when it returns to flat.
    Returns [{sym, close, pnl, rows}] with the close date and the position's own fills."""
    by = collections.defaultdict(list)
    for r in rows: by[r["symbol"]].append(r)
    out = []
    for sym, rs in by.items():
        pos, cash, mine = 0.0, 0.0, []
        for r in sorted(rs, key=lambda r: (r["order_execution_time"], r["trade_id"])):
            q, v = float(r["quantity"]), float(r["quantity"]) * float(r["price"])
            pos += q if r["trade_type"] == "buy" else -q
            cash += v if r["trade_type"] == "sell" else -v
            mine.append(r)
            if abs(pos) < 1e-9:
                out.append({"sym": sym, "close": r["trade_date"], "pnl": round(cash, 2), "rows": mine})
                cash, mine = 0.0, []
    return out

def window_totals(trips, start, end):
    """Gross, charges and count for positions closed inside [start, end]."""
    inside = [t for t in trips if start <= t["close"] <= end]
    gross = sum(t["pnl"] for t in inside)
    charges = sum(tradebook_totals(t["rows"])[1] for t in inside)
    return gross, charges, len(inside)

def unlock_start(scope):
    """Starting capital locks once the account has trades (#84 3d): tap "Correct a mistake" when it's there."""
    btn = scope.locator("[data-start-unlock]")
    if btn.count():
        btn.first.click()  # the field turns editable; fill() waits for that


def prop_account(pg, name):
    """One prop account (by its name), or "All prop": the journal's chips where they are, else Prop's page (#84 4c),
    where a row opens with its cockpit and Open goes to the account's page; the header's back step is all of Prop"""
    chips = pg.locator('[aria-label="Account filter"]')
    if chips.count():
        chips.get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(500); return
    if pg.locator("[data-prop-page]").count() and pg.locator('[data-prop-page="Prop"]').count() == 0 and pg.locator("[data-book-back]").count():
        pg.locator("[data-book-back]").click(); pg.wait_for_timeout(500)
    if name in ("All prop", "All", "Prop"): return
    row = pg.locator(".acct-row").filter(has=pg.locator(".acct-name .rt", has_text=re.compile(f"^{re.escape(name)}$")))
    if row.count():
        if row.first.locator(".acct-head").get_attribute("aria-expanded") != "true": row.first.locator(".acct-head").click(); pg.wait_for_timeout(300)
        row.first.locator("[data-open-account]").click(); pg.wait_for_timeout(500); return
    if pg.locator("[data-ended]").count():
        if pg.locator("[data-ended]").get_attribute("aria-expanded") != "true": pg.locator("[data-ended]").click(); pg.wait_for_timeout(200)
        pg.locator(".acct-ended .bk-row").filter(has_text=name).first.click(); pg.wait_for_timeout(500)


def insights(pg, book="Kite"):
    """A book's analysis cards, its page's All insights (#84 4b–4d: Today has no dashboard of its own): Kite, Offline"""
    if book == "Offline": open_offline(pg)
    else:
        if _stored(pg, "nsf_world", "personal") != "personal": set_world(pg, "personal")
        tab(pg, book)
    book_view(pg, "Dashboard")  # from its journal, back to the page
    pg.locator("[data-book-insights]").click(); pg.wait_for_timeout(700)

def section(pg, name):
    """A dashboard section: the tab where there are tabs; All insights has every section on one screen"""
    grp = pg.get_by_role("group", name="Dashboard section")
    if grp.count(): grp.get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(300)


def review_tab(pg, name):
    """Review at one of its tabs (#84 4f): Day, Week, Month, Insights, Playbook"""
    if not pg.locator("[data-review-page], [data-insights-head]").count(): tab(pg, "Review")
    pg.get_by_role("group", name="Review").get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(400)
