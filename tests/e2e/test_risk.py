"""Personal risk per trade: always in sight (sidebar on desktop, a strip under the header on phone), capital hidden
until tapped, 2.5% per trade plus 2.5% per add, trades with adds allowed their share, and prop accounts untouched."""
import datetime as dt, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, ready, reset

T = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()   # the app's day is India's
d = (T - dt.timedelta(days=1)).isoformat()
TODAY = T.isoformat()
def tr(i, **k):
    base = dict(id=f"t{i}", date=d, exitDate=d, status="Closed", platform="Kite", market="Stock Futures", stockName=f"SYM{i}", direction="Long",
                entry="1000", exitPrice="1001", qty="1000", multiplier=1, pnl=0, segment="FO", source="manual", setupTag="", checklist={}, grade="")
    base.update(k); return base
SEED = [
    tr(1, stockName="SINGLE", stopLoss="964"),                                     # 36,000 = 3% of 12L, one entry → over 2.5%
    tr(2, stockName="ADDED", stopLoss="946", entryLegs=[{"qty": 500, "price": 990, "date": d, "time": "10:00"}, {"qty": 500, "price": 1010, "date": d, "time": "11:00"}]),
    # 54,000 = 4.5% with one add → within 2.5% + 2.5%
    tr(3, stockName="MIDDLE", stopLoss="973.6"),                                   # 26,400 = 2.2%: within 2.5%, over a later 2%
]
SETTINGS = {"totalCapital": 1200000, "inrCapital": 1200000, "accounts": {"FundingPips": {"size": 100000}}}

