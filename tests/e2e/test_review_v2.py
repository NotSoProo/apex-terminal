"""The review from 16 Nov 2026 (set earlier here): the checklist starts blank, the grade fills in from it (A+ / A / B / C),
yours overrides it; the setup, how you entered, the exit, the stop, optional notes; the day's daily on a bias market
shared, a trade off them keeps its own; the Dashboard's by-grade card and costliest miss; "At risk" on the phone strip.
Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset, go

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
D = dt.datetime.now(IST).date()
d = lambda n: (D + dt.timedelta(days=n)).isoformat()
DAY = d(-1)
monday = lambda day: day - dt.timedelta(days=day.weekday())
WK = monday(D - dt.timedelta(days=1)).isoformat()
ACCT = {"FP": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "p1", "size": 100000, "tz": "ny", "risk": 1, "start": "2026-01-01"}}
P = lambda i, **k: {"id": i, "source": "manual", "platform": "FP", "cur": "$", "direction": "Short", "status": "Closed", "market": "EURUSD", "stockName": "EURUSD",
                    "entry": "1.10000", "stopLoss": "1.10200", "target": "1.09700", "exitPrice": "1.09800", "qty": "1", "multiplier": 100000, "commission": 0, "swap": 0, "pnl": 200,
                    "date": DAY, "exitDate": DAY, "entryTime": "11:00", "exitTime": "12:00", **k}
TRADES = [P("eu"), P("eg", market="EURGBP", stockName="EURGBP", direction="Long", entry="0.87000", stopLoss="0.86800", target="0.87300", exitPrice="0.86900", multiplier=128000, pnl=-128),
          P("old", date=d(-30), exitDate=d(-30))]
SETTINGS = {"totalCapital": 1000000, "reviewSince": "2000-01-01", "reviewV2From": d(-7), "dailyBiasFrom": d(-7), "accounts": ACCT,
            "bias": {WK: {"DXY": {"macro": "Bullish", "weekly": "Bullish"}}}}

def seed(pg, trades=TRADES, settings=SETTINGS, world="prop"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, w]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify(w)); }""", [trades, settings, world])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
def nav(pg, name):
    go(pg, name)
