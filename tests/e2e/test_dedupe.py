"""CSV says NSE+FO, Kite API says NFO: the same fill must never count twice. Old stored keys migrate in place."""
import os
from playwright.sync_api import sync_playwright
from _nsf import BASE, FIXTURES, check, finish, launch, read_tradebook, tradebook_totals
CSV = os.path.join(FIXTURES, "fo_tradebook.csv")
ROWS = read_tradebook(CSV)
GROSS = tradebook_totals(ROWS)[0]
DAY = sorted({r["trade_date"] for r in ROWS})[len({r["trade_date"] for r in ROWS}) // 2]   # a day the "API" also delivered
with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(300)
    pg.locator("nav").get_by_role("button", name="Import").click()
    pg.set_input_files("input[type=file][accept*=csv]", CSV); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="Import all").click(); pg.wait_for_timeout(800)
    fills = pg.evaluate("JSON.parse(localStorage.getItem('nsf_fills'))")
    check(all(f["key"].startswith("kite:NFO:") for f in fills), "CSV F&O fills now keyed NFO")
    # Simulate data saved by the old version: NSE keys, a review note, a deleted trade, plus the API copy of one day's fills
    trades = pg.evaluate("JSON.parse(localStorage.getItem('nsf_trades'))")
    old = lambda k: k.replace("kite:NFO:", "kite:NSE:")
    for f in fills: f["key"] = old(f["key"]); f["exchange"] = "NSE"
    tgt = trades[len(trades) // 2]
    gone = next(t for t in trades if t is not tgt and t["stockName"] != tgt["stockName"])
    for t in trades:
        t["fillKeys"] = [old(k) for k in t["fillKeys"]]; t["tradeId"] = old(t["tradeId"])
        if t is tgt: t["stopLoss"] = "123"; t["notes"] = "keep me"
    trades = [t for t in trades if t is not gone]
    ignored = gone["fillKeys"]
    api = [dict(f, key=f["key"].replace("kite:NSE:", "kite:NFO:"), exchange="NFO", via="sync") for f in fills if f["date"] == DAY]
    pg.evaluate("([f, t, i]) => { localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_ignored', JSON.stringify(i)); }",
                [fills + api, trades, ignored])
    pg.reload(); pg.wait_for_timeout(800)
    f2 = pg.evaluate("JSON.parse(localStorage.getItem('nsf_fills'))")
    t2 = pg.evaluate("JSON.parse(localStorage.getItem('nsf_trades'))")
    i2 = pg.evaluate("JSON.parse(localStorage.getItem('nsf_ignored'))")
    check(len(f2) == len(fills), f"double-counted day removed ({len(fills)+len(api)} → {len(f2)})")
    check(all(":NSE:" not in f["key"] for f in f2), "old keys migrated")
    check(all(k.startswith("kite:NFO:") for k in i2), "deleted-trade list migrated")
    check(not any(t["id"] == gone["id"] for t in t2), "deleted trade stays deleted")
    keep = [t for t in t2 if t["id"] == tgt["id"]]
    check(keep and keep[0]["id"] == tgt["id"] and keep[0].get("notes") == "keep me" and keep[0].get("stopLoss") == "123", "review work and id kept")
    g = sum(t["pnl"] for t in t2)
    check(abs(g - (GROSS - gone["pnl"])) < 5, f"gross {g:,.0f} unchanged (minus deleted)")
    # Re-upload the CSV and a fresh API sync of the same day: nothing new
    pg.locator("nav").get_by_role("button", name="Import").click()
    pg.set_input_files("input[type=file][accept*=csv]", CSV); pg.wait_for_timeout(500)
    check(pg.get_by_text("already in the app").count() > 0, "re-upload adds nothing")
    b.close()
finish(errs)
