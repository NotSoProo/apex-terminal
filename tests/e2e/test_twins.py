"""A Kite position Kite no longer has, and the same trade logged by hand: folded into one (by itself when certain, by
choice otherwise), undone with "Keep both"; and the one-tap "Delete this copy" when you logged it some other way."""
import time
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, check, finish, launch, ready, reset, tab

SYM = "CRUDEOIL26DECFUT"
CARRY = {"key": f"carry:MCX:{SYM}:2026-10-22", "source": "kite_carry", "sym": SYM, "side": "sell", "qty": 500, "price": 6050, "date": "2026-10-22",
         "time": "00:00", "ts": "2026-10-22T00:00:00", "orderId": f"carry:MCX:{SYM}:2026-10-22", "exchange": "MCX", "segment": "COM"}
def mine(entry):
    return {"id": "m1", "source": "manual", "platform": "Kite", "market": "MCX Crude Oil", "stockName": "Crude Oil", "direction": "Short", "entry": entry,
            "exitPrice": "5990", "qty": "5", "multiplier": 100, "status": "Closed", "date": "2026-10-20", "exitDate": "2026-10-27", "entryTime": "10:15",
            "exitTime": "14:05", "stopLoss": "6100", "grade": "A", "setupTag": "NSS", "pnl": 30000, "checklist": {}, "mistakeTag": None}

def seed(pg, trades):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([f, t, at, nudges]) => { localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: at, positions: [] })); localStorage.setItem('nsf_world', JSON.stringify('personal')); eval(nudges); }""",
                [[CARRY], trades, int(time.time() * 1000), NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(900)
    tab(pg, "Kite")  # open positions: Kite's page (#84 4b)
data = lambda pg, k: pg.evaluate(f"window.__nsf.data().{k}")

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1366, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))

    # Not certain (your entry isn't Kite's): the row asks
    seed(pg, [mine("6000")])
    ts = data(pg, "trades")
    check(len(ts) == 2 and any(t["source"] == "kite_import" and t["status"] == "Open" for t in ts), f"two copies to start: Kite's open position and yours ({len(ts)})")
    box = pg.locator("[data-logged-twin]")
    check(box.count() == 1 and "You logged this trade by hand" in box.inner_text() and "6,050" in box.inner_text(), "the row shows your logged trade beside Kite's entry")
    check(pg.locator("#open-positions").get_by_role("button", name="Close").count() == 0, "no Close button while the choice is there")
    box.get_by_role("button", name="Merge").click(); pg.wait_for_timeout(600)
    ts = data(pg, "trades")
    t = ts[0] if len(ts) == 1 else {}
    check(len(ts) == 1 and t.get("source") == "kite_import" and t.get("status") == "Closed" and t.get("exitPrice") == "5990", f"merged: one trade, Kite's record, your exit ({[(x['source'], x['status']) for x in ts]})")
    check(t.get("grade") == "A" and t.get("stopLoss") == "6100" and t.get("setupTag") == "NSS", "your review moved over")
    check(round(t.get("pnl", 0)) == (6050 - 5990) * 500, f"P&L on Kite's entry ({t.get('pnl')})")
    check(any(f.get("via") == "logged" for f in data(pg, "fills")), "your exit kept as a stand-in fill (steps aside for a real one)")
    keep = pg.get_by_role("button", name="Keep both")
    check(keep.count() == 1, "the notice offers 'Keep both'")
    keep.click(); pg.wait_for_timeout(600)
    ts = data(pg, "trades")
    check(len(ts) == 2 and any(x.get("notTwin") for x in ts), "Keep both: both back, yours marked as a different trade")
    check(pg.locator("[data-logged-twin]").count() == 0, "and it isn't offered again")

    # Certain (your entry is Kite's): folded by itself on open
    seed(pg, [mine("6050")])
    ts = data(pg, "trades")
    check(len(ts) == 1 and ts[0]["status"] == "Closed" and ts[0].get("grade") == "A", f"folded by itself: one closed trade with your review ({len(ts)})")
    check(pg.get_by_text("the exit you logged: kept as one trade").count() >= 1, "a notice says what happened")
    check("needs an exit" not in pg.inner_text("main"), "nothing left that needs an exit")

    # Logged some other way: one tap deletes Kite's copy, and it stays deleted
    seed(pg, [])
    check(pg.locator("#open-positions [data-upload-tradebook]").count() == 1, "it asks for the tradebook first")
    pg.locator("#open-positions [data-type-exit]").click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="Delete this copy").click(); pg.wait_for_timeout(600)
    check(len(data(pg, "trades")) == 0 and CARRY["key"] in data(pg, "ignored"), "Kite's copy deleted, and kept out of the next sync")
    b.close()
finish(errs)
