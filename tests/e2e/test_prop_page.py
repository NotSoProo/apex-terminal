"""Prop's page (#84 4c): Status (prop money, the nearest account and its line, the next payout) → Dashboard (net with
its % of account size, against All insights' separate sums) → Accounts (nearest to breach first; a tap opens the row
with its cockpit, Open goes to the account's own page) → Trades (the account beside each) → Money (payouts − fees), then
All insights. One account's page, its back step and Back, the ₹/$ · R · Hide switch, and a phone. Made-up figures only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, IST, NO_NUDGES, axe, check, finish, launch, ready, reset, set_world

# the firms' day (it turns over in India's early morning): between midnight and then, today's trades are yesterday's date
D = (dt.datetime.now(IST) - dt.timedelta(hours=5)).date(); d = lambda k=0: (D + dt.timedelta(days=k)).isoformat()
def tr(i, acct, pnl, day=None, **k):
    return {"id": i, "source": "manual", "platform": acct, "cur": "$", "status": "Closed", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD",
            "entry": "2500", "stopLoss": "2490", "exitPrice": "2501", "qty": "1", "multiplier": 100, "pnl": pnl, "commission": 0, "swap": 0,
            "date": day or d(), "exitDate": day or d(), "entryTime": "10:00", "exitTime": "11:00", **k}
TRADES = [tr("p1", "fp1", 300, entryTime="09:00"), tr("p2", "fp1", -100, entryTime="12:00"),
          tr("b1", "bf1", -1500, entryTime="13:00"),
          {**tr("o1", "fp1", 0), "status": "Open", "exitPrice": "", "exitDate": "", "pnl": None}]
SETTINGS = {"reviewSince": "2099-01-01", "accounts": {
    "fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "status": "active", "start": "2026-01-01", "split": 80, "order": 20},
    "bf1": {"name": "BF 50K", "kind": "prop", "firm": "BrightFunded", "program": "bf-2step", "phase": "p1", "size": 50000, "status": "active", "start": d(-3), "order": 21},
    "old": {"name": "Old 10K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "p1", "size": 10000, "status": "failed", "start": "2026-02-01", "order": 22}},
    "ledger": {"f1": {"date": d(), "type": "fee", "account": "bf1", "amount": 5000}}}

def seed(pg, at="prop"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_book_period', JSON.stringify('month')); eval(n); }""", [TRADES, SETTINGS, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(800)

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    check(pg.locator('[data-prop-page="Prop"]').count() == 1 and pg.locator("h1.page-title").inner_text() == "Prop", "/prop opens Prop's page")
    check(pg.locator('header [aria-label="Book view"]').count() == 0 and pg.locator('[aria-label="Account filter"]').count() == 0, "no switch, no account chips: the accounts are on the page")
    check(pg.locator("[data-prop=side]").count() == 0, "the rail's Prop summary is on the page now")
    order = pg.evaluate("() => [...document.querySelectorAll('.bk > .bk-sh h2')].map(h => h.textContent)")
    check(order[:4] == ["Dashboard", "Accounts", "Live", "Trades"] and order[-1] == "Money", f"Status → Dashboard → Accounts → Live → Trades → Money ({order})")
    # ── status ──
    st = pg.locator("[data-book-status]")
    check("BF 50K" in st.locator("[data-prop-nearest]").inner_text(), "nearest: BF 50K, down $1,500 of its day's 4% ($2,000)")
    check("$500" in st.locator("[data-prop-nearest]").inner_text(), f"…$500 left ({st.locator('[data-prop-nearest]').inner_text()!r})")
    line = st.locator("[data-prop-line]").inner_text()
    check("today's line" in line and "75%" in line, f"its day's line, 75% used ({line!r})")
    check("−₹5.0K" in st.locator("[data-prop-money]").inner_text(), f"prop money this FY: the ₹5,000 fee ({st.locator('[data-prop-money]').inner_text()!r})")
    # ── dashboard against All insights ──
    net = pg.inner_text("[data-book-net]").strip()
    check(net == "−$1.3K", f"net: +$300 − $100 − $1,500 ({net!r})")
    sub = pg.inner_text(".bk-hero-sub")
    check("−0.81% of account size" in sub, f"as a % of the accounts' sizes, $160K, as the prop dashboard always took it ({sub!r})")
    won = pg.inner_text('[data-stat="Won"] .bk-fig-l').strip()
    pg.locator("[data-book-insights]").click(); pg.wait_for_timeout(900)
    check(pg.url.endswith("/prop/insights"), "All insights on Prop: /prop/insights")
    check(pg.inner_text(".hero-value").strip() == net and pg.inner_text('[data-stat="Win rate"] .tile-value').strip() == won, "the page's net and Won are All insights'")
    pg.locator("[data-book-back]").click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/prop"), "back: Prop's page")
    # ── accounts ──
    rows = pg.locator(".acct-row")
    ids = [rows.nth(i).get_attribute("data-account") for i in range(rows.count())]
    check(ids == ["bf1", "fp1"], f"nearest to breach first ({ids})")
    check("1 ended" in pg.inner_text("[data-ended]"), "the failed account folds into ended")
    rows.nth(0).locator(".acct-head").click(); pg.wait_for_timeout(400)
    check(pg.locator("#cockpit-bf1").count() == 1 and rows.nth(0).locator(".acct-head").get_attribute("aria-expanded") == "true", "a tap opens the row with its cockpit")
    pg.locator('[data-open-account="bf1"]').click(); pg.wait_for_timeout(600)
    check(pg.url.endswith("/prop/bf1") and pg.locator('[data-prop-page="bf1"]').count() == 1, "Open BF 50K: its own page")
    check(pg.locator("#cockpit-bf1").count() == 1 and pg.locator(".acct-row").count() == 0, "…with its cockpit on top, no account list")
    check("BF 50K" in pg.inner_text("header .page-date"), "the header names it, with a back step")
    check(pg.inner_text("[data-book-net]").strip() == "−$1.5K", "its own net")
    pg.go_back(); pg.wait_for_timeout(600)
    check(pg.url.endswith("/prop") and pg.locator('[data-prop-page="Prop"]').count() == 1, "Back: all of Prop again")
    pg.go_forward(); pg.wait_for_timeout(600)
    pg.locator("[data-book-back]").click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/prop"), "the back step: all of Prop")
    # ── trades, money, the switch ──
    t = pg.inner_text("[data-week-table]")
    check("FP 100K" in t and "BF 50K" in t, "the week's trades say which account")
    money = pg.inner_text("[data-book-money]")
    check("Payouts − fees" in money and "−₹5.0K" in money, f"this month: the fee ({money!r})")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="R", exact=True).click(); pg.wait_for_timeout(300)
    hero = pg.inner_text("[data-book-net]")
    check(hero.endswith("R") and "$" not in hero and "$" not in pg.inner_text(".bk-hero-sub"), f"R: no dollars beside it ({hero!r})")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    check(pg.inner_text("[data-book-net]") == "•••" and "₹" not in st.inner_text() and "$" not in st.inner_text(), "Hide: no amounts, rupees or dollars")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="$", exact=True).click(); pg.wait_for_timeout(300)
    axe(pg, "Prop's page")
    pg.goto(BASE + "prop/insights/fp1"); ready(pg); pg.wait_for_timeout(600)
    check("All insights" in pg.inner_text("header") and "FP 100K" in pg.inner_text("header"), "/prop/insights/fp1: one account's insights")
    # ── phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0, f"nothing wider than the phone ({w}px)")
    check(ph.locator(".acct-row").count() == 2 and ph.locator("[data-week-list]").count() == 1, "a phone: the accounts and the week as rows")
    axe(ph, "Prop's page on a phone")
    b.close()
finish(errs)
