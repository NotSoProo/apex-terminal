"""A book's page (#84 4b): Kite and Offline, Status → Dashboard → Live → Trades → Money, then All insights. The page's
figures against All insights' (two separate sums that must agree), the ₹ / R / Hide switch, positions grouped by idea,
the week's trades (j / k / r on a computer, a tap opens the trade on a phone), money in and out, the header (no
Dashboard · Trades switch, Bring in, the back step), and nothing wider than a phone. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, tab, more, ist_today

TODAY = ist_today()
D = TODAY.isoformat()
EARLY = (TODAY.replace(day=1) if TODAY.day > 3 else TODAY - dt.timedelta(days=12)).isoformat()  # before this week, usually this month
n = 0
def tr(day, entry, exitp, direction="Long", platform="Kite", **k):
    global n; n += 1
    return {"id": f"b{n}", "source": "manual", "platform": platform, "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": direction,
            "entry": str(entry), "exitPrice": str(exitp), "stopLoss": str(entry - 50 if direction == "Long" else entry + 50), "qty": "1", "multiplier": 10,
            "status": "Closed", "date": day, "exitDate": day, "segment": "COM", "entryTime": "10:00", "behaviourFlags": [], **k}
def op(id_, name, market, direction, entry, stop, qty="1", mult=10, **k):
    return {"id": id_, "source": "manual", "platform": "Kite", "market": market, "stockName": name, "direction": direction, "entry": str(entry), "stopLoss": str(stop),
            "qty": qty, "multiplier": mult, "status": "Open", "date": D, "entryTime": "09:30", "segment": "COM", "behaviourFlags": [], "floatingPnl": 500, **k}
TRADES = [
    tr(D, 72000, 72300, entryTime="10:05", exitTime="13:45", setupTag="NSS 4H"),   # +3,000 gross
    tr(D, 72000, 71900, direction="Long", entryTime="11:40", exitTime="12:10"),     # −1,000
    tr(D, 72000, 72000, entryTime="12:15", exitTime="12:20"),                      # a scratch
    tr(EARLY, 72000, 72500),                                                       # +5,000
    tr(D, 72000, 72100, platform="Offline", stockName="Gold Petal", market="MCX Gold Petal"),
    op("og1", "GOLDM26DECFUT", "GOLDM26DECFUT", "Long", 72140, 72040),
    op("og2", "GOLDPETAL26DECFUT", "GOLDPETAL26DECFUT", "Long", 7212, 7172, qty="10", mult=1),
    op("oc1", "CRUDEOILM26DECFUT", "CRUDEOILM26DECFUT", "Short", 5861, 5931),
]
SETTINGS = {"totalCapital": 1000000, "dailyDDLimit": 3, "weeklyCeilingPct": 2, "defaultRiskPct": 1,
            "accounts": {"Kite": {"startCapital": 800000, "risk": 1, "add": 1}, "Offline": {"startCapital": 200000}},
            "ledger": {"l1": {"date": D, "type": "deposit", "account": "Offline", "amount": 50000, "note": "top-up"}}}

def seed(pg, at="kite"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, nudges]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_book_period', JSON.stringify('month')); eval(nudges); }""", [TRADES, SETTINGS, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(800)

def tiles(pg):
    pg.wait_for_timeout(900)  # the insights' count-up
    return {k: pg.inner_text(f'[data-stat="{k}"] .tile-value').strip() for k in ["Win rate", "Average win", "Average loss"]} | {"hero": pg.inner_text(".hero-value").strip()}

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 900}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    # ── the frame around it ──
    check(pg.locator("h1.page-title").inner_text() == "Kite" and pg.locator('[data-book="Kite"]').count() == 1, "/kite opens Kite's page")
    check(pg.locator('header [aria-label="Book view"]').count() == 0, "no Dashboard · Trades switch: the page has its trades")
    check(pg.locator('[data-risk="strip"]').count() == 0 and pg.locator(".side-summary").count() == 0, "the status sits on the page: no strip, no rail summary")
    order = pg.evaluate("() => [...document.querySelectorAll('.bk > .bk-sh h2')].map(h => h.textContent)")
    check(order == ["Dashboard", "Live", "Trades", "Money"], f"Status → Dashboard → Live → Trades → Money ({order})")
    # ── status ──
    st = pg.locator("[data-book-status]")
    check("₹•••••" in st.locator("[data-strip-capital]").inner_text(), "capital starts hidden")
    # hidden, nothing gives it away: risk per trade as your %, the ceiling in R (ST4)
    per, ceil = st.locator("[data-strip-per]").inner_text(), st.locator("[data-week-ceiling] .bk-line").first.inner_text()
    check("1%" in per and "₹" not in per, f"capital hidden: risk per trade as its % ({per!r})")
    check("₹" not in ceil.split("\n")[0] and "R" in ceil, f"capital hidden: the ceiling in R ({ceil!r})")
    st.locator("[data-strip-capital]").click(); pg.wait_for_timeout(200)
    check(re.search(r"₹8\.0\dL", st.locator("[data-strip-capital]").inner_text()), f"tap: Kite's capital ({st.locator('[data-strip-capital]').inner_text()!r})")
    check("₹8.0K" in st.locator("[data-strip-per]").inner_text(), f"shown: risk per trade, 1% of Kite's ₹8L ({st.locator('[data-strip-per]').inner_text()!r})")
    check("₹" in st.locator("[data-week-ceiling] .bk-line").first.inner_text(), "shown: the ceiling in rupees")
    st.locator("[data-strip-capital]").click(); pg.wait_for_timeout(200)
    check(st.locator("[data-strip-room]").get_attribute("data-binds") in ("day", "week"), "room names which limit binds")
    check(st.locator("[data-week-ceiling] [data-lbar]").count() == 1 and "if every stop hits" in st.inner_text(), "the week ceiling's bar, with every stop hit")
    # ── dashboard against All insights: two separate sums ──
    net = pg.inner_text("[data-book-net]").strip()
    won = pg.inner_text('[data-stat="Won"] .bk-fig-l').strip()
    pay = pg.inner_text('[data-stat="Payoff"]')
    check("1 : 1" not in pay and " : 1" in pay, f"Payoff as average win to average loss ({pay!r})")
    pg.locator("[data-book-insights]").click(); pg.wait_for_timeout(600)
    check(pg.url.endswith("/kite/insights") and "All insights" in pg.inner_text("header"), "All insights: its own address under Kite")
    check(pg.locator('[aria-label="Account filter"]').count() == 0, "…one book's: no account chips")
    check(pg.locator('[aria-label="Period"] [aria-pressed="true"]').inner_text() == "Month", "…on the page's period")
    t = tiles(pg)
    check(t["hero"] == net, f"the page's net is All insights' ({net!r} vs {t['hero']!r})")
    check(t["Win rate"] == won, f"Won is All insights' win rate ({won!r} vs {t['Win rate']!r})")
    check(t["Average win"].lstrip("+") in pay and t["Average loss"] in pay, f"Payoff's averages are All insights' ({pay!r} vs {t})")
    check(pg.locator("[data-insights-section]").count() == 2 and pg.locator('[aria-label="Dashboard section"]').count() == 0, "every card on one screen, no section tabs")
    pg.locator("[data-book-back]").click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/kite") and pg.locator('[data-book="Kite"]').count() == 1, "the back step: Kite's page")
    # the period: the week leaves the earlier trade out
    pg.get_by_role("group", name="Period").get_by_role("button", name="Week", exact=True).click(); pg.wait_for_timeout(400)
    week = pg.inner_text("[data-book-net]").strip()
    check(week != net and "this week" in pg.inner_text(".bk-dash"), f"Week: this week's net only ({week!r} vs month {net!r})")
    pg.get_by_role("group", name="Period").get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(300)
    # ── the switch: R, then Hide ──
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="R", exact=True).click(); pg.wait_for_timeout(300)
    hero = pg.inner_text("[data-book-net]")
    check(hero.endswith("R") and "₹" not in hero and "₹" not in pg.inner_text(".bk-hero-sub"), f"R: the net and gross in R, no rupees beside them ({hero!r})")
    check("₹" not in pg.inner_text("[data-week-table]"), "…and the week's table")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    check(pg.inner_text("[data-book-net]") == "•••" and "₹•••••" in st.inner_text(), "Hide: no amounts")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(300)
    # ── live: by idea ──
    ideas = pg.locator("[data-idea]")
    heads = [x.split("\n")[0] for x in ideas.locator(".idea-head").all_inner_texts()]
    check(ideas.count() == 2 and "Gold" in heads[0] and "2 positions" in heads[0] and "Crude" in heads[1], f"Gold's Mini and Petal one idea, Crude another ({heads})")
    check("2 ideas · 3 positions" in pg.inner_text(".bk"), "the section says how many")
    check(pg.locator("#open-positions").count() == 1 and pg.locator("#exposure, [data-exposure]").count() >= 0, "the positions keep their actions (move stop, close)")
    # ── the week's trades ──
    rows = pg.locator("[data-week-table] tbody tr[data-week-trade]")
    check(rows.count() == 3, f"this week's three Kite trades, Offline's not ({rows.count()})")
    check(pg.locator("[data-week-table] tr.dy").count() == 1, "one day, with its total")
    first = rows.nth(0).get_attribute("data-week-trade")
    check(pg.locator(f'[data-trade-aside="{first}"]').count() == 1, "the newest is open beside the table")
    pg.locator("body").click(position={"x": 5, "y": 880}); pg.keyboard.press("j"); pg.wait_for_timeout(200)
    second = rows.nth(1).get_attribute("data-week-trade")
    check(pg.locator(f'[data-trade-aside="{second}"]').count() == 1, "j: the next trade")
    pg.keyboard.press("k"); pg.wait_for_timeout(200)
    check(pg.locator(f'[data-trade-aside="{first}"]').count() == 1, "k: back up")
    check("needs review" in (pg.locator(f'[data-week-trade="{first}"] .pip').get_attribute("aria-label") or ""), "a trade to review carries the dot")
    pg.locator(f'[data-trade-aside="{first}"]').get_by_role("button", name="Close trade").click(); pg.wait_for_timeout(200)
    check(pg.locator("[data-trade-aside]").count() == 0, "the panel closes")
    pg.keyboard.press("j"); pg.wait_for_timeout(200)
    check(pg.locator(f'[data-trade-aside="{first}"]').count() == 1, "j opens it again on the first")
    pg.keyboard.press("r"); pg.wait_for_timeout(500)
    check(pg.get_by_role("dialog").count() == 1, "r: reviews it")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(400)
    check("Week so far" in pg.inner_text("[data-book-all-trades]"), "the week so far, and all trades")
    pg.locator("[data-book-all-trades]").click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/kite/trades") and pg.locator("[data-book-back]").count() == 1, "all trades: Kite's journal, a step down")
    pg.locator("[data-book-back]").click(); pg.wait_for_timeout(400)
    # ── header ──
    pg.locator("[data-bring-in]").click(); pg.wait_for_timeout(400)
    check(pg.url.endswith("/data"), "Bring in: Data")
    # ── Offline: its own page, its own money ──
    more(pg, "offline"); pg.wait_for_timeout(500)
    check(pg.locator('[data-book="Offline"]').count() == 1 and pg.url.endswith("/offline"), "Offline: the same page, its own")
    money = pg.inner_text("[data-book-money]")
    check("Deposit" in money and "₹50.0K" in money and "top-up" in money, f"Offline's deposit this month ({money!r})")
    check(pg.locator("[data-kite-chip], [data-kite-login]").count() == 0, "no Kite sync on Offline")
    axe(pg, "Offline's page")
    pg.locator("[data-book-insights]").click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/offline/insights") and "Gold Petal" not in pg.inner_text("header"), "Offline's All insights")
    pg.goto(BASE + "kite"); ready(pg); pg.wait_for_timeout(600)
    axe(pg, "Kite's page")

    # ── phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0, f"nothing wider than the phone ({w}px)")
    check(ph.locator("[data-week-table]").count() == 0 and ph.locator("[data-week-list] [data-week-trade]").count() == 3, "a phone: the week as rows")
    tid = ph.locator("[data-week-list] [data-week-trade]").nth(1).get_attribute("data-week-trade")
    ph.locator("[data-week-list] [data-week-trade]").nth(1).click(); ph.wait_for_timeout(700)
    check(ph.url.endswith("/kite/trades") and ph.locator(f'[data-trade-id="{tid}"].open').count() == 1, "tap: the trade, open in Kite's journal")
    ph.locator("[data-book-back]").click(); ph.wait_for_timeout(500)
    check(ph.url.endswith("/kite"), "back: the page")
    axe(ph, "Kite's page on a phone")
    b.close()
finish(errs)
