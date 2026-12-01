"""Stops on open positions (#69, #70): a stop past the entry is a trailed one (said so, not refused), breakeven in one
tap while in profit, moving the stop keeps the first one for R, fixing a mistake replaces it, and every save can be
undone. At risk goes by the stop where it stands now. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, nsf, ready, reset

D = dt.date.today().isoformat()
def tr(i, **k):
    return {"id": i, "source": "manual", "platform": "Offline", "cur": "₹", "status": "Open", "date": D, "entryTime": "10:00", "qty": "1", "multiplier": 1,
            "stopLoss": "", "target": "", **k}
TRADES = [tr("sv", market="SILVERM27FEBFUT", stockName="SILVERM27FEBFUT", direction="Short", entry="187533", qty="25", floatingPnl=200000),
          tr("pe", market="NIFTY27DEC26000PE", stockName="NIFTY27DEC26000PE", direction="Long", entry="835", qty="455", stopLoss="400", floatingPnl=11300)]
SETTINGS = {"totalCapital": 10000000, "inrCapital": 10000000, "defaultRiskPct": 1}

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, nudges]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('personal')); eval(nudges); }""", [TRADES, SETTINGS, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
trade = lambda pg, i: next(t for t in nsf(pg, "trades") if t["id"] == i)
row = lambda pg, name: pg.locator("#open-positions ~ * .list-row, .list-row").filter(has_text=name).first

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    strip = pg.locator('[data-risk="strip"]')
    ns = strip.locator(".strip-nostop")
    check(ns.count() == 1 and ns.inner_text().strip().startswith("+1") and "1 open without a stop" in (strip.locator("[data-strip-risk]").get_attribute("title") or ""), f"the short has no stop ({strip.inner_text()!r})")
    sv = row(pg, "SILVERM27FEBFUT")
    # a short's stop below the entry: locked profit, said so and saved, not refused
    sv.get_by_role("button", name="Add stop").click(); pg.wait_for_timeout(200)
    f = pg.locator("[data-add-stop='sv']")
    f.get_by_role("spinbutton").fill("180000"); pg.wait_for_timeout(150)
    check("Past entry: locks in" in f.inner_text() and f.get_by_role("button", name="Save stop").is_enabled(), f"a trailed stop is said so ({f.inner_text()!r})")
    f.get_by_role("button", name="Save stop").click(); pg.wait_for_timeout(300)
    t = trade(pg, "sv")
    check(t.get("stopNow") == "180000" and not t.get("stopLoss"), "saved as where the stop is now (no first stop known)")
    check("SL 1,80,000 locked" in sv.inner_text(), f"the line says it's locked ({sv.inner_text()!r})")
    check("no stop" not in strip.inner_text(), f"At risk: locked profit counts out ({strip.inner_text()!r})")
    # undo
    pg.get_by_role("button", name="Undo").click(); pg.wait_for_timeout(300)
    check(not trade(pg, "sv").get("stopNow"), "Undo puts it back")
    # breakeven in one tap, while in profit
    sv.locator("[data-breakeven]").click(); pg.wait_for_timeout(300)
    check(trade(pg, "sv").get("stopNow") == "187533" and "breakeven" in sv.inner_text(), "Breakeven: one tap, the entry")
    check(sv.locator("[data-breakeven]").count() == 0, "…and the button goes once it's there")
    # the put: move the stop (the first stays for R), then fix a mistake (the first is replaced)
    pe = row(pg, "NIFTY27DEC26000PE")
    pe.get_by_role("button", name="Move stop").click(); pg.wait_for_timeout(200)
    f = pg.locator("[data-add-stop='pe']")
    check(f.get_by_role("spinbutton").input_value() == "400" and "first 400" in f.inner_text(), "editing starts at the stop, the first one named")
    f.get_by_role("spinbutton").fill("600"); f.locator("[data-stop-move]").click(); pg.wait_for_timeout(300)
    t = trade(pg, "pe")
    check(t["stopLoss"] == "400" and t.get("stopNow") == "600", "moved: the first stop kept for R")
    check("SL 600 moved (first 400)" in pe.inner_text(), f"the line says so ({pe.inner_text()!r})")
    pe.get_by_role("button", name="Move stop").click(); pg.wait_for_timeout(200)
    f = pg.locator("[data-add-stop='pe']")
    f.get_by_role("spinbutton").fill("450"); f.locator("[data-stop-fix]").click(); pg.wait_for_timeout(300)
    t = trade(pg, "pe")
    check(t["stopLoss"] == "450" and t.get("stopNow") == "600", "fixed: the first stop replaced, the moved one kept")
    pe.get_by_role("button", name="Move stop").click(); pg.wait_for_timeout(200)
    f = pg.locator("[data-add-stop='pe']")
    f.get_by_role("spinbutton").fill("900")
    check(f.locator("[data-stop-fix]").is_disabled(), "a first stop can't be past the entry: Fix only on the loss side")
    f.get_by_role("button", name="Cancel").click()
    # the calculator's open risk goes by the stop now: the silver at breakeven is neither at risk nor "no stop"
    pg.locator("nav.tabbar").get_by_role("button", name=re.compile("^Calc")).first.click(); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="Offline", exact=True).first.click(); pg.wait_for_timeout(300)
    orisk = pg.locator("[data-open-risk]").inner_text()
    check("no stop" not in orisk and "Unknown" not in orisk, f"Calculator: a stop at breakeven counts as a stop, nothing at risk ({orisk!r})")
    pg.locator("nav.tabbar").get_by_role("button", name=re.compile("^Dashboard")).first.click(); pg.wait_for_timeout(500)
    w = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0, f"no sideways scroll ({w}px)")
    axe(pg, "open positions with stops")
    b.close()
finish(errs)
