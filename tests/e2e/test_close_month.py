"""Closing a month across the books (#84 6), in Review → Month: Do now asks for last month ("0 of 3 books done") and opens
it; each book's row opens below itself (Offline confirmed, a payout's ₹ typed, the funds statement uploaded and said to
reach the month's end, Invest's interest estimated against the actual); Close month only once every book is done, never
"as it stands" for last month; the close saving each book's figures (checked against the hand-worked, made-up numbers)
and showing them; a late tradebook into the closed month tripping the bell (the book, the figure, the difference, "after a
change to its data"), Re-close from the bell quieting it; a saved figure that no longer matches the same data ("an app
update?"), shown on the month with Re-close there; an older month closed as it stands; Hide; axe; and a phone.
Made-up figures only."""
import datetime as dt, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, ist_today, tab, tmp_path

T = ist_today()
def month_shift(d, k):
    m = d.month - 1 + k
    return dt.date(d.year + m // 12, m % 12 + 1, 1)
LM, M3 = month_shift(T, -1), month_shift(T, -3)
LMK, M3K = LM.strftime("%Y-%m"), M3.strftime("%Y-%m")
LMN, M3N = LM.strftime("%B"), M3.strftime("%B")
END = month_shift(T, 0) - dt.timedelta(days=1)
d = lambda day, m=LM: m.replace(day=day).isoformat()

def tr(i, plat, pnl, day, charges=0, **k):
    return {"id": i, "source": "manual", "platform": plat, "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": "Long", "entry": "72000", "stopLoss": "71900",
            "exitPrice": str(72000 + pnl / 10), "qty": "1", "multiplier": 10, "status": "Closed", "date": day, "exitDate": day, "segment": "COM", "entryTime": "10:00",
            "behaviourFlags": [], "combinedCharges": {"totalInr": charges}, "grade": "A", **k}
TRADES = [tr("k1", "Kite", 5000, d(5), 200), tr("k2", "Kite", -1500, d(20), 100), tr("o1", "Offline", 2000, d(8)),
          tr("o3", "Offline", 700, d(9, M3)),  # three months back: closed as it stands
          {"id": "p1", "source": "manual", "platform": "fp1", "cur": "$", "status": "Closed", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD", "entry": "2500",
           "stopLoss": "2490", "exitPrice": "2503", "qty": "1", "multiplier": 100, "pnl": 300, "commission": -7, "swap": 0, "date": d(10), "exitDate": d(10), "entryTime": "09:00", "exitTime": "10:00"}]
SETTINGS = {"totalCapital": 1000000, "accounts": {"Kite": {"startCapital": 800000}, "Offline": {"startCapital": 200000, "share": 100},
                "fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "status": "active", "start": d(1, M3), "split": 80}},
            "ledger": {"pay": {"type": "payout", "account": "fp1", "date": d(25), "amount": 0, "usd": 1250}, "fee": {"type": "fee", "account": "fp1", "date": d(2), "amount": 9000}}}
HEAD = "particulars,posting_date,cost_center,voucher_type,debit,credit,net_balance"
# Console's statement for last month: an AMC charge and a day's MTF interest, its last line before the month's end
STATEMENT = "\n".join([HEAD, "Opening Balance,,,,,,800000.000000",
    f"AMC for Demat Account for 01-04-2026 to 30-06-2026,{d(8)},NSE-EQ - Z,Journal Entry,88.500000,0.000000,799911.500000",
    f"Interest for MTF funded value on {d(16)},{d(16)},NSE-EQ - Z,Journal Entry,40.000000,0.000000,799871.500000",
    "Closing Balance,,,,,,799871.500000"])
TB_H = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date"
TB = lambda rows: TB_H + "\n" + "\n".join(rows) + "\n"
tb_row = lambda sym, date, side, q, p, tid: f"{sym},,{date},MCX,COM,,{side},false,{q},{p},{tid},o{tid},{date}T11:00:00,{END.isoformat()}"

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('personal')); eval(n); }""", [TRADES, SETTINGS, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
data = lambda pg, k: pg.evaluate(f"window.__nsf.data().{k}")
txt = lambda pg, sel: re.sub(r"\s+", " ", pg.inner_text(sel)) if pg.locator(sel).count() else ""
row = lambda pg, rid: pg.locator(f"[data-close='{rid}']")
done = lambda pg, rid: row(pg, rid).get_attribute("data-done")
def bell(pg):
    pg.locator("header").get_by_role("button", name=re.compile("^Notifications")).click(); pg.wait_for_timeout(300)
    return pg.get_by_role("dialog", name="Notifications")

with sync_playwright() as p:
    b = launch(p); errs = []
    stmt, late = tmp_path("statement.csv"), tmp_path("late-tradebook.csv")
    open(stmt, "w").write(STATEMENT)
    open(late, "w").write(TB([tb_row("GOLDM26FUT", d(27), "buy", 1, 72000, "91"), tb_row("GOLDM26FUT", d(27), "sell", 1, 72050, "92")]))
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── Do now asks for last month, and opens it ──
    tab(pg, "Today")
    dn = txt(pg, "[data-today]")
    check(f"Close {LMN}: 0 of 3 books done" in dn, f"Do now: Close {LMN}, 0 of 3 books done")
    pg.get_by_text(f"Close {LMN}: 0 of 3 books done").first.click(); pg.wait_for_timeout(500)
    check(pg.locator(f"[data-review-month='{LMK}']").count() == 1 and pg.locator(f"[data-month-close='{LMK}']").count() == 1, f"…it opens Review → Month on {LMN}")
    ids = pg.evaluate("[...document.querySelectorAll('[data-month-close] [data-close]')].map(e => e.dataset.close + ':' + e.dataset.done)")
    check(ids == ["kite-tradebook:na", "kite-statement:no", "invest-interest:na", "prop-payouts:no", "offline:no"], f"each book's rows, done or not ({ids})")
    check(txt(pg, "[data-close-count]") == "0 of 3", "0 of 3 books (Invest has no MTF in it yet)")
    btn = pg.locator("[data-close-month-btn]")
    check(btn.count() == 1 and btn.is_disabled(), "Close month waits until every book is done")
    check(pg.locator("[data-close-as-is]").count() == 0, "…and last month can't be closed as it stands")
    check(pg.locator("[data-funds-statement], #funds-statement").count() == 0, "(Data's statement card isn't on Review)")
    axe(pg, "Review → Month, to close")

    # ── Offline: confirmed ──
    row(pg, "offline").locator("button.bk-row").click(); pg.wait_for_timeout(250)
    check(row(pg, "offline").locator("button.bk-row").get_attribute("aria-expanded") == "true", "a row opens below itself")
    pg.locator("[data-offline-confirm]").click(); pg.wait_for_timeout(300)
    check(done(pg, "offline") == "yes" and txt(pg, "[data-close-count]") == "1 of 3", "Offline confirmed: 1 of 3")

    # ── Prop: the payout's ₹ ──
    row(pg, "prop-payouts").locator("button.bk-row").click(); pg.wait_for_timeout(250)
    pr = pg.locator("[data-payouts-panel]")
    check("FP 100K · $1,250 on" in txt(pg, "[data-payouts-panel]"), "the payout without its ₹, with its $ and day")
    pr.locator("[data-payout-inr-save]").click(); pg.wait_for_timeout(200)
    check(done(pg, "prop-payouts") == "no", "Save with no ₹ saves nothing")
    pr.locator("input").fill("100000"); pr.locator("[data-payout-inr-save]").click(); pg.wait_for_timeout(350)
    led = data(pg, "settings.ledger")
    check(done(pg, "prop-payouts") == "yes" and led["pay"]["amount"] == 100000 and len([e for e in led.values() if e.get("type") == "payout"]) == 1, "the ₹ goes on that payout, never a second one")

    # ── Kite: the funds statement, said to reach the month's end; Invest's interest with it ──
    row(pg, "kite-statement").locator("button.bk-row").click(); pg.wait_for_timeout(250)
    pg.locator("[data-close-panel='kite-statement'] [data-statement-files]").set_input_files([stmt]); pg.wait_for_timeout(700)
    ask = pg.locator("[data-statement-short]")
    check(ask.count() == 1 and f"Did you download all of {LMN}" in ask.inner_text(), "its lines stop before the month's end: asked")
    ask.get_by_role("button", name=f"Yes, all of {LMN}").click(); pg.wait_for_timeout(400)
    check(done(pg, "kite-statement") == "yes" and done(pg, "invest-interest") == "yes", "the statement done; its MTF interest makes Invest a book to close, done with it")
    row(pg, "invest-interest").locator("button.bk-row").click(); pg.wait_for_timeout(300)
    it = txt(pg, "[data-interest-figs]")
    check("Estimated" in it and "actual ₹40" in it, f"Invest: estimated against the statement's actual ({it})")
    check(txt(pg, "[data-close-count]") == "4 of 4" and not btn.is_disabled(), "4 of 4: Close month is on")

    # ── Close month ──
    btn.click(); pg.wait_for_timeout(500)
    c = data(pg, f"settings.closes['{LMK}']")
    f = {k: v["f"] for k, v in c["books"].items()}
    # Kite: (5,000 − 200) + (−1,500 − 100) − ₹88.50 AMC = 3,111.50 · Prop: 300 − 7 = $293 · Invest: ₹40 of interest
    check(c["by"] == "close" and f["kite"] == {"trades": 2, "net": 3111.5, "charges": 88.5, "deposits": 0, "withdrawals": 0}, f"Kite's figures saved ({f['kite']})")
    check(f["prop"] == {"trades": 1, "net": 293, "payouts": 100000, "fees": 9000}, f"Prop's ({f['prop']})")
    check(f["offline"] == {"trades": 1, "net": 2000} and f["invest"]["interest"] == 40 and f["invest"]["other"] == 0, f"Offline's and Invest's ({f['offline']}, {f['invest']})")
    cl = txt(pg, "[data-month-closed]")
    check("Closed" in cl and pg.locator("[data-closed-book]").count() == 4 and "2 trades" in cl and "1 trade ·" in cl, "the month reads Closed, each book's figures shown")
    check("payouts ₹1.00L" in cl and "net +$293" in cl, f"…Prop's in $ and its ₹ payouts ({cl[:200]})")
    check(pg.locator("[data-close-month-btn]").count() == 0 and pg.locator("[data-reclose]").count() == 0, "no Close month and nothing to re-close")
    axe(pg, "Review → Month, closed")
    tab(pg, "Today")
    check(f"Close {LMN}" not in txt(pg, "[data-today]"), "Do now no longer asks")

    # ── A late tradebook into the closed month trips the bell ──
    pg.wait_for_timeout(1500)
    check(not [x for x in bell(pg).inner_text().split("\n") if "closed:" in x], "the bell: nothing moved yet"); pg.keyboard.press("Escape")
    pg.locator("nav.rail").get_by_role("button", name="Data").click(); pg.wait_for_timeout(400)
    check(pg.locator("#funds-statement").count() == 1 and pg.locator("[data-open-month-close]").count() == 1, "Data: the funds statement, and closing a month points to Review")
    pg.locator("label").filter(has_text="Choose tradebook CSVs").locator("input[type=file]").set_input_files([late]); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="Import all").click(); pg.wait_for_timeout(2200)
    bl = bell(pg)
    note = [x for x in bl.inner_text().split("\n") if f"{LMN} {LM.year} closed:" in x]
    check(len(note) == 1 and "Kite trades moved +1 (was 2, now 3)" in note[0] and "more figure" in note[0] and "after a change to its data" in note[0], f"the bell: the book, the figure, the difference, the data changed ({note})")
    check(bl.locator("[data-need-alt='month-reclose']").count() == 1, "…with Re-close beside it")
    bl.locator("[data-need-alt='month-reclose']").click(); pg.wait_for_timeout(1800)
    check(data(pg, f"settings.closes['{LMK}'].books.kite.f.trades") == 3, "Re-close saves Kite's figures as they are now")
    check(bl.is_visible() and not [x for x in bl.inner_text().split("\n") if "closed:" in x], "…and the note goes, the bell staying open for the rest"); pg.keyboard.press("Escape")

    # ── A figure that no longer matches the same data: the app's maths moved (as after an update) ──
    # (capital shown: your ₹ books' amounts are in ₹ in the bell; hidden, they read in R on screen and the bell names no amount)
    pg.evaluate(f"""() => {{ const s = JSON.parse(localStorage.getItem('nsf_settings')); s.closes['{LMK}'].books.offline.f.net = 1950; localStorage.setItem('nsf_settings', JSON.stringify(s)); localStorage.setItem('nsf_cap_shown', 'true'); }}""")
    pg.reload(); ready(pg); pg.wait_for_timeout(2000)
    note = [x for x in bell(pg).inner_text().split("\n") if f"{LMN} {LM.year} closed:" in x]
    check(len(note) == 1 and "Offline net moved +₹50 (was ₹1.9K, now ₹2.0K)" in note[0] and "data unchanged: an app update?" in note[0], f"the bell: an app update? ({note})")
    pg.get_by_role("dialog", name="Notifications").locator("[data-need='month-drift'] .need-row").click(); pg.wait_for_timeout(600)
    mv = txt(pg, "[data-drift='offline']")
    check(pg.locator(f"[data-review-month='{LMK}']").count() == 1 and "net moved" in mv and "an app update?" in mv, f"Open: the month, with what moved ({mv})")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    check("₹" not in txt(pg, "[data-month-closed]") and "$" not in txt(pg, "[data-month-closed]"), "Hide: no amounts in the close")
    note = [x for x in bell(pg).inner_text().split("\n") if f"{LMN} {LM.year} closed:" in x]
    check(len(note) == 1 and "₹" not in note[0] and "Offline net moved ·" in note[0], f"…nor in the bell ({note})"); pg.keyboard.press("Escape")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(200)
    pg.locator("[data-reclose='offline']").click(); pg.wait_for_timeout(1800)
    check(pg.locator("[data-drift]").count() == 0 and data(pg, f"settings.closes['{LMK}'].books.offline.f.net") == 2000, "Re-close on the month")

    # ── An older month, closed as it stands ──
    pg.goto(BASE + f"review/month/{M3K}"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator(f"[data-review-month='{M3K}']").count() == 1 and pg.locator("[data-close-month-btn]").is_disabled(), f"{M3N}: not every book done")
    pg.locator("[data-close-as-is]").click(); pg.wait_for_timeout(200)
    ask = txt(pg, "[data-close-as-is-ask]")
    check("Offline: confirmed not done" in ask and "Kite" not in ask, f"asked first, naming what isn't done (Kite had nothing that month) ({ask})")
    pg.locator("[data-close-as-is-yes]").click(); pg.wait_for_timeout(400)
    c3 = data(pg, f"settings.closes['{M3K}']")
    check(c3["by"] == "as-is" and "offline" in c3["open"] and c3["books"]["offline"]["f"] == {"trades": 1, "net": 700}, f"closed as it stands, what wasn't done kept ({c3['by']}, {c3.get('open')})")
    check("as it stands" in txt(pg, "[data-month-closed]") and "Not done then" in txt(pg, "[data-month-closed]"), "…and it says so")
    pg.goto(BASE + f"review/month/{T.strftime('%Y-%m')}"); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator("[data-close-later]").count() == 1 and pg.locator("[data-close-month-btn]").count() == 0, "this month: Close month opens once it ends")
    pg.close()

    # ── A phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    ph.goto(BASE + f"review/month/{LMK}"); ready(ph); ph.wait_for_timeout(700)
    row(ph, "prop-payouts").locator("button.bk-row").click(); ph.wait_for_timeout(300)
    wide = ph.evaluate("document.documentElement.scrollWidth")
    check(wide <= 391 and ph.locator("[data-payouts-panel] input").is_visible(), f"[phone] the rows and a panel fit ({wide}px)")
    axe(ph, "phone: Review → Month")
    finish(errs)
