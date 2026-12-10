"""NSF² Learn's layout (#84 4g), on the student build (built and served by test_learn's helpers on :4174): Today (the
day across the prop accounts on each firm's day, the nearest to breach, a card per account with its two lines and what's
left to pass, the review queue, a rule from the Playbook, the money); an account's page a tap away; Trades (their
dashboard, then the journal); Review trimmed to prop (Week's Prop row and no ceiling, Month's payouts); More in the header
(accounts, Data, the Prop calculator, Settings); the three tabs alone in the rail; silver throughout; a phone. Made-up
figures only."""
import datetime as dt, os, re, signal
from playwright.sync_api import sync_playwright
from _nsf import IST, NO_NUDGES, axe, check, finish, launch, ready, reset
from test_learn import BASE, build_and_serve, up, PORT

# the firms' day (it turns over in India's early morning): between midnight and then, today's trades are yesterday's date
D = (dt.datetime.now(IST) - dt.timedelta(hours=5)).date(); d = lambda k=0: (D + dt.timedelta(days=k)).isoformat()
def tr(i, acct, pnl, day=None, **k):
    return {"id": i, "source": "manual", "platform": acct, "cur": "$", "status": "Closed", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD",
            "entry": "2500", "stopLoss": "2490", "exitPrice": "2501", "qty": "1", "multiplier": 100, "pnl": pnl, "commission": 0, "swap": 0,
            "date": day or d(), "exitDate": day or d(), "entryTime": "10:00", "exitTime": "11:00", **k}
TRADES = [tr("p1", "fp1", 300), tr("p2", "fp1", -100, entryTime="12:00"), tr("b1", "bf1", -1500, entryTime="13:00"),
          tr("p3", "fp1", 450, d(-2)), tr("p4", "bf1", -200, d(-3))]
SETTINGS = {"reviewSince": d(-7), "accounts": {
    "fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "status": "active", "start": "2026-01-01", "split": 80},
    "bf1": {"name": "BF 50K", "kind": "prop", "firm": "BrightFunded", "program": "bf-2step", "phase": "p1", "size": 50000, "status": "active", "start": d(-10)}}}
errs = []

