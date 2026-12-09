"""Kite daily-sync flow against mocked /api/data, /api/kite/sync, /api/kite/start and a stand-in Zerodha login page."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, amt, check, finish, launch, FAST_SYNC, ist_today, nse_trading_day, go, tab, book_view
from _seed import future_contract
cloud_box = Cloud()
class _CloudView:
    def __getitem__(self, k): return cloud_box.state
cloud = _CloudView()
kite = {"logged_in": False, "calls": 0}
TODAY = ist_today().isoformat()  # the app's today (India), not the test machine's
CRUDE, GOLD, SILVER = future_contract("CRUDEOIL", 1), future_contract("GOLDM", 2), future_contract("SILVERM", 1)
NATGAS = future_contract("NATURALGAS", 1)

data_handler = cloud_box.handler()

FILLS = [
    {"key": "kite:MCX:9001", "source": "kite", "sym": CRUDE, "side": "sell", "qty": 100, "price": 6400, "date": TODAY, "time": "10:05", "ts": f"{TODAY}T10:05:00", "orderId": "o1", "exchange": "MCX", "segment": "COM"},
    {"key": "kite:MCX:9002", "source": "kite", "sym": CRUDE, "side": "buy", "qty": 100, "price": 6350, "date": TODAY, "time": "13:40", "ts": f"{TODAY}T13:40:00", "orderId": "o2", "exchange": "MCX", "segment": "COM"},
    {"key": "kite:MCX:9003", "source": "kite", "sym": GOLD, "side": "buy", "qty": 10, "price": 72100, "date": TODAY, "time": "14:10", "ts": f"{TODAY}T14:10:00", "orderId": "o3", "exchange": "MCX", "segment": "COM"},
]
POSITIONS = [
    {"sym": GOLD, "exchange": "MCX", "product": "NRML", "qty": 10, "avg": 72100, "last": 72300, "pnl": 2000, "overnight": 0},
    {"sym": SILVER, "exchange": "MCX", "product": "NRML", "qty": -5, "avg": 88000, "last": 87500, "pnl": 2500, "overnight": -5},
]
def kite_handler(route, request):
    kite["calls"] += 1
    if request.headers.get("x-nsf-passcode") != PASS: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    if not kite["logged_in"]: return route.fulfill(json={"needLogin": True})
    body = {"fills": FILLS, "positions": POSITIONS, "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")}
    if kite.get("carry"):  # a long bought before the app's history, sold today; and what Kite says was carried in
        body["fills"] = FILLS + [{"key": "kite:MCX:9010", "source": "kite", "sym": NATGAS, "side": "sell", "qty": 1250, "price": 250, "date": TODAY, "time": "18:05", "ts": f"{TODAY}T18:05:00", "orderId": "o10", "exchange": "MCX", "segment": "COM"}]
        body["carried"] = [{"sym": NATGAS, "exchange": "MCX", "segment": "COM", "product": "NRML", "side": "buy", "qty": 1250, "price": 240, "from": "traded"},
                           {"sym": SILVER, "exchange": "MCX", "segment": "COM", "product": "NRML", "side": "sell", "qty": 5, "price": 88000, "from": "traded"}]
    if kite.get("invest"):  # long-term holdings: a delivery buy, a sale of shares held for years, pledged margin
        body["fills"] = body["fills"] + [
            {"key": "kite:NSE:9020", "source": "kite", "sym": "INFY", "side": "buy", "qty": 50, "price": 1500, "date": TODAY, "time": "10:00", "ts": f"{TODAY}T10:00:00", "orderId": "o20", "exchange": "NSE", "segment": "EQ", "product": "CNC"},
            {"key": "kite:NSE:9021", "source": "kite", "sym": "HDFCBANK", "side": "sell", "qty": 20, "price": 1700, "date": TODAY, "time": "11:00", "ts": f"{TODAY}T11:00:00", "orderId": "o21", "exchange": "NSE", "segment": "EQ", "product": "CNC"}]
        body["positions"] = body["positions"] + [{"sym": "INFY", "exchange": "NSE", "product": "CNC", "qty": 50, "avg": 1500, "last": 1510, "pnl": 500, "overnight": 0}]
        body["holdings"] = [{"sym": "RELIANCE", "exchange": "NSE", "qty": 100, "avg": 2400, "last": 2500, "close": 2480, "pnl": 10000, "dayChange": 20, "pledged": 100},
                            {"sym": "ITC", "exchange": "NSE", "qty": 200, "avg": 450, "last": 440, "close": 445, "pnl": -2000, "dayChange": -5, "pledged": 0, "mtf": 200, "mtfAvg": 450, "mtfMargin": 22500}]
        if kite.get("noMargin"):  # a new MTF buy Kite hasn't given the margin for yet
            body["holdings"].append({"sym": "SBIN", "exchange": "NSE", "qty": 10, "avg": 800, "last": 810, "close": 805, "pnl": 100, "dayChange": 5, "pledged": 0, "mtf": 10, "mtfAvg": 800, "mtfMargin": 0})
        body["margins"] = {"cash": 50000, "collateral": 200000, "span": 120000, "exposure": 40000, "stockCollateral": 200000, "liquidCollateral": 0, "used": 160000}
    return route.fulfill(json=body)
def start_handler(route, request):
    kite["starts"] = kite.get("starts", 0) + 1
    if request.headers.get("x-nsf-passcode") != PASS: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    return route.fulfill(json={"url": "/__zerodha_login?state=signed"})
def zerodha_handler(route, request):  # stands in for kite.zerodha.com → /api/kite/callback → back to the app
    kite["logged_in"] = True
    return route.fulfill(status=302, headers={"location": "/#kite=ok"})

with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1366, "height": 900})
    ctx.route("**/api/data*", data_handler); ctx.route("**/api/kite/sync", kite_handler); ctx.route("**/api/kite/start", start_handler); ctx.route("**/__zerodha_login*", zerodha_handler)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.evaluate("t => localStorage.setItem('nsf_sync_timing', JSON.stringify(t))", FAST_SYNC["nsf_sync_timing"]); pg.reload(); pg.wait_for_timeout(300)
    go(pg, "Import"); pg.wait_for_timeout(200)
    check(pg.get_by_text("Turn on cloud sync").count() >= 1, "Import asks to turn on cloud sync first")
    # connect cloud
    go(pg, "Settings"); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(400)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    # sync → needLogin → login → back with #kite=ok → auto sync
    pg.get_by_role("button", name="Sync Kite now").click()
    pg.wait_for_url("**/#kite=ok", timeout=5000) if False else pg.wait_for_timeout(2500)
    trades = pg.evaluate("window.__nsf.data().trades")
    crude = [t for t in trades if t["stockName"] == CRUDE]
    check(len(crude) == 1 and crude[0]["status"] == "Closed" and round(crude[0]["pnl"]) == 5000, f"crude round trip built from synced fills (pnl {crude and crude[0]['pnl']})")
    gold = [t for t in trades if t["stockName"] == GOLD]
    check(len(gold) == 1 and gold[0]["status"] == "Open", "gold open position built")
    check(pg.evaluate("location.hash") == "", "hash cleared after return from Zerodha")
    check(pg.get_by_text(SILVER).count() >= 1, "warning names the position opened before history")
    tab(pg, "Kite"); book_view(pg, "Dashboard"); pg.wait_for_timeout(300)  # open positions: Kite's page (#84 4b)
    main = pg.inner_text("main")
    check("Open positions · 2" in main, "dashboard shows 2 open positions (1 built + 1 from Kite only)")
    check("+₹2,000" in main or "+₹2.0K" in main, "gold floating P&L from Kite")
    check("not in your trade history yet" in main, "Kite-only position labelled")
    pg.wait_for_timeout(1500)  # uploads wait for a pause in editing; the snapshot rides along with the new fills
    check(cloud["state"] and (cloud["state"]["data"].get("kiteLive") or {}).get("positions"), "Kite snapshot reaches the cloud with the next upload")
    check(cloud_box.puts >= 2, "new fills uploaded")
    # second sync dedupes
    pg.get_by_role("button", name="Sync Kite").click(); pg.wait_for_timeout(600)
    check(pg.get_by_text("nothing new").count() >= 1, "second sync finds nothing new")
    # ── Positions carried in from before the app's history ──
    kite["carry"] = True
    pg.get_by_role("button", name="Sync Kite").click(); pg.wait_for_timeout(700)
    trades = [t for t in pg.evaluate("window.__nsf.data().trades") if t.get("source") == "kite_import"]
    ng = [t for t in trades if t["stockName"] == NATGAS]
    check(len(ng) == 1 and ng[0]["direction"] == "Long" and ng[0]["status"] == "Closed" and round(ng[0]["pnl"]) == 12500 and ng[0].get("carriedIn"),
          f"a long bought before the history and sold today: a closed long, not an open short ({ng and {k: ng[0][k] for k in ('direction', 'status', 'pnl')}})")
    sv = [t for t in trades if t["stockName"] == SILVER]
    check(len(sv) == 1 and sv[0]["direction"] == "Short" and sv[0]["status"] == "Open" and float(sv[0]["entry"]) == 88000, "the carried short still open becomes a trade at Kite's price")
    main = pg.inner_text("main")
    check("Closed in Kite" not in main and "not in your trade history yet" not in main and "held before" in main, "nothing to close by hand; the carried position is labelled")
    check(pg.get_by_text(SILVER).count() >= 1 and pg.locator(".need-row").filter(has_text="import").count() == 0, "no import warning for a carried position Kite priced")
    # ── Investments: holdings, pledged margin; delivery stays out of the journal ──
    pg.evaluate("localStorage.setItem('nsf_settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('nsf_settings') || '{}'), totalCapital: 800000, inrCapital: 800000 }))")
    pg.reload(); pg.wait_for_timeout(800)
    kite["invest"] = True
    pg.get_by_role("button", name="Sync Kite").click(); pg.wait_for_timeout(800)
    trades = [t for t in pg.evaluate("window.__nsf.data().trades") if t.get("source") == "kite_import"]
    check(not [t for t in trades if t["stockName"] in ("INFY", "HDFCBANK")], "a delivery buy and a sale of holdings never become trades (no phantom short)")
    main = pg.inner_text("main")
    check("INFY" not in pg.locator("#open-positions").inner_text(), "the delivery buy isn't an open trading position")
    tab(pg, "Invest")  # the investments card: the Invest tab's (#84 4a; Today has a tile, 4d)
    inv = pg.locator("[data-investments=card]")
    check(inv.count() == 1 and "₹2.00L" in pg.inner_text("main"), "Investments card: holdings worth ₹3.38L, pledged margin ₹2.00L")
    it = inv.inner_text()
    check("Add ₹30.0K in cash" in it and "₹1.10L funding trades" in it, f"₹50K cash pays first, pledged stocks fund ₹1.10L of ₹1.60L: ₹30K over the half ({it[:200]!r})")
    check("cash ₹50.0K" in it and "F&O margin in use ₹1.60L" in it, "the warning shows Kite's own numbers, to check against Kite's Funds page")
    tab(pg, "Today"); go(pg, "Trades")  # the rail's summary and the strip: the journal's
    check("pledged" not in pg.inner_text("nav.sidebar [data-risk=summary]"), "capital hidden: no rupees of the risk base, pledged margin included (ST4)")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    rs = pg.inner_text("nav.sidebar [data-risk=summary]")
    check("Includes ₹2.00L pledged margin" in rs and re.search(r"₹10\.[01]K", rs), f"risk per trade: 1% of (₹8L + the day's trading P&L) + ₹2L pledged ≈ ₹10.1K ({rs[:90]!r})")
    tab(pg, "Invest")
    check(pg.url.endswith("/invest") and pg.locator("h1.page-title").inner_text() == "Invest", "the Invest tab (#84 4a)")
    # MTF first (you hold some): ₹90K of ITC, ₹22.5K yours (4×), ₹67.5K borrowed at 0.04% a day = ₹27
    mtf = pg.locator("[data-mtf=panel]").inner_text()
    check("₹67.5K" in mtf and "₹27 a day" in mtf and "4.0×" in mtf and "₹22.5K" in mtf, f"MTF tab first: your money, what's borrowed, what it costs a day ({mtf[:200]!r})")
    row = pg.locator("[data-mtf-row=ITC]").inner_text()
    check("−8.9% on your money" in row and "−₹2.0K" in row, f"P&L on your money: what leverage multiplies ({row[:240]!r})")
    gone = pg.locator("[data-mtf-row=ITC] [data-mtf=gone]").inner_text()
    check("337.50" in gone and "−23.3% from here" in gone, f"where the loss equals your margin: ₹450 − ₹22.5K/200 ({gone!r})")
    # #84 3e: no call until the stock's margin % is set (a guess from what you put up can call early or late)
    call = pg.locator("[data-mtf-row=ITC] [data-mtf=call]").inner_text()
    check("margin %" in call and "450.00" not in call, f"no % set: it asks for the stock's margin %, no call shown ({call!r})")
    # #84 3d: where the broker calls, before the margin is gone. At 25%: the call is at the ₹450 buy, and at ₹440 the
    # holding needs 25% × ₹88K − (₹88K − ₹67.5K) = ₹1.5K; with nothing free in the account (no net margin) it's all short
    pg.locator("[data-mtf-row=ITC]").get_by_label("Broker's margin %").fill("25"); pg.wait_for_timeout(400)
    call = pg.locator("[data-mtf-row=ITC] [data-mtf=call]").inner_text()
    check("450.00" in call and "1.5K" in call and "squared off" in call, f"call at the buy, and the account's shortfall said ({call!r})")
    check("set when you bought it" in row.lower(), "asks when it was bought, to count the interest before it was synced")
    log = pg.evaluate("window.__nsf.data().settings.mtfLog") or {}
    check(any(v.get("ITC") == 67500 for v in log.values()), f"the sync recorded what's borrowed ({log})")
    bought = (ist_today() - dt.timedelta(days=10))
    start = bought + dt.timedelta(days=1)
    while not nse_trading_day(start): start += dt.timedelta(days=1)  # T+1: weekends and NSE holidays skipped, as the app does
    days = (ist_today() - start).days + 1
    pg.locator("[data-mtf-row=ITC]").get_by_label("Bought on").fill(bought.isoformat()); pg.wait_for_timeout(400)
    row = pg.locator("[data-mtf-row=ITC]").inner_text()
    check(pg.evaluate("window.__nsf.data().settings.mtf.ITC.since") == bought.isoformat() and f"₹{days * 27}" in row and "Interest from" in row,
          f"bought 10 days ago: {days} days of interest at ₹27 ({row[:260]!r})")
    pg.get_by_role("group", name="Investments view").get_by_role("button", name="All holdings").click(); pg.wait_for_timeout(300)
    panel = pg.locator("[data-investments=panel]").inner_text()
    check("RELIANCE" in panel and "Pledged" in panel and "ITC" in panel and "₹3.38L" in panel, "All holdings: what you hold, what's pledged")
    itc = pg.locator("[data-investments=panel] [data-holding=ITC]").inner_text()
    check("MTF" in itc and "200 ×" in itc, f"a stock bought on MTF shows with its full quantity and an MTF tag ({itc[:60]!r})")
    # Yours: ₹3.38L of holdings less the ₹67.5K loan and the interest so far; your own money put in is ₹3.30L − ₹67.5K
    paid = days * 27
    yours = 338000 - 67500 - paid
    own = pg.locator("[data-mtf=own]").inner_text()
    check(f"Yours ₹{yours / 1e5:.2f}L after ₹67.5K borrowed on MTF and ₹{paid} interest not yet debited" in own, f"your own money: the holdings less the loan and its interest ({own!r})")
    head = pg.locator("[data-investments=yours]").inner_text()  # Invest's card, above its panel (#84 4a)
    check(head.split() == [f"₹{yours / 1e5:.2f}L", "yours"], f"the card leads with yours, not the ₹3.38L ({head!r})")
    sm = pg.locator("[data-investments=sum]").inner_text()
    check(f"₹3.38L holdings − ₹67.5K borrowed − ₹{paid} interest" in sm and "1.2× exposure" in sm, f"…shown as a sum you can check, with the exposure ({sm!r})")
    pnl = pg.locator("[data-investments=pnl]").inner_text()
    pct = (8000 - paid) / 262500 * 100
    check("P&L after interest" in pnl and f"+{pct:.1f}%" in pnl and "on your ₹2.62L" in pnl and amt(8000 - paid, signed=True) in pnl,  # the app cuts (₹7,784 reads ₹7.7K), as _nsf.amt does
          f"P&L after interest, on your own ₹2.62L (₹2,62,500) ({pnl!r})")
    card = pg.locator("[data-mtf=card]").inner_text()
    check("MTF interest" in card and "₹27 a day" in card and "this month" in card, f"dashboard card: MTF interest a day, this month ({card!r})")
    check(pg.locator("[data-investments=unknown]").count() == 0, "every loan known: no note")
    # A loan Kite hasn't sized yet isn't guessed: the card says it's left out, until you set its leverage
    kite["noMargin"] = True
    tab(pg, "Kite"); pg.get_by_role("button", name="Sync Kite").click(); pg.wait_for_timeout(800); tab(pg, "Invest")
    note = pg.locator("[data-investments=unknown]")
    check(note.count() == 1 and "1 MTF holding" in note.inner_text() and "₹67.5K borrowed" in pg.locator("[data-investments=sum]").inner_text(),
          f"a loan not known yet: said, not guessed ({note.inner_text() if note.count() else ''!r})")
    pg.locator("[data-mtf-row=SBIN]").get_by_label("Leverage ×").fill("5"); pg.wait_for_timeout(400)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator("[data-investments=unknown]").count() == 0 and "₹73.9K borrowed" in pg.locator("[data-investments=sum]").inner_text(),
          f"leverage set (5×: ₹6.4K of SBIN's ₹8K borrowed): counted ({pg.locator('[data-investments=sum]').inner_text()!r})")
    b.close()
finish(errs)
