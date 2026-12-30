"""Today (#84 4d): how is each book, what must I do now, what's waiting for review. No charts, no strip, no switch: Do
now (only what you can act on now: the rest stays in the bell), a summary per book (Kite with Offline's line, Invest,
Prop; tiles on a phone, columns on a computer, each opening its tab), one review queue across the books. Each figure
against its book's own page. Made-up figures only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, ist_today

D = ist_today().isoformat()
def tr(i, plat, pnl, **k):
    return {"id": i, "source": "manual", "platform": plat, "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": "Long", "entry": "72000", "stopLoss": "71950",
            "exitPrice": str(72000 + pnl / 10), "qty": "1", "multiplier": 10, "status": "Closed", "date": D, "exitDate": D, "segment": "COM", "entryTime": "10:00",
            "behaviourFlags": [], "combinedCharges": {"totalInr": 0}, **k}
TRADES = [
    tr("k1", "Kite", 3000, entryTime="10:05"), tr("k2", "Kite", -1000, entryTime="11:00"),
    {**tr("ko", "Kite", 0, stockName="GOLDM30DECFUT", market="GOLDM30DECFUT", stopLoss="71900"), "status": "Open", "exitPrice": "", "exitDate": "", "floatingPnl": 800},
    tr("o1", "Offline", 500, stockName="Gold Petal", market="MCX Gold Petal"),
    {"id": "p1", "source": "manual", "platform": "fp1", "cur": "$", "status": "Closed", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD", "entry": "2500",
     "stopLoss": "2490", "exitPrice": "2501", "qty": "1", "multiplier": 100, "pnl": 300, "commission": 0, "swap": 0, "date": D, "exitDate": D, "entryTime": "09:00", "exitTime": "10:00"},
]
KITE = {"syncedAt": None, "positions": [], "holdings": [{"sym": "INFY", "qty": 10, "avg": 1500, "last": 1600, "close": 1590, "dayChange": 5}]}
SETTINGS = {"totalCapital": 1000000, "dailyDDLimit": 3, "weeklyCeilingPct": 2, "defaultRiskPct": 1, "reviewSince": "2000-01-01", "reviewReminder": True,
            "accounts": {"Kite": {"startCapital": 800000, "risk": 1}, "Offline": {"startCapital": 200000, "share": 100},
                         "fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "status": "active", "start": "2026-01-01", "split": 80}},
            "ledger": {"f1": {"date": D, "type": "fee", "account": "fp1", "amount": 5000},
                       "w1": {"date": D, "type": "payout", "account": "fp1", "usd": 400}}}  # a payout whose ₹ hasn't been added

def seed(pg, at="today", trades=TRADES):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, k, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_kite_live', JSON.stringify(k)); eval(n); }""", [trades, SETTINGS, KITE, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(800)

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    check(pg.locator("[data-today]").count() == 1 and pg.locator("h1.page-title").inner_text() == "Today", "/today opens Today")
    check(pg.locator('[data-risk="strip"]').count() == 0 and pg.locator('header [aria-label="Book view"]').count() == 0, "no strip, no Dashboard · Trades switch")
    check(pg.locator(".side-summary").count() == 0, "no rail summary: every book's figures are on the page")
    check(pg.locator("svg.recharts-surface").count() == 0 and pg.locator(".hero").count() == 0, "no charts: the combined dashboard is gone")
    hd = pg.inner_text("header .page-date")
    check(any(w in hd for w in ["open till", "opens 17:00", "Markets closed"]), f"the date with what's open ({hd!r})")
    # ── Do now: a prop payout's ₹ to add, though the bell here is your ₹ books' ──
    dn = pg.inner_text("[data-do-now]") if pg.locator("[data-do-now]").count() else ""
    check("Payout of $400" in dn and "add the ₹ received" in dn, f"Do now: the prop payout's ₹ ({dn[:160]!r})")
    check("to review" not in dn and "no stop" not in dn, "…and nothing that can wait (the review, trades without a stop)")
    # ── capital hidden: risk per trade as its %, never rupees beside it (ST4), as Kite's page has it ──
    rk = pg.inner_text("[data-today-risk]")
    check("1%" in rk and "₹" not in rk, f"risk per trade: 1%, no rupees while capital is hidden ({rk!r})")
    # ── each book's figure against its own page ──
    kite = pg.inner_text("[data-today-kite]")
    check(kite == "+₹2.0K", f"Kite booked today: +3,000 − 1,000 ({kite!r})")
    off = pg.inner_text("[data-today-offline]")
    check("+₹500" in off and "1 open" not in off, f"Offline's line: today +₹500, nothing open ({off!r})")
    check(pg.locator("[data-today-ideas] [data-idea]").count() == 1, "Kite's open position under its idea")
    check(pg.locator('[data-today-book="kite"] [data-week-ceiling] [data-lbar]').count() == 1, "the week ceiling's bar")
    inv = pg.inner_text("[data-today-invest]")
    check(inv == "₹16.0K", f"Invest: 10 INFY at ₹1,600 ({inv!r})")
    prop = pg.inner_text("[data-today-prop]")
    check(prop == "−₹5.0K", f"Prop: payouts − fees this FY, the ₹5,000 fee ({prop!r})")
    check(pg.locator('[data-today-account="fp1"]').count() == 1, "Prop's accounts, nearest first")
    # ── one review queue across the books ──
    q = pg.locator("[data-today-review] [data-review-trade]")
    check(q.count() == 4, f"to review: Kite's two, Offline's, Prop's ({q.count()})")
    txt = pg.inner_text("[data-today-review]")
    check("Prop · FP 100K" in txt and "Offline" in txt and "+$300" in txt, "each with its book, in its own money")
    # the daily review's bar is on every screen, Today too: its Review is the one button (DB1), the queue lists what's in it
    check(pg.locator("[data-review-bar]").count() == 1 and pg.locator("[data-today-start-review]").count() == 0, "the review bar's Review, no second button beside the queue")
    pg.locator("[data-review-bar]").get_by_role("button", name="Review").click(); pg.wait_for_timeout(500)
    check(pg.locator("[data-review-mode]").count() == 1, "Review opens the review")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    # ── each summary opens its tab ──
    pg.locator('[data-today-book="kite"] .td-head').click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/kite"), "Kite's summary opens Kite")
    check(pg.inner_text("[data-book-status] [data-strip-day]").split("\n")[1] == "+₹2.5K", "…where Today (all ₹ books) is the same +₹2.5K the status adds up (Kite + Offline)")
    pg.locator("[data-book-status] [data-strip-capital]").click(); pg.wait_for_timeout(300)
    per = pg.inner_text("[data-book-status] [data-strip-per]").split("\n")[1]
    pg.goto(BASE + "today"); ready(pg); pg.wait_for_timeout(500)
    check(per.startswith("₹") and per in pg.inner_text("[data-today-risk]"), f"capital shown: risk per trade in rupees, Kite's page's {per}")
    pg.goto(BASE + "today"); ready(pg); pg.wait_for_timeout(500)
    pg.locator('[data-today-book="prop"] .td-head').click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/prop"), "Prop's summary opens Prop")
    pg.goto(BASE + "today"); ready(pg); pg.wait_for_timeout(500)
    pg.locator('[data-today-book="invest"] .td-head').click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/invest"), "Invest's summary opens Invest")
    pg.goto(BASE + "today"); ready(pg); pg.wait_for_timeout(500)
    # ── the switch ──
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    body = pg.inner_text("[data-today]")
    check("₹2.0K" not in body and "₹16.0K" not in body and "$300" not in body, "Hide: no amounts anywhere on Today")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="R", exact=True).click(); pg.wait_for_timeout(300)
    inv_r = pg.inner_text("[data-today-invest]")
    check(inv_r.endswith("R") and "₹" not in inv_r, f"R: Invest's tile in R too, as the Invest tab ({inv_r!r})")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(300)
    axe(pg, "Today")
    # ── the bell's items open where they're done: a Kite position past expiry opens Kite's page at the open positions ──
    old = {**tr("ox", "Kite", 0, stockName="CRUDEOIL25NOVFUT", market="MCX Crude Oil", expiry="2025-11-19"), "source": "kite_import", "status": "Open", "exitPrice": "", "exitDate": ""}
    seed(pg, trades=TRADES + [old])
    pg.locator("header").get_by_role("button", name=re.compile("^Notifications")).click(); pg.wait_for_timeout(300)
    pg.get_by_role("dialog", name="Notifications").locator("li, .list-row, div").filter(has_text="needs an exit").get_by_role("button", name="Fix").first.click(); pg.wait_for_timeout(700)
    check(pg.url.endswith("/kite") and pg.locator("#open-positions").count() == 1, f"Fix: Kite's page, its open positions ({pg.url})")
    # ── a phone: tiles, nothing wider than it ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0, f"nothing wider than the phone ({w}px)")
    order = ph.evaluate("() => [...document.querySelectorAll('[data-today-book]')].map(e => [e.dataset.todayBook, Math.round(e.getBoundingClientRect().top)]).sort((a, b) => a[1] - b[1]).map(x => x[0])")
    check(order == ["kite", "invest", "prop"], f"a phone: Kite, Invest, Prop ({order})")
    axe(ph, "Today on a phone")
    b.close()
finish(errs)