def seed(pg, trades=TRADES, settings=SETTINGS, at="prop"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s)); eval(n); }""", [trades, settings, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(700)

def main():
    if up(): raise SystemExit(f"port {PORT} is taken: stop whatever is serving there first")
    srv = build_and_serve()
    try:
        with sync_playwright() as p:
            b = launch(p)
            ctx = b.new_context(viewport={"width": 1440, "height": 1000}, timezone_id="Asia/Kolkata")
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
            seed(pg)
            txt = lambda sel: pg.inner_text(sel) if pg.locator(sel).count() else ""

            # ── the frame: three tabs in the rail, the rest under More in the header; silver ──
            rail = [x.split("\n")[0].strip() for x in pg.locator("nav.rail [data-rail]").all_inner_texts()]
            check(rail == ["Today", "Trades", "Review"] and pg.locator("nav.rail").get_by_role("button", name="Settings").count() == 0 and pg.locator("nav.rail [data-prop=side]").count() == 0,
                  f"the rail: the three tabs alone ({rail})")
            check(pg.locator("h1.page-title").inner_text() == "Today" and pg.locator("header [data-more-btn]").count() == 1 and pg.locator("header [data-bring-in]").count() == 1 and pg.locator("header [data-add-trade]").count() == 1,
                  "Today's header: Bring in, New trade, More")
            accent = pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
            check(accent.lower() == "#c9cdd6", f"silver throughout: the accent ({accent})")

            # ── Today: the day on each firm's day, the nearest ──
            st = txt("[data-prop-today]")
            check("−$1.3K" in st and "3 closed" in st, f"today: −$1.3K over 3 trades (+$300 − $100 on FP, −$1,500 on BF) ({st!r})")
            check("$500" in txt("[data-prop-nearest]") and "BF 50K" in txt("[data-prop-nearest]"), f"nearest: BF 50K, $500 of its $2,000 day left ({txt('[data-prop-nearest]')!r})")
            check(pg.locator("[data-prop-money]").count() == 0 and pg.locator("[data-empty-period], [data-hero-return]").count() == 0, "no FY money figure or dashboard on Today: those are on Trades and below")
            # a card per account, nearest to breach first: its day (with the reset), its overall line, what's left to pass
            names = pg.locator("[data-ac-card] .ac-head .rt").all_inner_texts()
            check(names == ["BF 50K", "FP 100K"], f"a card per account, nearest first ({names})")
            bf = txt("[data-ac-card='bf1']")
            check("$500 left" in bf and re.search(r"resets 0[34]:30 IST", bf) and "$2.3K left" in bf, f"BF 50K: $500 left today, resets at the firm's midnight; $2.3K to its max line (−$1,700 of $4,000) ({bf!r})")
            check("$5.7K to pass" in bf and "2 of 5 trading days" in bf, f"BF 50K: $5.7K to its 8% ($54,000 − $48,300), 2 of its 5 trading days ({bf!r})")
            fp = txt("[data-ac-card='fp1']")
            check("Funded" in fp and "to pass" not in fp and re.search(r"payout|cycle", fp), f"FP 100K, funded: its payout, nothing to pass ({fp!r})")
            # the queue: the account is enough (no "Prop ·")
            q = pg.locator("[data-today-review] [data-review-trade]")
            check(q.count() == 5 and "Prop ·" not in txt("[data-today-review]") and "FP 100K" in txt("[data-today-review]"), f"to review: the 5, each with its account ({q.count()})")
            rule = pg.locator("[data-rule]")
            check(rule.count() == 1 and "Today's rule" in rule.inner_text(), "a rule from the Playbook")
            check("This FY" in txt("main") and pg.locator("[data-book-money]").count() == 1, "the money: payouts − fees this FY")
            check(pg.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0, "Today fits")
            axe(pg, "Learn's Today")

            # an account's page: a tap on its card; back to Today
            pg.locator("[data-ac-card='bf1']").click(); pg.wait_for_timeout(500)
            check(pg.url.endswith("/prop/bf1") and pg.locator("header [data-book-back]").count() == 1 and pg.locator("[data-prop-page='bf1']").count() == 1 and "Max loss" in txt("main"),
                  f"BF 50K's page, its cockpit on top ({pg.url}, back {pg.locator('header [data-book-back]').count()}, page {pg.evaluate('[...document.querySelectorAll(`[data-prop-page]`)].map(e => e.dataset.propPage)')})")
            pg.locator("header [data-book-back]").click(); pg.wait_for_timeout(400)
            check(pg.url.endswith("/prop") and pg.locator("[data-ac-grid]").count() == 1, "back to Today")
            # the rule opens the Playbook
            pg.locator("[data-rule]").click(); pg.wait_for_timeout(400)
            check(pg.url.endswith("/review/playbook") and pg.locator("[data-playbook]").count() == 1, "the rule opens the Playbook")

            # ── Trades: their dashboard, then the journal ──
            pg.locator("nav.rail [data-rail='prop-trades']").click(); pg.wait_for_timeout(500)
            check(pg.locator("h1.page-title").inner_text() == "Trades" and pg.locator("header [data-bring-in]").count() == 1, "Trades: Bring in in the header")
            dash = pg.locator("[data-learn-dash]")
            dash.locator('[aria-label="Period"]').get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(300)
            check("−0.70% of account size" in dash.inner_text(), f"the dashboard on top: all prop, all time −$1,050 (+$650 on FP, −$1,700 on BF) of $150K: −0.70% ({dash.inner_text()[:120]!r})")
            check(pg.locator("[data-trade-row], [data-trade]").count() >= 5 or "XAUUSD" in txt("main"), "then the journal")
            pg.locator('[aria-label="Account filter"]').first.get_by_role("button", name="BF 50K").click(); pg.wait_for_timeout(400)
            check("−$1.7K" in pg.inner_text("[data-learn-dash]"), "one account: the dashboard follows the chips (BF −$1.7K)")
            pg.locator('[aria-label="Account filter"]').first.get_by_role("button", name="All prop").click(); pg.wait_for_timeout(300)
            axe(pg, "Learn's Trades")

            # ── More, in the header: accounts, Data, the Prop calculator, Settings; no Students ──
            pg.locator("header [data-more-btn]").click(); pg.wait_for_timeout(300)
            menu = pg.locator("[data-more-menu]")
            check(all(menu.locator(f'[data-more="{k}"]').count() == 1 for k in ("accounts", "data", "settings")) and menu.locator('[data-tool="prop"]').count() == 1 and menu.locator('[data-more="students"]').count() == 0,
                  "More: the accounts, Data, the Prop calculator, Settings, sync; no Students")
            check("Your prop accounts" in menu.inner_text(), "Accounts, said for a student")
            menu.locator('[data-tool="prop"]').click(); pg.wait_for_timeout(400)
            check("/tools/prop" in pg.url, f"the Prop calculator ({pg.url})")

            # ── Review, trimmed to prop ──
            pg.goto(BASE + "review/week"); ready(pg); pg.wait_for_timeout(500)
            books = pg.evaluate("[...document.querySelectorAll('[data-review-book]')].map(e => e.dataset.reviewBook)")
            check(books in (["prop"], []) and pg.locator("[data-review-ceiling]").count() == 0, f"Week: the Prop row, no ₹ ceiling ({books})")
            pg.goto(BASE + "review/month"); ready(pg); pg.wait_for_timeout(500)
            close = pg.evaluate("[...document.querySelectorAll('[data-month-close] [data-close]')].map(e => e.dataset.close)")
            check(close == ["prop-payouts"] and "Kite" not in txt("[data-month-close]"), f"Month: the payouts alone ({close})")
            pg.goto(BASE + "review"); ready(pg); pg.wait_for_timeout(400)
            pg.get_by_role("group", name="Review").get_by_role("button", name="Insights").click(); pg.wait_for_timeout(500)
            check(pg.url.endswith("/prop/insights") and pg.locator("[data-insights-section]").count() >= 2, f"Insights: theirs, by question ({pg.url})")

            # ── one live account: Today is still Today, and its card opens its page (the pick tells them apart) ──
            seed(pg, trades=[t for t in TRADES if t["platform"] == "bf1"], settings={**SETTINGS, "accounts": {"bf1": SETTINGS["accounts"]["bf1"]}})
            check(pg.locator("[data-ac-card]").count() == 1 and pg.locator("[data-prop-today]").count() == 1, "one account: Today, its card")
            pg.locator("[data-ac-card='bf1'] .ac-head").click(); pg.wait_for_timeout(500)
            check(pg.url.endswith("/prop/bf1") and pg.locator("[data-prop-page='bf1']").count() == 1 and "Max loss" in txt("main") and pg.locator("header [data-book-back]").count() == 1,
                  f"…its page, with the cockpit and the way back ({pg.url})")
            pg.locator("header [data-book-back]").click(); pg.wait_for_timeout(400)
            check(pg.url.endswith("/prop") and pg.locator("[data-ac-card]").count() == 1, "…and back to Today")

            # ── no trades yet: Today asks for them ──
            seed(pg, trades=[])
            check(pg.locator("[data-ac-card]").count() == 2 and pg.locator("[data-bring-in-first]").count() == 1, "no trades yet: the cards, and Bring in your trades")
            pg.locator("[data-bring-in-first]").click(); pg.wait_for_timeout(400)
            check(pg.locator("[data-import-page], main").first.inner_text().find("MT5") >= 0, "Bring in: an MT5 report or a paste")

            # ── a phone ──
            ph = b.new_context(viewport={"width": 390, "height": 844}, timezone_id="Asia/Kolkata", is_mobile=True, has_touch=True).new_page()
            ph.on("pageerror", lambda e: errs.append(str(e)))
            seed(ph)
            dock = [x.split("\n")[0].strip() for x in ph.locator("nav.dock [data-tab]").all_inner_texts()]
            check(dock == ["Today", "Trades", "Review"] and ph.locator("header [data-more-btn]").count() == 1, f"a phone: the three tabs, More in the header ({dock})")
            check(ph.evaluate("document.documentElement.scrollWidth - innerWidth") <= 0 and ph.locator("[data-ac-card]").count() == 2, "a phone: Today fits, a card per account")
            axe(ph, "Learn's Today on a phone")
            b.close()
    finally:
        try: os.killpg(srv.pid, signal.SIGTERM)
        except ProcessLookupError: pass
    finish(errs)

if __name__ == "__main__":
    main()
