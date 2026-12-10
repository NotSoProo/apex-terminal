"""Invest (#84 4e, first version): what your holdings made this financial year, after charges and MTF interest: sold
this year (the oldest shares first), the change on what you still hold, charges; Bring in (Console's equity tradebook,
its holdings statement as on 31 March); the year's start said; Today's tile with the same figure; ₹ · R · Hide; a
phone. Made-up figures only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, amt, axe, check, finish, launch, nsf, ready, reset, ist_today, tmp_path

T = ist_today()
FY = dt.date(T.year if T.month >= 4 else T.year - 1, 4, 1)
EVE = FY - dt.timedelta(days=1)
d = lambda k: (FY + dt.timedelta(days=k)).isoformat()
def F(key, sym, side, qty, price, day):
    return {"key": f"kite:NSE:{key}", "source": "kite", "sym": sym, "side": side, "qty": qty, "price": price, "date": day, "time": "10:00",
            "ts": f"{day}T10:00:00", "orderId": f"o{key}", "exchange": "NSE", "segment": "EQ", "expiry": ""}
FILLS = [F("1", "ABC", "buy", 100, 100, d(3)), F("2", "ABC", "sell", 60, 110, d(30)), F("3", "XYZ", "buy", 50, 200, d(40))]
HOLD = [{"sym": "ABC", "exchange": "NSE", "qty": 40, "avg": 100, "last": 105, "close": 104, "dayChange": 1},
        {"sym": "XYZ", "exchange": "NSE", "qty": 50, "avg": 200, "last": 190, "close": 191, "dayChange": -1},
        {"sym": "OLD", "exchange": "NSE", "qty": 10, "avg": 40, "last": 60, "close": 59, "dayChange": 1}]

def charges(buy, sell):  # Zerodha's delivery rate card, as lib/charges.js deliveryChargesOf
    t = buy + sell; ex = t * 0.0000307; sebi = t * 0.000001
    return t * 0.001 + ex + sebi + (ex + sebi) * 0.18 + buy * 0.00015 + (15.34 if sell > 0 else 0)

def seed(pg, at="invest/ledger"):
    pg.goto(BASE); reset(pg)
    live = {"syncedAt": None, "positions": [], "holdings": HOLD}
    pg.evaluate("""([f, k, n]) => { localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_trades', '[]');
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000 })); localStorage.setItem('nsf_kite_live', JSON.stringify(k)); eval(n); }""", [FILLS, live, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(800)

txt = lambda pg, sel: re.sub(r"\s+", " ", pg.inner_text(sel)) if pg.locator(sel).count() else ""
fig = lambda pg, sel: pg.locator(sel).locator(".x").inner_text().strip()

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    # ── the year: sold 60 ABC at 110 (bought at 100), ABC's 40 and XYZ's 50 still held; OLD from before anything here ──
    realised = 60 * 10
    ch = charges(10000, 0) + charges(0, 6600) + charges(10000, 0)
    old_kite = 10 * (60 - 40)   # no statement yet: Kite's average stands in
    held = 40 * 5 + 50 * -10 + old_kite
    check(fig(pg, "[data-invest-realised]") == amt(realised, signed=True), f"sold this year: 60 × (110 − 100) ({fig(pg, '[data-invest-realised]')})")
    check(fig(pg, "[data-invest-unrealised]") == amt(held, signed=True), f"on what you hold: +200 − 500, OLD from Kite's average ({fig(pg, '[data-invest-unrealised]')})")
    check(fig(pg, "[data-invest-charges]") == amt(-ch, signed=True), f"charges: each day's, from the rate card ({fig(pg, '[data-invest-charges]')} vs {amt(-ch, signed=True)})")
    net = pg.inner_text("[data-invest-fy-net]").strip()
    check(net == amt(realised + held - ch, signed=True), f"the year: after charges ({net})")
    gap = txt(pg, "[data-invest-gap='odd']")
    check("OLD (Kite 10, here 0)" in gap and f"as on {EVE.day} Mar" in gap and "Kite's average" in gap, f"OLD predates this year's trades: said, with the statement it needs ({gap[:160]!r})")
    pg.goto(BASE + "invest/activity"); ready(pg); pg.wait_for_timeout(500)
    check(pg.locator(f"[data-activity='sell:ABC:{d(30)}']").count() == 1, "the round trip in Activity (#84 5: it was Closed this year)")
    # ── Today: the same figure ──
    pg.goto(BASE + "today"); ready(pg); pg.wait_for_timeout(600)
    tf = pg.inner_text("[data-today-invest-fy]")
    check(net in tf and "start unknown" in tf, f"Today's Invest tile: the same year, its start unknown ({tf!r})")
    pg.goto(BASE + "invest"); ready(pg); pg.wait_for_timeout(500)
    check(pg.inner_text("[data-invest-fy-fig] b").strip() == net, "Invest's status: the same year (#84 5)")
    pg.locator("[data-invest-bring-open]").click(); pg.wait_for_timeout(300)  # Bring in: the header's sheet (#84 5)
    # ── Bring in: a statement as on another day is refused; 31 March's sets the start ──
    def stmt(name, day, rows):
        path = tmp_path(name)
        lines = [",Client ID,XX0000", f",Equity Holdings Statement as on {day}", ",Summary", "",
                 ",Symbol,ISIN,Sector,Quantity Available,Quantity Discrepant,Quantity Long Term,Quantity Pledged (Margin),Quantity Pledged (Loan),Average Price,Previous Closing Price"]
        lines += [f",{s},INE000,X,{q},0,0,0,0,{a},{c}" for s, q, a, c in rows]
        open(path, "w").write("\n".join(lines) + "\n"); return path
    pg.locator("[data-invest-statement]").set_input_files(stmt("today.csv", T.isoformat(), [("OLD", 10, 40, 50)])); pg.wait_for_timeout(400)
    check(pg.locator("[data-invest-msg='err']").count() == 1 and nsf(pg, "settings").get("investOpening") is None, f"a statement as on today isn't the year's start ({txt(pg, '[data-invest-msg]')[:100]!r})")
    pg.locator("[data-invest-statement]").set_input_files(stmt("eve.csv", EVE.isoformat(), [("OLD", 10, 40, 50)])); pg.wait_for_timeout(500)
    op = nsf(pg, "settings").get("investOpening") or {}
    check(op.get("asOf") == EVE.isoformat() and op.get("lots", {}).get("OLD") == [10, 40, 50], f"31 March's: kept as the year's start ({op})")
    held2 = 40 * 5 + 50 * -10 + 10 * (60 - 50)
    pg.keyboard.press("Escape"); pg.goto(BASE + "invest/ledger"); ready(pg); pg.wait_for_timeout(500)
    check(fig(pg, "[data-invest-unrealised]") == amt(held2, signed=True) and pg.locator("[data-invest-gap]").count() == 0, f"OLD now counts from 31 March's close of 50 ({fig(pg, '[data-invest-unrealised]')})")
    check("Console's statement" in txt(pg, "[data-invest-fy]"), "the start: the statement")
    # ── Bring in: the equity tradebook; again, nothing twice ──
    pg.goto(BASE + "invest"); ready(pg); pg.wait_for_timeout(400); pg.locator("[data-invest-bring-open]").click(); pg.wait_for_timeout(300)
    path = tmp_path("eq.csv")
    open(path, "w").write("symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time\n"
                          f"GHI,INE001,{d(50)},NSE,EQ,EQ,buy,false,20,500,91,9001,{d(50)}T10:00:00\n"
                          f"GHI,INE001,{d(55)},NSE,EQ,EQ,sell,false,20,520,92,9002,{d(55)}T11:00:00\n")
    pg.locator("[data-invest-tradebook]").set_input_files(path); pg.wait_for_timeout(600)
    check("2 new fills" in txt(pg, "[data-invest-msg]"), f"the tradebook: two new fills ({txt(pg, '[data-invest-msg]')!r})")
    pg.locator("[data-invest-tradebook]").set_input_files(path); pg.wait_for_timeout(500)
    check("already here" in txt(pg, "[data-invest-msg]"), "uploaded again: nothing twice")
    pg.keyboard.press("Escape"); pg.goto(BASE + "invest/ledger"); ready(pg); pg.wait_for_timeout(500)
    check(fig(pg, "[data-invest-realised]") == amt(realised + 20 * 20, signed=True), f"GHI's round trip: +400 more ({fig(pg, '[data-invest-realised]')})")
    check(not any(t.get("stockName") == "GHI" for t in nsf(pg, "trades")), "delivery: an investment, never a journal trade")
    # ── the switch ──
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    check("₹" not in txt(pg, "[data-invest-fy]") + txt(pg, "[data-invest-sum]"), "Hide: no amounts")
    pg.locator('header [aria-label="Show amounts as"]').get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(300)
    axe(pg, "Invest's ledger")
    pg.goto(BASE + "invest"); ready(pg); pg.wait_for_timeout(500); axe(pg, "Invest")
    # ── a phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0 and ph.locator("[data-invest-fy-net]").count() == 1, f"a phone: the ledger's year first, nothing wider than it ({w}px)")
    axe(ph, "Invest on a phone")
    b.close()
finish(errs)