side = lambda: pg.inner_text("nav.sidebar")

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    # no trades yet, so the capital is exactly the ₹12L starting capital
    pg.goto(BASE); reset(pg)
    pg.evaluate(f"localStorage.setItem('nsf_settings', {json.dumps(json.dumps(SETTINGS))})")
    pg.reload(); ready(pg); pg.wait_for_timeout(500)

    # ── Capital hidden (the default): risk per trade as a %, never rupees beside it (ST4) ──
    sd = side()
    check("1%" in sd and "₹12.0K" not in sd and "1R = 1% of Kite at the open" in sd, f"capital hidden: risk per trade in sight as 1% ({sd[:200]!r})")
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(200)
    dlg = pg.get_by_role("dialog", name="Settings")
    check("₹12.00L" not in dlg.inner_text() and "Of Kite's capital at the open · 1R = 1%" in dlg.inner_text(), "capital hidden in Settings too: the risk hint has no rupees")
    dlg.get_by_role("button", name="Cancel").click(); pg.wait_for_timeout(200)
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    check("₹12.0K" in side() and "1R today ₹12.0K · Kite at the open" in side(), "shown: 1% of ₹12L, with its base")

    # ── Set 2.5% per trade in Settings ──
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(200)
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Max risk (%)").fill("2.5")
    dlg.get_by_label("Risk per trade (%)").fill("2.5"); pg.wait_for_timeout(100)
    check("= ₹30.0K a trade · 1R today ₹12.0K (Kite at the open)" in dlg.inner_text(), "the setting shows what 2.5% is in rupees, and 1R's base")
    check("Each add risks 2.5% more (₹30.0K)" in dlg.inner_text(), "adds default to the same 2.5%")
    dlg.get_by_label("Risk per trade (%)").press("Enter"); pg.wait_for_timeout(300)   # the keyboard's Go key, with a decimal typed last
    s = nsf(pg, "settings")
    check(s["defaultRiskPct"] == 2.5, "2.5% saved with the keyboard's Go key")
    sd = side()
    check("₹30.0K" in sd and "of your capital" not in sd and "Adding to a winner: +₹30.0K (2.5%)" in sd, f"sidebar: ₹30K a trade, +₹30K on an add, no % line ({sd[:200]!r})")

    # ── Capital: a tap hides it, another shows it; Hide mode keeps it hidden ──
    strip_txt = lambda: pg.inner_text("[data-risk=strip]")
    check("₹12.00L" in strip_txt() and "₹12.00L" not in sd, "shown, on the strip (#77: the sidebar's eye is gone)")
    pg.locator("[data-risk=strip]").get_by_role("button", name=re.compile("Tap to hide")).click(); pg.wait_for_timeout(150)
    sd = side()
    check("₹12.00L" not in strip_txt() and "•••" in strip_txt() and "₹30.0K" not in sd and "2.5%" in sd, "a tap hides it, and the rupee risk with it")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    check("₹12.00L" in strip_txt(), "another tap shows the capital")
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(200)
    check("₹30.0K" not in side() and "2.5%" in side(), "Hide mode hides the rupees, keeps the %")
    check(pg.locator("[data-risk=strip]").get_by_role("button", name="Capital hidden (Hide mode)").is_disabled(), "and the capital can't be shown")
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(200)

    # ── Journal: a trade with an add is allowed 2.5% + 2.5% (risk is of the capital the day before: ₹12L) ──
    pg.evaluate(f"window.__nsf.flush()"); pg.wait_for_timeout(200)
    pg.evaluate(f"(async () => {{ indexedDB.deleteDatabase('nsf'); localStorage.setItem('nsf_trades', {json.dumps(json.dumps(SEED))}); }})()"); pg.wait_for_timeout(300)
    pg.reload(); ready(pg); pg.wait_for_timeout(500)
    pg.locator("nav").get_by_role("button", name=re.compile("^Trades")).first.click(); pg.wait_for_timeout(400)
    single = pg.locator("[data-trade-row]").filter(has_text="SINGLE").inner_text()
    added = pg.locator("[data-trade-row]").filter(has_text="ADDED").inner_text()
    check("3.0% risk" in single, "one entry at 3%: over the 2.5% risk per trade")
    check("% risk" not in added, "4.5% with one add: within 2.5% + 2.5%")
    # R: 1% of the capital behind the trade (₹12L the day before: ₹12K). SINGLE risked ₹36K = 3R; its P&L is tiny
    row = pg.locator("[data-trade-row]").filter(has_text="SINGLE")
    check(row.locator("[data-risked]").get_attribute("data-risked") == "3.00" and "risked 3R" in single, f"what it risked, in R ({single!r})")
    check(row.locator("[data-made]").get_attribute("data-made") not in ("", None), "what it made, in R, without needing anything else")

    # ── Each account its own risk, changed from today: older trades keep the risk of their day ──
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    acc = pg.get_by_role("dialog", name="Accounts & capital")
    acc.get_by_label("Kite risk per trade (%)").fill("2"); acc.get_by_role("button", name="Save risk").click(); pg.wait_for_timeout(300)
    kite = nsf(pg, "settings")["accounts"]["Kite"]
    check(kite["risk"] == 2 and [x["from"] for x in kite["riskLog"]] == ["0000", TODAY] and kite["riskLog"][0]["risk"] == 2.5, f"Kite: 2% from today, 2.5% kept for before ({kite.get('riskLog')})")
    check("2.5% until" in acc.locator("[data-risk-history=Kite]").inner_text() and "2% from" in acc.locator("[data-risk-history=Kite]").inner_text(), "the change shows with its day")
    acc.get_by_role("group", name="Account", exact=True).get_by_role("button", name="Offline").click(); pg.wait_for_timeout(200)
    acc.get_by_label("Offline risk per trade (%)").fill("1"); acc.get_by_label("Each add on Offline (%)").fill("0")
    acc.get_by_role("button", name="Save risk").click(); pg.wait_for_timeout(300)
    off = nsf(pg, "settings")["accounts"]["Offline"]
    check(off["risk"] == 1 and off["add"] == 0, "Offline: 1% a trade, no adds")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    if pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").count(): pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    rs = pg.inner_text("[data-risk=summary]")
    # the trades' charges took the capital just under ₹12L: 2% ≈ ₹23.9K, 1% ≈ ₹11.9K
    check(re.search(r"Risk per trade · Kite\n₹2[34]\.\dK\n", rs) and "(2%)" in rs and re.search(r"Offline: ₹1[12]\.\dK \(1%\)", rs), f"sidebar: Kite's 2%, with Offline's own 1% under it ({rs[:160]!r})")
    middle = pg.locator("[data-trade-row]").filter(has_text="MIDDLE").inner_text()
    check("% risk" not in middle, "a 2.2% trade from yesterday is still within the 2.5% of its day")
    pg.locator("nav.sidebar").get_by_role("button", name="Calculator").click(); pg.wait_for_timeout(300)
    check(pg.get_by_role("button", name="Kite 2%").get_attribute("aria-pressed") == "true" and pg.get_by_text(re.compile(r"Risk per trade · ₹2[34]\.\dK · 2R")).count() == 1, "the calculator sizes at Kite's own 2%")
    pg.get_by_role("group", name="Account", exact=True).get_by_role("button", name="Offline").click(); pg.wait_for_timeout(200)
    check(pg.get_by_role("button", name="Offline 1%").get_attribute("aria-pressed") == "true", "…and at Offline's 1% on Offline")

    # ── Prop: each account (each phase) its own, 1% unless set; a change is dated too ──
    pg.locator('[aria-label="World"]').get_by_role("button", name="Prop", exact=True).click(); pg.wait_for_timeout(300)
    check("Risk per trade" not in side(), "no personal risk card in the Prop world")
    pg.locator("nav").get_by_role("button", name="Calculator").first.click(); pg.wait_for_timeout(300)
    check(pg.get_by_text("Risk per trade · $1.0K").count() == 1, "prop calculator still 1% of the account, not your 2.5%")
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    acc = pg.get_by_role("dialog", name="Accounts & capital")
    acc.locator("#acct-FundingPips").get_by_role("button", name="Edit").click(); pg.wait_for_timeout(200)
    acc.get_by_label("Your risk per trade (%)").fill("2"); acc.get_by_role("button", name="Save account").click(); pg.wait_for_timeout(300)
    fp = nsf(pg, "settings")["accounts"]["FundingPips"]
    check(fp["risk"] == 2 and [x["from"] for x in fp["riskLog"]] == ["0000", TODAY] and fp["riskLog"][0]["risk"] == 1, f"an eval at 2% from today, 1% kept for before ({fp.get('riskLog')})")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(pg.get_by_text("Risk per trade · $2.0K").count() == 1, "the prop calculator follows the account's new 2%")

    # ── Phone: a strip under the header ──
    m = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    m.on("pageerror", lambda e: errs.append(str(e)))
    m.goto(BASE); reset(m)
    m.evaluate(f"localStorage.setItem('nsf_settings', {json.dumps(json.dumps({**SETTINGS, 'defaultRiskPct': 2.5}))})")
    m.reload(); ready(m); m.wait_for_timeout(400)
    m.locator("header").get_by_role("button", name="Personal", exact=True).click(); m.wait_for_timeout(300)
    strip = m.locator('[data-risk="strip"]')
    st = strip.text_content()
    check(strip.count() == 1 and re.search(r"(At risk|Risk)\s*—", st) and re.search(r"Room\s*₹", st), f"phone strip on ₹, capital hidden: room in ₹ (the switch decides), nothing open at risk ({st!r})")
    check("₹12.00L" not in st, "phone: capital hidden")
    strip.get_by_role("button", name="Show capital").click(); m.wait_for_timeout(150)
    st = strip.text_content()
    check("₹12.00L" in st and re.search(r"Room\s*₹36\.0K", st), f"phone: a tap shows it, and the rupees ({st!r})")
    check(m.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: no sideways scroll with the capital shown")
    box = strip.get_by_role("button", name=re.compile("Tap to hide")).bounding_box()
    check(box and box["x"] + box["width"] <= 390, f"phone: the capital button fits on screen ({box})")
    # Hide mode reads in R; with no capital to make R of, it shows nothing rather than rupees
    m.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('hidden'))"); m.reload(); ready(m); m.wait_for_timeout(400)
    st = m.locator('[data-risk="strip"]').text_content()
    check(re.search(r"Room\s*[\d.]+R", st) and "₹3" not in st, f"phone, Hide mode: room in R ({st!r})")
    m.evaluate(f"localStorage.setItem('nsf_settings', {json.dumps(json.dumps({**SETTINGS, 'totalCapital': 0, 'inrCapital': 0, 'defaultRiskPct': 2.5}))})"); m.reload(); ready(m); m.wait_for_timeout(400)
    st = m.locator('[data-risk="strip"]').text_content()
    check("₹" not in st.split("\n₹")[0].replace("₹ •", "") or "•••" in st, f"phone, Hide mode, no capital: no rupees on the strip ({st!r})")
    m.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('numbers'))"); m.evaluate(f"localStorage.setItem('nsf_settings', {json.dumps(json.dumps({**SETTINGS, 'defaultRiskPct': 2.5}))})"); m.reload(); ready(m); m.wait_for_timeout(400)
    m.locator("header").get_by_role("button", name="Prop", exact=True).click(); m.wait_for_timeout(300)
    check(m.locator('[data-risk="strip"]').count() == 0, "phone: no strip in the Prop world")
    b.close()
finish(errs)
