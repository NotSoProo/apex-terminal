"""Part 2 of the November UI audit: the daily loop.

JR1 one name per market · JR2 Finish first, the rest under More · JR3 / BI1 review mode, one trade per screen ·
JR4 Next at hand · JR5 the trades start near the top · PH2 Review in the phone's tab bar · AX1 keys."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, open_trade, ready, reset
from _seed import future_contract

T = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()   # the app's day is India's
TODAY = T.isoformat()
def ago(n): return (T - dt.timedelta(days=n)).isoformat()
def monday(d): return (d - dt.timedelta(days=d.weekday())).isoformat()
SILVER, CRUDE = future_contract("SILVERM"), future_contract("CRUDEOIL")
MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].index(SILVER[9:12])]

def tr(i, **k):
    base = dict(id=i, date=TODAY, exitDate=TODAY, status="Closed", platform="Kite", direction="Long", entry="100", exitPrice="101", qty="1",
                multiplier=1, pnl=1, segment="COM", source="manual", setupTag="", checklist={}, grade="", entryTime="10:00", behaviourFlags=[], stopLoss="99")
    base.update(k); return base

SEED = [
    tr("m2", platform="Offline", stockName="Crude Oil", market="MCX Crude Oil", date=ago(2), exitDate=ago(2), entryTime="10:00", entry="6000", exitPrice="6020", stopLoss="5990", multiplier=100, pnl=2000),
    tr("k2", stockName=CRUDE, market="MCX", date=ago(1), exitDate=ago(1), entryTime="14:00", entry="6000", exitPrice="5980", stopLoss="5990", multiplier=100, pnl=-2000, behaviourFlags=["SL not followed"]),
    tr("k1", stockName=SILVER, market="MCX", entryTime="10:00", entry="88000", exitPrice="88200", stopLoss="87800", multiplier=5, pnl=1000),
    tr("m1", platform="Offline", stockName="Silver Mini", market="MCX Silver Mini", entryTime="11:00", entry="88000", exitPrice="87900", stopLoss="87800", multiplier=5, pnl=-500, mistakeTag="Moved stop"),
    tr("old", stockName="NIFTY", market="Nifty 50", date=ago(40), exitDate=ago(40), grade="B", setupTag="NSS", liquidity="Yes", entry="24000", exitPrice="24100", stopLoss="23950", multiplier=65, pnl=6500),
]
WK = (T + dt.timedelta(days=1)).isoformat() if T.weekday() == 6 else monday(T)   # the week the weekly review sets
SETTINGS = {"totalCapital": 2000000, "inrCapital": 2000000, "reviewReminder": True, "reviewSince": ago(10),
            # biases set under the hand-logged names: CRUDEOIL's and SILVERM's (JR1)
            "bias": {monday(T - dt.timedelta(days=14)): {"CRUDE OIL": {"macro": "Bullish", "macroNote": "the bigger story"}},
                     WK: {"SILVER MINI": {"weekly": "Bearish", "weeklyNote": "into the low"}}}}

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("v => { for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x)); }", {"nsf_trades": SEED, "nsf_settings": SETTINGS})
    pg.reload(); ready(pg); pg.wait_for_timeout(400)
def nav(pg, name): pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + re.escape(name))).first.click(); pg.wait_for_timeout(350)
def T_(pg, i): return next(t for t in nsf(pg, "trades") if t["id"] == i)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── JR1: one name per market ──
    nav(pg, "Trades")
    row = pg.locator("[data-trade-id='k1']")
    check(row.locator(".row-title").inner_text() == f"Silver Mini · {MON} fut" and SILVER in row.locator("[data-code]").inner_text(), f"JR1: the contract reads as its market, the code underneath ({row.locator('.row-title').inner_text()!r})")
    check(pg.locator("[data-trade-id='m1'] .row-title").inner_text() == "Silver Mini", "JR1: the hand-logged one is the same market")
    pg.locator("[data-trade-id='k2'] .trade-toggle").click(); pg.wait_for_timeout(300)
    k2 = pg.locator("[data-trade-id='k2']")
    k2.locator("[data-more]").click(); pg.wait_for_timeout(200)
    summ = k2.locator("[data-bias-summary]").inner_text() if k2.locator("[data-bias-summary]").count() else ""
    check("Bull macro" in summ, f"JR1: a bias set on 'CRUDE OIL' shows on the Kite CRUDEOIL trade ({summ!r})")
    k2.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
    pg.locator("nav.sidebar").get_by_role("button", name="Weekly review").click(); pg.wait_for_timeout(400)
    wkb = pg.locator("[data-bias-week]")
    syms = [wkb.locator("[data-bias-sym]").nth(i).get_attribute("data-bias-sym") for i in range(wkb.locator("[data-bias-sym]").count())]
    check(syms.count("CRUDEOIL") == 1 and syms.count("SILVERM") == 1 and "CRUDE OIL" not in syms and "SILVER MINI" not in syms, f"JR1: each market once in the weekly bias ({syms})")
    sv = wkb.locator('[data-bias-sym="SILVERM"]')
    check("Silver Mini" in sv.inner_text(), "JR1: …named as the market")
    check(sv.get_by_label("Weekly in one line").input_value() == "into the low" and sv.get_by_role("group", name="Weekly").locator("[aria-pressed='true']").inner_text() == "Bear",
          "JR1: this week's bias set under the older name shows on the market's row, note and all")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    nav(pg, "Dashboard")
    pg.get_by_role("group", name="Period").get_by_role("button", name="All").click(); pg.wait_for_timeout(300)
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Breakdown").click(); pg.wait_for_timeout(300)
    bd = pg.get_by_role("group", name="Group by").locator("xpath=..").inner_text()
    check(re.search(r"Silver Mini\n2 trades", bd) is not None and "SILVERM" not in bd and re.search(r"Crude Oil\n2 trades", bd) is not None, f"JR1: the breakdown adds the contract and the hand-logged trade together ({bd[:200]!r})")
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Discipline").click(); pg.wait_for_timeout(300)
    check("Moved stop" in pg.locator("main").inner_text() and pg.locator("main").get_by_text("Top mistakes").count() >= 1, "JR5: Top mistakes live in Discipline")
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Overview").click()

    # ── JR5: the trades start near the top ──
    nav(pg, "Trades")
    check(pg.locator("main").get_by_text("Top mistakes").count() == 0, "JR5: no Top mistakes banner above the trades")
    top = pg.evaluate("document.querySelector('[data-trade-row]').getBoundingClientRect().top + scrollY")
    check(top < 400, f"JR5: the first trade starts at {top:.0f}px on a 900px laptop screen (was about 490)")
    flt = pg.locator("[data-filters]")
    check(flt.inner_text().strip() == "Filters" and pg.locator("[data-filters-panel]").count() == 0, "JR5: one Filters button, folded")
    flt.click(); pg.wait_for_timeout(200)
    pg.get_by_role("group", name="Dates").get_by_role("button", name="Week").click(); pg.wait_for_timeout(200)
    check(flt.inner_text().strip() == "Filters · 1", f"JR5: it says how many are on ({flt.inner_text()!r})")
    pg.get_by_role("group", name="Dates").get_by_role("button", name="All").click(); flt.click(); pg.wait_for_timeout(200)
    check(pg.locator("[data-search]").count() == 0, "JR5: search is an icon until you need it")

    # ── AX1: keys on the journal ──
    pg.locator("main h2.day-head").first.click(); pg.keyboard.press("j"); pg.wait_for_timeout(150)
    first_id = pg.evaluate("document.activeElement.closest('[data-trade-row]')?.getAttribute('data-trade-id')")
    pg.keyboard.press("j"); pg.wait_for_timeout(150)
    second_id = pg.evaluate("document.activeElement.closest('[data-trade-row]')?.getAttribute('data-trade-id')")
    rows = pg.locator("[data-trade-row]")
    ids = [rows.nth(i).get_attribute("data-trade-id") for i in range(rows.count())]
    check(first_id == ids[0] and second_id == ids[1], f"AX1: j moves down the trades ({first_id}, {second_id})")
    pg.keyboard.press("k"); pg.wait_for_timeout(100); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
    check(pg.locator(f"[data-trade-id='{ids[0]}'] .trade-toggle").get_attribute("aria-expanded") == "true", "AX1: k back, Enter opens it")
    pg.keyboard.press("2"); pg.wait_for_timeout(200)
    check(T_(pg, ids[0]).get("grade") == "A", "AX1: 2 grades it A")
    pg.keyboard.press("s"); pg.wait_for_timeout(200)
    check(T_(pg, ids[0]).get("setupTag") == "NSS", "AX1: s gives it a setup")
    pg.keyboard.press("/"); pg.wait_for_timeout(200)
    check(pg.evaluate("document.activeElement?.getAttribute('aria-label')") == "Search by symbol", "AX1: / searches")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    pg.locator("main h2.day-head").first.click(); pg.keyboard.press("?"); pg.wait_for_timeout(300)
    keys = pg.get_by_role("dialog", name="Keyboard shortcuts")
    kt = keys.inner_text().lower() if keys.count() else ""
    check("j / k" in kt or ("\nj\n" in kt and "\nk\n" in kt), "AX1: ? lists the journal's keys")
    check("review mode" in kt and "new trade" in kt, "AX1: …review mode's and the global ones too")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── JR2 / JR4: Finish first, the rest under More, Next when it's done ──
    o = pg.locator(f"[data-trade-id='{ids[0]}']")
    body = o.locator(".trade-body")
    check(body.locator("> *").first.get_attribute("data-finish") is not None, "JR2: the Finish block comes first")
    check(o.locator("[data-more]").get_attribute("aria-expanded") == "false" and o.locator("[data-review-sheets]").count() == 0, "JR2: mistakes, bias and the rest folded under More")
    o.locator("[data-check='liquidity']").get_by_role("button", name="Yes").click(); pg.wait_for_timeout(200)
    fl = o.locator("[data-finish-flags]")
    if fl.count(): fl.get_by_role("button", name=re.compile("Yes, it was|No, I had a reason")).first.click(); pg.wait_for_timeout(200)
    check(o.locator("[data-review='done']").count() == 1 and o.locator("[data-finish] [data-next-review]").count() == 1, "JR4: done, Next to review right there")
    check(o.locator("[data-more]").get_attribute("aria-expanded") == "false", "JR2: More stays as it was while you answer")
    o.locator(".trade-toggle").click(); pg.wait_for_timeout(150); o.locator(".trade-toggle").click(); pg.wait_for_timeout(250)
    check(o.locator("[data-more]").get_attribute("aria-expanded") == "true", "JR2: opened again once reviewed, the rest shows")

    # ── JR3 / BI1: review mode ──
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="R", exact=True).click(); pg.wait_for_timeout(200)
    rbtn = pg.locator("[data-review-bar]").get_by_role("button", name="Review")
    rbtn.focus(); pg.keyboard.press("Enter"); pg.wait_for_timeout(400)
    rm = pg.locator("[data-review-mode]")
    amt_txt = rm.locator("[data-review-net]").inner_text()
    check(amt_txt.endswith("R") and "₹" not in rm.inner_text(), f"BI1: amounts in R when the app shows R ({amt_txt!r})")
    # a modal: Tab stays inside it
    outside = []
    for _ in range(40):
        pg.keyboard.press("Tab")
        if not pg.evaluate("!!document.activeElement.closest('[data-review-mode]')"): outside.append(pg.evaluate("document.activeElement.outerHTML.slice(0, 60)"))
    check(not outside, f"BI1: Tab never leaves review mode ({outside[:2]})")
    pg.keyboard.press("Shift+Tab"); pg.keyboard.press("Shift+Tab")
    check(pg.evaluate("!!document.activeElement.closest('[data-review-mode]')"), "BI1: …nor Shift+Tab")
    rm.locator("[data-review-card] h2").focus()
    pos = lambda: rm.locator("[data-review-pos]").inner_text()
    check(rm.count() == 1 and pos() == "1 of 3", f"JR3: Review opens the first trade straight away ({pos() if rm.count() else None})")
    first = rm.locator("[data-review-card]").get_attribute("data-review-card")
    check(first == "m2", f"BI1: oldest first ({first})")
    pg.keyboard.press("1"); pg.keyboard.press("s"); pg.keyboard.press("y"); pg.wait_for_timeout(300)
    t = T_(pg, "m2")
    check(t.get("grade") == "A+" and t.get("setupTag") == "NSS" and t.get("liquidity") == "Yes", f"BI1: 1, s, y answer it ({t.get('grade')}, {t.get('setupTag')}, {t.get('liquidity')})")
    pg.wait_for_timeout(1300)
    check(pos() == "2 of 3", f"BI1: then the next trade by itself ({pos()})")
    pg.keyboard.press("ArrowLeft"); pg.wait_for_timeout(200)
    check(pos() == "1 of 3", "BI1: ← goes back")
    pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(200)
    check(rm.locator("[data-review-card]").get_attribute("data-review-card") == "k2", "BI1: → moves on")
    rm.locator("[data-review-next]").click(); pg.wait_for_timeout(200)
    check(rm.locator("[data-review-card]").get_attribute("data-review-card") == "k1" and not T_(pg, "k2").get("grade"), "BI1: Later moves on, nothing changed")
    rm.locator("[data-review-next]").click(); pg.wait_for_timeout(200)
    check(rm.locator("[data-review-finished]").count() == 1 and "of 3 reviewed" in rm.inner_text(), "BI1: a finish screen says what's left")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator("[data-review-mode]").count() == 0, "BI1: Esc closes it")
    check(pg.evaluate("document.activeElement?.closest('[data-review-bar]') != null && document.activeElement.textContent.trim() === 'Review'"), "BI1: …and focus is back on the Review button")
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(200)
    # the finish screen's Weekly review: the weekly dialog takes focus, and gives it back to the Review button
    pg.locator("[data-review-bar]").get_by_role("button", name="Review").click(); pg.wait_for_timeout(300)
    for _ in range(6):
        if rm.locator("[data-review-finished]").count(): break
        pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(120)
    rm.get_by_role("button", name="Weekly review").click(); pg.wait_for_timeout(400)
    inside = pg.evaluate("!!document.activeElement?.closest('[role=dialog]')?.querySelector('[data-bias-week]')")
    check(pg.locator("[data-review-mode]").count() == 0 and inside, "BI1: Weekly review from the finish screen keeps focus in the weekly review")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator("[role=dialog]").count() == 0 and pg.evaluate("document.activeElement?.closest('[data-review-bar]') != null"), "BI1: …and closing it puts you back on the Review button")
    # Needs review on: the list is the review; the bar steps aside, and one-by-one is offered
    pg.locator("[data-needs-review]").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-review-bar]").count() == 0, "JR5: no review bar on Trades while Needs review is on")
    pg.locator("[data-review-start]").get_by_role("button", name="Review one by one").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-review-mode]").count() == 1, "JR3: …and Review one by one opens review mode")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pg.locator("[data-needs-review]").click(); pg.wait_for_timeout(200)
    check(pg.locator("[data-review-bar]").count() == 1, "JR5: the bar is back with the filter off")

    # ── Stops in one tap: a loser asks if its exit was the original stop; the % buttons risk that much of the capital ──
    row = open_trade(pg.locator("[data-trade-id='m1']"), more=False)
    q = row.locator("[data-stop-at-exit]")
    check(q.count() == 1 and q.get_by_role("button", name="No").get_attribute("aria-pressed") == "true", "stop: a loser asks whether the exit was the original stop (its stop elsewhere: No)")
    q.get_by_role("button", name="Yes").click(); pg.wait_for_timeout(250)
    check(next(t for t in nsf(pg, "trades") if t["id"] == "m1")["stopLoss"] == "87900", "stop: Yes makes the exit the stop, no typing")
    q.get_by_role("button", name="No").click(); pg.wait_for_timeout(250)
    check(next(t for t in nsf(pg, "trades") if t["id"] == "m1")["stopLoss"] == "" and q.get_by_role("button", name="No").get_attribute("aria-pressed") == "true"
          and row.locator("[data-stop-no]").count() == 1, "stop: No takes the exit back out, stays answered, and points at the buttons")
    row = open_trade(pg.locator("[data-trade-id='k1']"), more=False)
    check(row.locator("[data-stop-at-exit]").count() == 0, "stop: a winner isn't asked")
    row.get_by_role("button", name="Risked 1% of capital").click(); pg.wait_for_timeout(250)
    stop_txt = row.locator("[data-finish-stop]").inner_text()
    k1_stop = float(next(t for t in nsf(pg, "trades") if t["id"] == "k1")["stopLoss"])
    check("1.00% of capital" in stop_txt and k1_stop < 85000, f"stop: 1% risks 1% of the capital, about 4,000 below 88,000 on 1 lot × 5, not 1% of the price (880 below) ({k1_stop}, {stop_txt[:60]!r})")
    # over your 1% risk per trade only past 1.2% (20% of room); typed stops, read back from the row
    def risk_at(pct):
        stop = 88000 - pct / 100 * 2001013 / 5
        box = row.locator("[data-finish-stop] input").first; box.fill(f"{stop:.0f}"); box.press("Tab"); pg.wait_for_timeout(500)
        open_trade(row)   # the warning sits under More
        return row.inner_text()
    txt115 = risk_at(1.15)
    check("1.15% of capital" in txt115 and "over your" not in txt115, "risk: 1.15% on a stated 1% isn't flagged")
    txt13 = risk_at(1.3)
    check("over your 1% risk per trade" in txt13, "risk: 1.3% is (past 1.2%)")

    # ── Phone: Review in the tab bar (PH2), Next pinned (JR4), swipe in review mode ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    tabs = ph.locator(".tabbar").inner_text().split("\n")
    check("Review" in tabs and "Import" not in tabs, f"PH2: Review where Import was ({tabs})")
    ph.locator(".tabbar").get_by_role("button", name="Review").click(); ph.wait_for_timeout(400)
    pgtxt = ph.inner_text("[data-review-page]")
    check("Daily review" in pgtxt and "Weekly review" in pgtxt and "Monthly review" in pgtxt, "PH2: today's review, the weekly and the monthly in one place")
    ph.locator("[data-start-review]").click(); ph.wait_for_timeout(400)
    card = ph.locator("[data-review-card]")
    box = card.bounding_box()
    ph.mouse.move(box["x"] + box["width"] - 20, box["y"] + 60)
    ph.evaluate("""() => { const el = document.querySelector('.review-mode-body');
      const t = (x) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 200 });
      el.dispatchEvent(new TouchEvent('touchstart', { touches: [t(330)], changedTouches: [t(330)], bubbles: true }));
      el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(120)], bubbles: true })); }""")
    ph.wait_for_timeout(300)
    check(ph.locator("[data-review-pos]").inner_text().startswith("2 of"), f"BI1: a swipe moves on ({ph.locator('[data-review-pos]').inner_text()})")
    ph.keyboard.press("Escape"); ph.wait_for_timeout(200)
    ph.locator(".tabbar").get_by_role("button", name="Trades").click(); ph.wait_for_timeout(400)
    top = ph.evaluate("document.querySelector('[data-trade-row]').getBoundingClientRect().top + scrollY")
    check(top < 560, f"JR5: on a phone the first trade starts at {top:.0f}px (was about 750)")
    small = ph.evaluate("[...document.querySelectorAll('.journal-bar button')].map(b => [b.getAttribute('aria-label') || b.textContent.trim().slice(0, 20), Math.round(b.getBoundingClientRect().height)]).filter(([, h]) => h < 44)")
    check(not small, f"PH3: the journal's toolbar is thumb-sized on a phone {small}")
    ph.locator("[data-trade-id='k1'] .trade-toggle").click(); ph.wait_for_timeout(300)
    o = ph.locator("[data-trade-id='k1']")
    for g in [("[data-finish-grade]", "B")]:
        o.locator(g[0]).get_by_role("button", name=g[1], exact=True).click()
    o.locator("[data-finish-setup]").get_by_role("button", name="Sham").click()
    o.locator("[data-check='liquidity']").get_by_role("button", name="No").click(); ph.wait_for_timeout(300)
    dock = o.locator(".next-dock.is-docked")
    ph.evaluate("window.scrollTo(0, document.querySelector(\"[data-trade-id='k1']\").getBoundingClientRect().top + scrollY)"); ph.wait_for_timeout(300)
    db = dock.bounding_box() if dock.count() else None
    check(db is not None and db["y"] + db["height"] <= 844 - 60, f"JR4: Next pinned above the tab bar on a phone ({db})")
    # #52: with a trade open and scrolled into, tapping the next one opens it at the top, under the top bar. Safari has no
    # scroll anchoring, so the page is told not to anchor, as on an iPhone.
    ph.add_style_tag(content="* { overflow-anchor: none !important; }")
    if o.locator("[data-more][aria-expanded='false']").count(): o.locator("[data-more]").first.click()
    ph.wait_for_timeout(200)
    nxt = ph.evaluate("(() => { const r = [...document.querySelectorAll('[data-trade-row]')]; const i = r.findIndex(x => x.dataset.tradeId === 'k1'); return r[i + 1]?.dataset.tradeId; })()")
    ph.evaluate("window.scrollTo(0, document.querySelector(\"[data-trade-id='k1']\").getBoundingClientRect().bottom + scrollY - 700)"); ph.wait_for_timeout(200)
    ph.evaluate(f"document.querySelector(\"[data-trade-id='{nxt}'] .trade-toggle\").click()"); ph.wait_for_timeout(400)
    pos = ph.evaluate(f"(() => {{ const bar = document.querySelector('.topbar').getBoundingClientRect().bottom; return Math.round(document.querySelector(\"[data-trade-id='{nxt}']\").getBoundingClientRect().top - bar); }})()")
    check(nxt and 0 <= pos <= 20 and ph.locator("[data-trade-id='k1'].open").count() == 0, f"#52: the trade tapped below an open one starts at the top, {pos}px under the top bar (was its bottom)")
    ph.evaluate(f"document.querySelector(\"[data-trade-id='{nxt}'] .trade-toggle\").click()"); ph.wait_for_timeout(200)
    ph.locator("nav.tabbar").get_by_role("button", name="Dashboard").click(); ph.wait_for_timeout(300)
    ph.locator("header").get_by_role("button", name="Settings").click(); ph.wait_for_timeout(400)
    ph.locator("[data-to-import]").click(); ph.wait_for_timeout(400)
    check(ph.locator("main").get_by_text("Kite tradebook").count() >= 1, "PH2: Import from Settings → Your data")
    ph.locator(".tabbar").get_by_role("button", name="Add a trade").click(); ph.wait_for_timeout(300)
    check(ph.locator("[data-qa-import]").count() == 1, "PH2: …and from the + sheet")
    ph.close()
    finish(errs)
