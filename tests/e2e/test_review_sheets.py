"""The review's picked-from-a-list fields (#53, step 1): under More, Mistakes, What failed?, Execution, How I felt and Exit
reason each show only what's picked, and open a sheet (a bottom sheet on a phone). Several mistakes per trade; a trade
saved with one mistake keeps it; a single pick closes its sheet; the Dashboard's Top mistakes counts every mistake."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, open_trade, ready, reset, sheet

T = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date().isoformat()
OLD = "Moved stop wider / no stop"
def tr(i, **k):
    base = dict(id=i, date=T, exitDate=T, status="Closed", direction="Long", qty="1", source="manual", setupTag="", grade="",
                entryTime="10:00", exitTime="10:30", behaviourFlags=[], checklist={})
    base.update(k); return base
SEED = [
    tr("a", platform="Kite", market="Nifty 50", stockName="NIFTY", multiplier=65, entry="25000", exitPrice="24950", stopLoss="24980", pnl=-3250, segment="FO", mistakeTag=OLD),
    tr("b", platform="Offline", market="MCX Gold Mini", stockName="Gold Mini", multiplier=10, entry="72000", exitPrice="72300", stopLoss="71900", pnl=3000, segment="COM", entryTime="11:00", exitTime="11:40"),
]
def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("v => { localStorage.setItem('nsf_trades', JSON.stringify(v)); localStorage.setItem('nsf_settings', JSON.stringify({ reviewV2From: '2099-01-01', totalCapital: 2000000 })); }", SEED)
    pg.reload(); ready(pg); pg.wait_for_timeout(400)
def T_(pg, i): return next(t for t in nsf(pg, "trades") if t["id"] == i)
def nav(pg, name): pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + name)).first.click(); pg.wait_for_timeout(300)
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text())

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg); nav(pg, "Trades")
    a = open_trade(pg.locator("[data-trade-id='a']"))
    rows = a.locator("[data-review-sheets]")
    check(rows.count() == 1 and [a.locator("[data-sheet-row]").nth(i).get_attribute("data-sheet-row") for i in range(a.locator("[data-sheet-row]").count())] == ["mistakes", "failed", "execution", "mood", "exitType"],
          "under More: mistakes, what failed, execution, mood, exit reason, each a row")
    check(OLD in txt(a.locator("[data-sheet-row='mistakes']")), "a trade saved with one mistake shows it")
    check(txt(a.locator("[data-sheet-row='execution']")).endswith("Add") and txt(a.locator("[data-sheet-row='mood']")).endswith("Add"), "nothing picked: Add")
    check(a.get_by_label("Mistake", exact=True).count() == 0, "no dropdown: one mistake isn't the limit any more")

    # several mistakes, in a sheet
    m = sheet(a, "mistakes", "Mistakes")
    check(m.count() == 1 and m.get_by_role("button", name=OLD).get_attribute("aria-pressed") == "true", "the sheet opens with the trade's mistake ticked")
    m.get_by_role("button", name="Booked profit too early (fear)").click(); m.get_by_role("button", name="Increased size after a loss").click(); pg.wait_for_timeout(200)
    t = T_(pg, "a")
    check(t.get("mistakes") == [OLD, "Booked profit too early (fear)", "Increased size after a loss"] and t.get("mistakeTag") == OLD, f"three ticked, the first kept for older data ({t.get('mistakes')})")
    m.get_by_role("button", name="Increased size after a loss").click(); pg.wait_for_timeout(200)
    check(T_(pg, "a").get("mistakes") == [OLD, "Booked profit too early (fear)"], "ticked again: off")
    axe(pg, "the mistakes sheet")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(m.count() == 0 and pg.evaluate("document.activeElement?.dataset?.sheetRow") == "mistakes", "Escape closes it, back on its row")
    row = a.locator("[data-sheet-row='mistakes']")
    check(OLD in txt(row) and "Booked profit too early (fear)" in txt(row) and "Increased" not in txt(row), f"the row: just the two picked ({txt(row)!r})")
    check(row.get_attribute("aria-label") == f"Mistakes: {OLD}, Booked profit too early (fear)", "and says so to a screen reader")

    # one pick closes its sheet; tap it again to clear
    sheet(a, "mood", "How I felt").get_by_role("button", name="Tilt", exact=True).click(); pg.wait_for_timeout(250)
    check(pg.get_by_role("dialog").count() == 0 and T_(pg, "a").get("mood") == "Tilt" and "Tilt" in txt(a.locator("[data-sheet-row='mood']")), "How I felt: Tilt, picked and closed")
    sheet(a, "mood", "How I felt").get_by_role("button", name="Tilt", exact=True).click(); pg.wait_for_timeout(250)
    check(not T_(pg, "a").get("mood") and txt(a.locator("[data-sheet-row='mood']")).endswith("Add"), "tapped again: cleared")
    sheet(a, "exitType", "Exit reason").get_by_role("button", name="Closed early (fear)").click(); pg.wait_for_timeout(300)
    check(T_(pg, "a").get("exitType") == "Closed early (fear)" and "Closed early (fear)" in txt(a.locator("[data-sheet-row='exitType']")), "the exit reason")
    ex = sheet(a, "execution", "Execution")
    ex.get_by_role("group", name="Managed the position well?").get_by_role("button", name="No").click(); pg.wait_for_timeout(200)
    ex.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    check(T_(pg, "a").get("managed") == "No" and "Managed well: No" in txt(a.locator("[data-sheet-row='execution']")), "execution: its answer as a chip")

    # the Dashboard's Top mistakes counts every mistake on a trade
    nav(pg, "Dashboard")
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Discipline").click(); pg.wait_for_timeout(300)
    top = txt(pg.locator("section").filter(has=pg.get_by_role("heading", name="Top mistakes")))
    check(OLD in top and "Booked profit too early (fear)" in top, f"Top mistakes: both mistakes on the trade ({top[:160]!r})")

    # a phone: a bottom sheet
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    ph.locator("nav.tabbar").get_by_role("button", name="Trades").click(); ph.wait_for_timeout(300)
    bw = open_trade(ph.locator("[data-trade-id='b']"))
    d = sheet(bw, "mistakes", "Mistakes")
    box = d.bounding_box()
    check(box and abs(box["y"] + box["height"] - 844) < 2 and box["width"] >= 388, f"on a phone, a sheet from the bottom ({box})")
    d.get_by_role("button", name="Booked profit too early (fear)").click(); ph.wait_for_timeout(200)
    check(ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll")
    d.get_by_role("button", name="Done").click(); ph.wait_for_timeout(250)
    check(T_(ph, "b").get("mistakes") == ["Booked profit too early (fear)"] and ph.get_by_role("dialog").count() == 0, "picked on the phone, Done closes it")

    check(not errs, f"no page errors {errs[:2]}")
    b.close()
finish()
