"""Kite engine cases behind a P&L gap: partial closes, expired contracts (one settled at 0), positions closed outside the
uploaded dates."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, tmp_path, reset, go, tab, book_view
from _seed import future_contract
LIVE = future_contract("DIXON", 2)   # still trading: only a Kite sync can say it was closed
LIVE_EXPIRY = (dt.date.today() + dt.timedelta(days=60)).isoformat()
H = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date"
rows = [
    "COFORGE26SEPFUT,,2026-09-01,NFO,FO,,buy,false,2375,1992.9,9101,8101,2026-09-01T10:00:00,2026-09-29",
    "DLF26SEPFUT,,2026-09-03,NFO,FO,,buy,false,7600,685.92,9102,8102,2026-09-03T10:00:00,2026-09-29",
    "DLF26SEPFUT,,2026-09-10,NFO,FO,,sell,false,5000,700,9103,8103,2026-09-10T11:00:00,2026-09-29",
    f"{LIVE},,2026-09-11,NFO,FO,,buy,false,400,13094.88,9104,8104,2026-09-11T10:00:00,{LIVE_EXPIRY}",
    "CRUDEOIL26SEP5800CE,,2026-09-10,MCX,COM,,buy,false,100,50,9105,8105,2026-09-10T10:00:00,2026-09-16",  # expires worthless
]
csv_path = tmp_path("engine_case.csv"); open(csv_path, "w").write(H + "\n" + "\n".join(rows) + "\n")
with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("localStorage.setItem('nsf_settings', JSON.stringify({totalCapital: 1000000}))")
    # a Kite sync from today that no longer has DIXON open
    pg.evaluate(f"localStorage.setItem('nsf_kite_live', JSON.stringify({{syncedAt: Date.now(), positions: [], missing: []}}))")
    pg.reload(); pg.wait_for_timeout(400)
    go(pg, "Import")
    pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", csv_path); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="Import all").click(); pg.wait_for_timeout(400)
    tr = pg.evaluate("window.__nsf.data().trades")
    dlf = [t for t in tr if t["stockName"] == "DLF26SEPFUT"]
    closed = [t for t in dlf if t["status"] == "Closed"]; opn = [t for t in dlf if t["status"] == "Open"]
    check(len(closed) == 1 and abs(closed[0]["pnl"] - round((700 - 685.92) * 5000, 2)) < 0.01, f"DLF partial close booked: {closed and closed[0]['pnl']}")
    check(len(opn) == 1 and opn[0]["openQty"] == 2600, "DLF remainder 2600 stays open")
    check(len({t["id"] for t in tr}) == len(tr), "all ids unique")
    check(all(t.get("expiry") for t in tr), "expiry captured from CSV")
    tab(pg, "Kite"); book_view(pg, "Dashboard"); pg.wait_for_timeout(900)  # open positions and Needs you: Kite's page (#84 4b)
    main = pg.inner_text("main")
    check("Expired 29 Sept" in main, "Coforge flagged as expired")
    check("Closed in Kite" in main, "Dixon flagged as closed in Kite")
    pg.locator("header").get_by_role("button", name=re.compile("^Notifications")).click(); pg.wait_for_timeout(300)
    bell = pg.get_by_role("dialog", name="Notifications").inner_text(); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check("need an exit" in bell or "needs an exit" in bell, "the bell lists the missing exits (#84 4d)")
    # settle Coforge at 2100 on expiry
    row = pg.locator("#open-positions .list-row").filter(has_text="COFORGE26SEPFUT")
    row.get_by_role("button", name="Close").click()
    pg.get_by_label("Settlement price").fill("2100")
    check(pg.get_by_label("Exit date").input_value() == "2026-09-29", "exit date defaults to expiry")
    row.get_by_role("button", name="Close trade").click(); pg.wait_for_timeout(500)
    tr = pg.evaluate("window.__nsf.data().trades")
    cof = [t for t in tr if t["stockName"] == "COFORGE26SEPFUT"]
    check(len(cof) == 1 and cof[0]["status"] == "Closed" and abs(cof[0]["pnl"] - round((2100 - 1992.9) * 2375, 2)) < 0.01, f"Coforge settled: {cof and cof[0]['pnl']}")
    check(cof[0]["exitDate"] == "2026-09-29", "settled on expiry date")
    # an option that expired worthless: settled at 0, the whole premium is the loss, and no brokerage on the settlement
    row = pg.locator("#open-positions .list-row").filter(has_text="CRUDEOIL")
    row.get_by_role("button", name="Close").click()
    pg.get_by_label("Settlement price").fill("0")
    check(row.get_by_role("button", name="Close trade").is_enabled(), "0 is a price you can settle at")
    pg.get_by_label("Settlement price").fill("-1")
    check(not row.get_by_role("button", name="Close trade").is_enabled(), "a negative one isn't")
    pg.get_by_label("Settlement price").fill("0")
    row.get_by_role("button", name="Close trade").click(); pg.wait_for_timeout(500)
    crude = [t for t in pg.evaluate("window.__nsf.data().trades") if t["stockName"] == "CRUDEOIL26SEP5800CE"]
    check(len(crude) == 1 and crude[0]["status"] == "Closed" and crude[0]["exitPrice"] == "0" and crude[0]["pnl"] == -5000, f"settled at 0: −₹5,000, not ₹0 ({crude and crude[0]['pnl']})")
    check(crude[0]["exitLegs"][0].get("atExpiry") is True, "its exit is marked as settled at expiry (not an order: no brokerage)")
    check(pg.locator("#open-positions .list-row").filter(has_text="CRUDEOIL").count() == 0, "and it leaves the open positions")
    # re-upload the same CSV: settlement survives, nothing duplicates
    go(pg, "Import")
    pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", csv_path); pg.wait_for_timeout(300)
    check(pg.get_by_text("already in the app").count() > 0, "re-upload adds nothing")
    tr2 = pg.evaluate("window.__nsf.data().trades")
    check(len(tr2) == len(tr), "trade count unchanged after re-upload")
    b.close()
finish(errs)
