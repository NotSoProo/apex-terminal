"""Invest in full (#84 phase 5): the status (your equity, leverage overall against your line, the year after interest,
the MTF position nearest its call as the bar), the dashboard (after interest on your own money with its curve and
return, a period with no record at its start counted from the one before and said), Bring in's holdings statements for
past days (points on the curve, dashed), the Leverage and Sold tiles, Live (the MTF card, every holding, the 50:50
bar), Activity, the Ledger by month, Insights (did borrowing pay, month by month, by stock), the back step and the
browser's Back, Hide, and a phone. Made-up figures only."""
import datetime as dt, re, time
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, amt, axe, check, finish, launch, nsf, ready, reset, ist_today, nse_trading_day, tmp_path

T = ist_today()
FY = dt.date(T.year if T.month >= 4 else T.year - 1, 4, 1)
EVE = FY - dt.timedelta(days=1)
d = lambda k: (FY + dt.timedelta(days=k)).isoformat()
def F(key, sym, side, qty, price, day, product="CNC"):
    return {"key": f"kite:NSE:{key}", "source": "kite", "sym": sym, "side": side, "qty": qty, "price": price, "date": day, "time": "10:00",
            "ts": f"{day}T10:00:00", "orderId": f"o{key}", "exchange": "NSE", "segment": "EQ", "expiry": "", "product": product}
# ABC: 100 bought at 100, 50 sold at 120; XYZ: 10 on MTF at 1,000 (4,000 yours, 6,000 borrowed), now 950
FILLS = [F("1", "ABC", "buy", 100, 100, d(5)), F("2", "XYZ", "buy", 10, 1000, d(20), "MTF"), F("3", "ABC", "sell", 50, 120, d(40))]
HOLD = [{"sym": "ABC", "exchange": "NSE", "qty": 50, "avg": 100, "last": 130, "close": 129, "dayChange": 1},
        {"sym": "XYZ", "exchange": "NSE", "qty": 10, "avg": 1000, "last": 950, "close": 955, "dayChange": -5, "mtf": 10, "mtfAvg": 1000, "mtfMargin": 4000}]

def charges(buy, sell):  # Zerodha's delivery rate card, as lib/charges.js deliveryChargesOf
    t = buy + sell; ex = t * 0.0000307; sebi = t * 0.000001
    return t * 0.001 + ex + sebi + (ex + sebi) * 0.18 + buy * 0.00015 + (15.34 if sell > 0 else 0)

