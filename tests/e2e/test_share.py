"""Offline is half yours (a friend owns the other half): its trades count at your 50% (P&L, charges, net, R, capital),
sizing and the over-risk checks stay on the whole position, and the share is an account setting you can change."""
import re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, check, finish, launch, ready, reset, open_trade
import datetime as dt

D = (dt.date.today() - dt.timedelta(days=1)).isoformat()  # yesterday: on the 1st, last month, so the Dashboard shows all time
# Made up: one lot of crude, long 6,000 → 6,200 (the account made ₹20K), stop 5,980 (₹2K at risk); ₹5,000 a lot
TRADE = {"id": "o1", "source": "manual", "platform": "Offline", "market": "MCX Crude Oil", "stockName": "Crude Oil", "direction": "Long", "entry": "6000",
         "exitPrice": "6200", "stopLoss": "5980", "qty": "1", "multiplier": 100, "status": "Closed", "pnl": 20000, "date": D, "exitDate": D, "entryTime": "10:00", "segment": "COM",
         "grade": "A", "setupTag": "NSS"}
SETTINGS = {"totalCapital": 1000000, "defaultRiskPct": 1}

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1366, "height": 900})
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('personal')); localStorage.setItem('nsf_period', JSON.stringify('all')); eval(n); }""", [[TRADE], SETTINGS, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
    nav = lambda name: pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + name)).first.click()

    # The journal: your half of the money, the whole position for sizing
    nav("Trades"); pg.wait_for_timeout(400)
    row = pg.locator("[data-trade-row]").first
    rt = row.inner_text()
    check("Offline (50% yours)" in rt and "+₹7.5K" in rt, f"the row: 50% yours, your net ₹7.5K (half of ₹20K less ₹5K) ({rt[:160]!r})")
    open_trade(row, wait=300)   # the account's details: under More (JR2)
    det = pg.locator(".trade.open").inner_text()
    check("Your 50% of the account's +₹15.0K" in det and "commission ₹2.5K yours" in det, f"the detail: your half, and the account's own net ({det[:300]!r})")
    risked = row.locator("[data-risked]").get_attribute("data-risked")
    check(risked == "0.10", f"risked: your ₹1K at the stop is 0.1R of ₹10L ({risked})")
    check("over your" not in det, "the whole position's 0.2% is within your risk: no over-risk alert")

    # Capital takes your half
    data = pg.evaluate("window.__nsf.data()")
    nav("Dashboard"); pg.wait_for_timeout(900)
    hero = pg.inner_text(".hero-value").strip()
    check(hero == "+₹7.5K", f"Net P&L: your half ({hero})")

    # The calculator sizes the whole position and shows your part of its risk
    nav("Calculator"); pg.wait_for_timeout(300)
    pg.locator("main").get_by_role("button", name=re.compile("^Offline")).first.click(); pg.wait_for_timeout(200)  # the calculator's, not the rail's (#84)
    check("The whole position; 50% of it is yours." in pg.inner_text("main"), "it says it sizes the whole position")
    pg.get_by_label(re.compile("^Entry")).first.fill("6000"); pg.get_by_label(re.compile("^Stop")).first.fill("5900"); pg.wait_for_timeout(300)
    main = pg.inner_text("main")
    share_line = pg.locator("[data-share-risk]")
    check(share_line.count() == 1 and "your 50%: ₹5.0K" in share_line.inner_text() and "₹10.0K" in main and "10lots" in main.replace(" ", ""),
          "the same lots as before (₹10K, 1% on the whole position), and your 50% of the risk: ₹5K")
    check("your 50% ₹15.0K" in main, "and your half of the target profit")

    # The share is the account's: set it to 100% and the trade is all yours again
    nav("Accounts & capital"); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    off = dlg.locator(".list-row").filter(has=pg.locator(".row-title").filter(has_text=re.compile("^Offline$")))
    check("50% yours" in off.inner_text(), f"the account says it's 50% yours ({off.inner_text()[:120]!r})")
    off.get_by_role("button", name="Edit").click()
    field = dlg.get_by_label(re.compile("^Your share of this account"))
    check(field.input_value() == "50", f"the form has your 50% ({field.input_value()})")
    field.fill("100"); field.press("Enter"); pg.wait_for_timeout(300)
    check(pg.evaluate("window.__nsf.data().settings.accounts.Offline.share") == 100, "saved on the account")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    nav("Dashboard"); pg.wait_for_timeout(900)
    check(pg.inner_text(".hero-value").strip() == "+₹15.0K", "all yours: the full ₹15K")
    b.close()
finish(errs)