def T(pg): return {t["id"]: t for t in nsf(pg, "trades")}
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1100}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav(pg, "Trades")
    row = pg.locator("[data-trade-id='eu']")
    check(row.locator(".grade-group").count() == 0, "no quick grade on a trade the checklist grades")
    row.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    rv = row.locator("[data-review-v2]")
    check(rv.count() == 1, "a trade from the new review's start: the new review")
    check(rv.get_attribute("data-review") == "todo" and "0 of 7 checked" in txt(rv.locator("[data-rv2-grade]")), f"blank to start ({txt(rv.locator('[data-rv2-grade]'))!r})")
    check(rv.locator("[data-rv2-checklist] [aria-pressed='true']").count() == 0, "nothing ticked for you")
    old = pg.locator("[data-trade-id='old']"); old.locator(".trade-toggle").click(); pg.wait_for_timeout(300)
    check(old.locator("[data-review-v2]").count() == 0 and old.locator("[data-finish-grade]").count() == 1, "a trade from before keeps the old review")
    old.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
    row.locator(".trade-toggle").click(); pg.wait_for_timeout(400)

    # the daily on DXY (EURUSD sold is DXY up): saved for the day and market
    daily = rv.locator("[data-rv2-row='daily']")
    check("DXY" in txt(daily) and "M ↑ W ↑" in txt(daily), f"the market, with its monthly and weekly ({txt(daily)!r})")
    daily.get_by_role("button", name="Bull").click(); pg.wait_for_timeout(250)
    check(((nsf(pg, "settings").get("bias") or {}).get(DAY) or {}).get("DXY", {}).get("daily") == "Bullish", "the daily saved for DXY that day")
    for k in ["range", "smt", "keytime", "ob", "closing", "news"]:
        rv.locator(f"[data-rv2-row='{k}']").get_by_role("button", name="Aligned", exact=True).click(); pg.wait_for_timeout(80)
    pg.wait_for_timeout(250)
    g = rv.locator("[data-rv2-grade]")
    check(g.get_attribute("data-rv2-grade") == "A+" and "Everything aligned" in txt(g), f"all six and the monthly and weekly: A+ ({txt(g)!r})")
    check(row.get_by_text("Grade A+", exact=True).count() == 1, "the trade says it")
    rv.locator("[data-rv2-row='keytime']").get_by_role("button", name="Not aligned").click(); pg.wait_for_timeout(250)
    check(g.get_attribute("data-rv2-grade") == "B" and "Missed: key timing" in txt(g), f"one off: B ({txt(g)!r})")
    check(T(pg)["eu"].get("checks", {}).get("keytime") is False, "saved on the trade")
    rv.locator("[data-rv2-row='closing']").get_by_role("button", name="Not aligned").click(); pg.wait_for_timeout(250)
    check(g.get_attribute("data-rv2-grade") == "C", "two off: C")
    rv.locator("[data-rv2-row='closing']").get_by_role("button", name="Not aligned").click(); pg.wait_for_timeout(250)
    check(g.get_attribute("data-rv2-grade") == "" and "6 of 7" in txt(g), "a tap again clears it: no grade until all seven")
    rv.locator("[data-rv2-row='closing']").get_by_role("button", name="Aligned", exact=True).click(); pg.wait_for_timeout(200)
    # yours over the checklist's
    g.get_by_role("group", name="Your grade").get_by_role("button", name="A", exact=True).click(); pg.wait_for_timeout(250)
    t = T(pg)["eu"]
    check(t.get("grade") == "A" and t.get("gradeMine") is True and "checklist B" in txt(g), f"your grade, the checklist's beside it ({txt(g)!r})")
    g.get_by_role("group", name="Your grade").get_by_role("button", name="A", exact=True).click(); pg.wait_for_timeout(250)
    check(not T(pg)["eu"].get("gradeMine") and g.get_attribute("data-rv2-grade") == "B", "tapped again: back to the checklist's")
    # the rest
    rv.locator("[data-rv2-setup]").get_by_role("button", name="NSS 4H").click()
    rv.locator("[data-rv2-mood]").get_by_role("button", name="Calm").click()
    rv.locator("[data-rv2-exit]").get_by_role("button", name="Target").click(); pg.wait_for_timeout(300)
    t = T(pg)["eu"]
    check(t.get("setupTag") == "NSS 4H" and t.get("mood") == "Calm" and t.get("exitType") == "Target", "setup, how you entered, the exit")
    check(rv.get_attribute("data-review") == "done" and rv.locator("[data-rv2-left]").count() == 0, "reviewed: notes not needed")
    rv.get_by_role("button", name=re.compile("^Notes")).click(); pg.wait_for_timeout(150)
    rv.get_by_label("Details").fill("Purged the Asia low at the London open."); rv.get_by_label("Key lesson").fill("Wait for the key time."); rv.get_by_label("Key lesson").blur(); pg.wait_for_timeout(500)
    t = T(pg)["eu"]
    check(t.get("details", "").startswith("Purged") and t.get("whatLearned") == "Wait for the key time.", "notes saved")
    axe(pg, "the new review")

    # a cross: its own daily
    eg = pg.locator("[data-trade-id='eg']"); eg.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    d2 = eg.locator("[data-rv2-row='daily']")
    check("DXY" not in txt(d2) and "M " not in txt(d2), "off the bias markets: no market, no monthly or weekly")
    d2.get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
    check(T(pg)["eg"].get("dailyBias") == "Bearish" and eg.locator("[data-rv2-row='daily'] .rv2-no[aria-pressed='true']").count() == 1, "the trade's own daily")
    for k in ["range", "smt", "keytime", "ob", "closing", "news"]:
        eg.locator(f"[data-rv2-row='{k}']").get_by_role("button", name="Aligned", exact=True).click(); pg.wait_for_timeout(60)
    pg.wait_for_timeout(250)
    check(eg.locator("[data-rv2-grade]").get_attribute("data-rv2-grade") == "B", "a bearish daily on a long: one off, B")

    # ── Dashboard › Breakdown: by grade, costliest miss ──
    nav(pg, "Dashboard")
    pg.get_by_role("group", name="Period").first.get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(300)
    if pg.locator("[data-book-insights]").count():  # a book's page: its breakdown is in All insights (#84 4b, 4c)
        pg.locator("[data-book-insights]").click(); pg.wait_for_timeout(600)
    else:
        pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Breakdown").click(); pg.wait_for_timeout(400)
    card = pg.locator("[data-grade-card]")
    lead = txt(card.locator("[data-grade-lead]"))
    check(card.count() == 1 and lead.startswith("0 of 2 trades A+ or A") and "The B and C ones" in lead, f"by grade ({lead!r})")
    check(pg.locator("[data-review-says]").count() == 0, "the old card is gone")
    miss = txt(card.locator("[data-costliest]"))
    # in each prop trade's own R (#84 3e): the risk planned at entry, entry to stop × size ($256 and $200)
    check("Daily bias: missed once, −0.5R" in miss and "Key timing: missed once, +1R" in miss, f"costliest miss in R ({miss!r})")
    axe(pg, "by grade")

    # ── phone: the review fits; At risk on the strip ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    go(ph, "Trades"); ph.wait_for_timeout(400)
    ph.locator("[data-trade-id='eu'] .trade-toggle").click(); ph.wait_for_timeout(400)
    rvp = ph.locator("[data-trade-id='eu'] [data-review-v2]")
    bx = rvp.bounding_box()
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(bx and bx["width"] <= 390 and ow <= 0, f"[phone] the review fits the width ({ow}px over)")
    check(bx and bx["height"] <= 700, f"[phone] and a screen's height, with the trade's own line above it ({bx and round(bx['height'])}px)")
    rows = ph.locator("[data-trade-id='eu'] [data-rv2-checklist] button").evaluate_all("els => Math.min(...els.map(e => e.getBoundingClientRect().height))")
    check(rows >= 34, f"[phone] toggles big enough to tap ({rows}px)")
    K = lambda i, **k: {"id": i, "source": "manual", "platform": "Kite", "direction": "Long", "status": "Open", "market": "MCX", "stockName": "CRUDEOIL26DECFUT", "segment": "COM",
                        "entry": "6000", "qty": "1", "multiplier": 100, "date": D.isoformat(), "entryTime": "10:00", "exitPrice": "", "exitDate": "", **k}
    seed(ph, [K("k1", stopLoss="5980"), K("k2", stopLoss="6010"), K("k3")], {"totalCapital": 1000000, "reviewSince": "2000-01-01"}, world="personal")
    go(ph, "Trades")  # the strip: the journal's header (Today has its own tiles, #84 4d)
    st = ph.locator("[data-strip-risk]").text_content()
    check(re.search(r"(At risk|Risk)\s*₹2\.0K", st), f"At risk in ₹ when ₹ is picked, capital hidden or not ({st!r})")
    for mode, want in [("R", r"(At risk|Risk)\s*0\.\d+R"), ("hidden", r"(At risk|Risk)\s*0\.\d+R")]:
        ph.evaluate(f"localStorage.setItem('nsf_hide', JSON.stringify('{mode}'))"); ph.reload(); ready(ph); ph.wait_for_timeout(500)
        s2 = ph.locator("[data-strip-risk]").text_content()
        check(re.search(want, s2) and "+1" in s2, f"At risk in R when {mode} is picked ({s2!r})")
    ph.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('numbers'))"); ph.reload(); ready(ph); ph.wait_for_timeout(500)
    ph.locator('[data-risk="strip"]').get_by_role("button", name="Show capital").click(); ph.wait_for_timeout(200)
    st = ph.locator("[data-strip-risk]").text_content()
    check(re.search(r"(At risk|Risk)\s*₹2\.0K", st) and "+1" in st, f"At risk: the stop that can still hit, the breakeven one out, the one without a stop said ({st!r})")
    ph.close()
    b.close()
finish(errs)