def seed(pg, at="invest", extra=None):
    pg.goto(BASE); reset(pg)
    now = int(time.time() * 1000)
    live = {"syncedAt": now, "holdingsAt": now, "marginsAt": now, "positions": [], "holdings": HOLD,
            "margins": {"cash": 60000, "collateral": 50000, "span": 80000, "exposure": 20000, "net": 30000}}
    s = {"totalCapital": 1000000, "mtf": {"XYZ": {"callPct": 25}}, "mtfLog": {d(21): {"XYZ": 6000}}, **(extra or {})}
    pg.evaluate("""([f, s, k, n]) => { localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_trades', '[]');
      localStorage.setItem('nsf_settings', JSON.stringify(s)); localStorage.setItem('nsf_kite_live', JSON.stringify(k)); eval(n); }""", [FILLS, s, live, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(800)

txt = lambda pg, sel: re.sub(r"\s+", " ", pg.inner_text(sel)) if pg.locator(sel).count() else ""

# the interest so far: 0.04% a day on 6,000 from the trading day after the buy (T+1), as the app counts it
start = dt.date.fromisoformat(d(20)) + dt.timedelta(days=1)
while not nse_trading_day(start): start += dt.timedelta(days=1)
paid = (T - start).days + 1
paid = paid * 6000 * 0.0004
value = 50 * 130 + 10 * 950
yours = value - 6000 - paid

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg, extra={"investLevLine": 2})
    # ── Status ──
    eq = pg.inner_text("[data-invest-equity] b").strip()
    check(eq == amt(yours), f"your equity: holdings less the 6,000 loan and the interest so far ({eq} vs {amt(yours)})")
    lev = pg.inner_text("[data-invest-lev]")
    check(f"{value / yours:.2f}×" in lev and "your line 2.0×" in lev, f"leverage overall: holdings ÷ your equity, against your line ({lev!r})")
    near = txt(pg, "[data-invest-near='XYZ']")
    check("25% of the way" in near and "call at 800.00" in near, f"the bar: XYZ 50 of the 200 from its 1,000 buy to the 800 call (6,000 ÷ 10 × 0.75) ({near!r})")
    fyfig = pg.inner_text("[data-invest-fy-fig] b").strip()
    # ── Dashboard: the year, its curve; a period with no record at its start ──
    pg.locator("[data-invest-dash]").wait_for()
    pg.get_by_role("group", name="Period").get_by_role("button", name="FY").click(); pg.wait_for_timeout(300)
    check(pg.inner_text("[data-invest-net]").strip() == fyfig, f"the dashboard's year is the status's ({fyfig})")
    check(pg.locator("[data-invest-twr]").count() == 1 and re.match(r"^[+−]\d+\.\d%$", pg.inner_text("[data-invest-twr]").strip()), f"the year's own return: time-weighted ({txt(pg, '[data-invest-twr]')!r})")
    pg.get_by_role("group", name="Period").get_by_role("button", name="Month").click(); pg.wait_for_timeout(300)
    check(pg.inner_text("[data-invest-net]").strip() == fyfig and f"Since {EVE.day} Mar" in txt(pg, "[data-invest-since]"),
          f"no record since 31 March: the month counts from it, and says so ({txt(pg, '[data-invest-since]')!r})")
    # ── Tiles ──
    sold = round(50 * 20 - charges(0, 6000) - charges(10000, 0) / 2)  # ₹972.4985
    check(pg.inner_text("[data-stat='Sold'] .bk-fig-l").strip() == "1" and pg.inner_text("[data-invest-sold-net]").strip() == f"+₹{sold}",
          f"Sold this FY: 1, +1,000 less its charges and half the buy's ({txt(pg, '[data-stat=Sold]')!r} vs {amt(sold, signed=True)})")
    check("XYZ 2.5×" in txt(pg, "[data-stat='Leverage']") and pg.locator("[data-stat='Leverage'] .lbar").count() == 1, "the Leverage tile: XYZ's own, and the bar toward your line")
    # ── Live ──
    row = txt(pg, "[data-mtf-row='XYZ']")
    check("₹6.0K" in row and "−₹500" in row and "−12.5% on your money" in row, f"the MTF card: borrowed, P&L −500 on your 4,000 ({row[:240]!r})")
    check(pg.locator("[data-investments=panel] [data-holding]").count() == 2 and pg.locator("[data-invest-cash]").count() == 1, "every holding, and the 50:50 bar")
    # ── Bring in: a statement for a past day puts a point on the curve ──
    pg.locator("[data-invest-bring-open]").click(); pg.wait_for_timeout(300)
    def stmt(name, day, rows):
        path = tmp_path(name)
        lines = [",Client ID,XX0000", f",Equity Holdings Statement as on {day}", ",Summary", "",
                 ",Symbol,ISIN,Sector,Quantity Available,Quantity Discrepant,Quantity Long Term,Quantity Pledged (Margin),Quantity Pledged (Loan),Average Price,Previous Closing Price"]
        lines += [f",{s},INE000,X,{q},0,0,0,0,{a},{c}" for s, q, a, c in rows]
        open(path, "w").write("\n".join(lines) + "\n"); return path
    pg.locator("[data-invest-statements]").set_input_files([stmt("m1.csv", d(30), [("ABC", 100, 100, 110), ("XYZ", 10, 1000, 1020)]), stmt("bad.csv", T.isoformat(), [("ABC", 50, 100, 130)])]); pg.wait_for_timeout(500)
    msg = txt(pg, "[data-invest-msg]")
    check("1 day on the curve" in msg and "isn't a past day" in msg, f"a past day kept, today refused ({msg!r})")
    check(list((nsf(pg, "settings").get("investStatements") or {}).keys()) == [d(30)], "kept by its day")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.get_by_role("group", name="Period").get_by_role("button", name="FY").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-invest-sparse]").count() == 1 and pg.inner_text("[data-invest-net]").strip() == fyfig, "the curve: dashed where days weren't recorded; the year unchanged")
    # ── Activity, Ledger, Insights: a step down, with the way back ──
    pg.locator("[data-invest-activity-link]").click(); pg.wait_for_timeout(400)
    check(pg.url.endswith("/invest/activity") and pg.locator("[data-activity]").count() == 3, f"Activity: the year's 3 buys and sales ({pg.url})")
    check("MTF" in txt(pg, f"[data-activity='buy:XYZ:{d(20)}']"), "the MTF buy said")
    pg.locator("[data-book-back]").click(); pg.wait_for_timeout(300)
    check(pg.url.endswith("/invest") and pg.locator("[data-invest-status]").count() == 1, "the back step: Invest")
    pg.locator("[data-invest-ledger-link]").click(); pg.wait_for_timeout(400)
    led = txt(pg, f"[data-ledger-month='{d(5)[:7]}']")
    apr = charges(10000, 0) * 2 + 20 * 1.18 + 15 * 1.18  # ABC's and XYZ's buys, XYZ's MTF brokerage (₹20 cap) and pledge
    check(pg.url.endswith("/invest/ledger") and amt(-apr, signed=True) in led, f"the Ledger: April's charges from the rate card ({led!r} vs {amt(-apr, signed=True)})")
    check(pg.inner_text("[data-invest-fy-net]").strip() == fyfig, "the Ledger's year: Invest's")
    pg.go_back(); pg.wait_for_timeout(300)
    check(pg.url.endswith("/invest"), "the browser's Back: Invest")
    pg.locator("[data-invest-insights-link]").click(); pg.wait_for_timeout(500)
    bor = txt(pg, "[data-borrow='XYZ']")
    check("60% borrowed" in bor and "made −₹300" in bor, f"did borrowing pay: 60% of XYZ's −500, less its interest ({bor!r})")
    months = [pg.locator("[data-invest-month-row]").nth(i).get_attribute("data-invest-month-row") for i in range(pg.locator("[data-invest-month-row]").count())]
    check(pg.locator("[data-invest-stock]").count() == 2 and months == [f"{FY.isoformat()[:7]}..{T.isoformat()[:7]}"] if T.month != 4 else True,
          f"by stock; month by month: one statement on 1 May isn't any month's end, so April to now is one row ({months})")
    axe(pg, "Invest's insights")
    pg.goto(BASE + "invest/ledger"); ready(pg); pg.wait_for_timeout(400); axe(pg, "Invest's ledger")
    pg.goto(BASE + "invest/activity"); ready(pg); pg.wait_for_timeout(400); axe(pg, "Invest's activity")
    pg.goto(BASE + "invest"); ready(pg); pg.wait_for_timeout(400); axe(pg, "Invest")
    # ── Hide ──
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    check("₹" not in txt(pg, "[data-invest-status]") + txt(pg, "[data-invest-dash]"), "Hide: no amounts in the status or the dashboard")
    check(pg.locator("[data-invest-twr]").count() == 0, "Hide: no return either (a % of your money gives it away)")
    check(not re.search(r"\d% on your money", txt(pg, "[data-mtf-row='XYZ']")) and "%" not in txt(pg, "[data-investments=panel]"), "Hide: no % of your money on the MTF card, no holding's weight")
    # ── a phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    for at in ["invest", "invest/activity", "invest/ledger", "invest/insights"]:
        seed(ph, at, {"investStatements": {d(30): {"ABC": [100, 100, 110], "XYZ": [10, 1000, 1020]}}})
        w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check(w <= 0, f"a phone, /{at}: nothing wider than it ({w}px)")
    seed(ph, "invest")
    axe(ph, "Invest on a phone")
    b.close()
finish(errs)
