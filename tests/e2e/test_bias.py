"""The trade review, slimmed down, and the three-level bias (#51): monthly and weekly on four markets (DXY, XAUUSD,
USOIL, Nifty 50), set in the weekly review and changeable from a day; each trade reads its bias through them (EURUSD
sold is a bet on DXY up); the daily bias, one per market and day, asked in Finish and needed to finish a prop trade;
the question when it goes against the weekly; "Against daily" on the trade; what failed; the execution checklist
(losing trades get the filter question, winners the profits one); older notes kept. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset, sheet

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
D = dt.datetime.now(IST).date()
d = lambda n: (D + dt.timedelta(days=n)).isoformat()
monday = lambda day: day - dt.timedelta(days=day.weekday())
WK = (D + dt.timedelta(days=1)).isoformat() if D.weekday() == 6 else monday(D).isoformat()  # the week the weekly review sets
TRADE_WK = monday(D - dt.timedelta(days=1)).isoformat()  # the trades are from yesterday
DAY = d(-1)
P = lambda i, **k: {"id": i, "source": "manual", "platform": "FundingPips", "cur": "$", "direction": "Short", "status": "Closed", "market": "EURUSD", "stockName": "EURUSD",
                    "entry": "1.10300", "stopLoss": "1.10600", "exitPrice": "1.10600", "qty": "1", "multiplier": 100000, "commission": 0, "swap": 0, "pnl": -300,
                    "date": DAY, "exitDate": DAY, "entryTime": "11:00", "exitTime": "12:00", **k}
SEED = [P("loss"), P("win", market="GBPUSD", stockName="GBPUSD", entry="1.30300", stopLoss="1.30600", exitPrice="1.29700", pnl=600, entryTime="14:00", exitTime="15:00", whyEntered="old note: swept the high"),
        {"id": "kite", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX", "stockName": "CRUDEOIL26NOVFUT", "segment": "COM",
         "entry": "6000", "exitPrice": "6050", "stopLoss": "5980", "qty": "1", "multiplier": 100, "pnl": 5000, "date": d(-2), "exitDate": d(-2), "entryTime": "10:00", "exitTime": "11:00"}]
BIAS = {TRADE_WK: {"DXY": {"macro": "Bearish", "macroNote": "the bigger story", "weekly": "Bullish", "weeklyNote": "into the high"}}}

def nav(pg, name, mobile=False):
    (pg.locator("nav.tabbar") if mobile else pg.locator("nav.sidebar")).get_by_role("button", name=re.compile("^" + re.escape(name))).first.click(); pg.wait_for_timeout(350)
def T(pg): return {t["id"]: t for t in nsf(pg, "trades")}
def B(pg, day=DAY): return (nsf(pg, "settings").get("bias") or {}).get(day, {}).get("DXY", {})
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""
def seed(pg, world="prop"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, bias, world, from]) => { localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_settings', JSON.stringify({ reviewV2From: '2099-01-01', totalCapital: 1000000, bias, reviewSince: '2000-01-01', dailyBiasFrom: from,
        accounts: { FundingPips: { name: 'FundingPips', kind: 'prop', firm: 'FundingPips', program: 'fp-1step', phase: 'p1', size: 100000 } } }));
      localStorage.setItem('nsf_world', JSON.stringify(world)); }""", [SEED, BIAS, world, d(-7)])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1200}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav(pg, "Trades")
    rows = pg.locator("[data-trade-row]")
    win = pg.locator("[data-trade-id='win']"); loss = pg.locator("[data-trade-id='loss']")

    # ── The losing trade: EURUSD sold, a bet on DXY up ──
    loss.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    fb = loss.locator("[data-finish-bias]")
    check(fb.get_attribute("data-finish-bias") == "DXY", "Finish asks the daily bias on the trade's market: DXY for EURUSD")
    check("M ↓ W ↑ D" in txt(fb), f"beside the monthly and weekly as they stood that day ({txt(fb)!r})")
    status = txt(loss.locator("[data-review]"))
    check("daily bias" in status and loss.locator("[data-finish-bias] .review-need").count() == 1, f"a prop trade needs it to finish ({status!r})")
    # Finish first (JR2): the bias details, what failed and the execution checks sit under More
    check(loss.locator("[data-more]").get_attribute("aria-expanded") == "false" and loss.locator("[data-bias]").count() == 0, "the bias details wait under More")
    loss.locator("[data-more]").click(); pg.wait_for_timeout(200)
    bias = loss.locator("[data-bias]")
    summ = txt(bias.locator("[data-bias-summary]"))
    check(bias.get_attribute("data-bias") == "DXY" and summ == "DXY · M ↓ W ↑ D ?", f"one line: the market and its three ({summ!r})")
    check("with the trade" in txt(bias), "the weekly (DXY up) sides with EURUSD sold")

    # the daily, against the weekly: asked whether the weekly changed
    fb.get_by_role("group", name="DXY daily bias").get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
    check(B(pg).get("daily") == "Bearish" and "daily bias" not in txt(loss.locator("[data-review]")), "picked: saved for DXY that day, no longer needed")
    check(loss.locator("[data-against-daily]").count() == 1 and loss.get_by_text("Against daily", exact=True).count() == 1, "EURUSD sold against DXY down: said on the trade, not a flag")
    check(not any(f.lower().startswith("against") for f in T(pg)["loss"].get("behaviourFlags") or []), "no flag for it")
    ask = loss.locator("[data-bias-ask]")
    check(ask.count() == 1 and "weekly DXY is Bull" in txt(ask), f"the weekly says up, the daily down: has the weekly changed? ({txt(ask)!r})")
    ask.get_by_role("button", name=re.compile("^Yes: Bear from")).click(); pg.wait_for_timeout(250)
    check(B(pg).get("weekly") == "Bearish" and (nsf(pg, "settings")["bias"][TRADE_WK]["DXY"]["weekly"] == "Bullish" or TRADE_WK == DAY), "yes: the weekly is Bearish from this trade's day; before it stays Bullish")
    check(loss.locator("[data-bias-ask]").count() == 0 and "W ↓" in txt(fb), "asked once, answered")
    # changed again: the daily up against the weekly now down; this time it hasn't changed
    fb.get_by_role("group", name="DXY daily bias").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(250)
    loss.locator("[data-bias-ask]").get_by_role("button", name="No, just today").click(); pg.wait_for_timeout(250)
    check(B(pg).get("keepWeekly") is True and B(pg).get("weekly") == "Bearish" and loss.locator("[data-bias-ask]").count() == 0, "no: the weekly stays, not asked again that day")
    check(loss.get_by_text("Against daily", exact=True).count() == 0, "with the daily now: no chip")
    # the monthly, changed from the trade, from its day on
    bias.locator("[data-bias-more]").click(); pg.wait_for_timeout(150)
    mrow = bias.locator('[data-bias-row="Macro"]')
    check("counts from" in txt(mrow), "a change here counts from the trade's day on")
    mrow.get_by_role("group", name="Monthly bias for DXY").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(200)
    check(B(pg).get("macro") == "Bullish", "the monthly changed from that day")
    lt = bias.get_by_role("group", name="LTF bias"); lt.get_by_role("button", name="Bear").click(); pg.wait_for_timeout(200)
    check(T(pg)["loss"].get("ltfBias") == "Bearish", "the LTF is the trade's own")

    failed = sheet(loss, "failed", "What failed?")
    failed.get_by_role("button", name="LTF", exact=True).click(); failed.get_by_role("button", name="Daily", exact=True).click(); pg.wait_for_timeout(200)
    check(T(pg)["loss"].get("failed") == ["LTF", "Daily"], f"what failed: more than one ({T(pg)['loss'].get('failed')})")
    failed.get_by_role("button", name="Nothing failed").click(); pg.wait_for_timeout(200)
    check(T(pg)["loss"].get("failed") == ["None"], "nothing failed clears the rest")
    failed.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)

    ex = sheet(loss, "execution", "Execution")
    qs = [ex.locator("[data-check]").nth(i).get_attribute("data-check") for i in range(ex.locator("[data-check]").count())]
    check(qs == ["planVsImpulse", "filterBroken", "filterAvoid", "managed", "takeAgain"], f"a losing trade: the filter question, no profits question ({qs})")
    check(loss.locator("[data-finish] [data-check='liquidity']").count() == 1, "the draw on liquidity is asked in Finish, with the grade and setup")
    ex.get_by_role("group", name="Traded my plan, or impulse?").get_by_role("button", name="Impulse").click()
    ex.get_by_role("group", name="Broke a no-trade / low-probability filter?").get_by_role("button", name="Yes").click()
    ex.get_by_role("group", name="Would the filter have kept me out?").get_by_role("button", name="Yes").click(); pg.wait_for_timeout(250)
    t = T(pg)["loss"]
    check((t.get("planVsImpulse"), t.get("filterBroken"), t.get("filterAvoid")) == ("Impulse", "Yes", "Yes"), "execution answers saved")
    ex.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    row = loss.locator("[data-sheet-row='execution']").inner_text()
    check("Plan or impulse: Impulse" in row and "Broke a filter: Yes" in row, f"the row shows only the answers given ({row!r})")
    status = loss.locator("[data-review]").inner_text()
    check("grade · setup · draw on liquidity" in status, f"still needed: grade, setup and liquidity, nothing new ({status!r})")
    check(loss.locator(".review-need").count() == 3, "an amber dot on each needed question")
    for gone in ["Why did you enter?", "What went wrong or right?", "Entry timing", "Followed system risk?", "Entry model", "LTF confirmation"]:
        check(loss.get_by_text(gone, exact=True).count() == 0, f"no longer asked: {gone}")

    # Planned target, with its reward:risk
    pt = loss.get_by_label("Planned target"); pt.fill("1.09400"); pt.blur(); pg.wait_for_timeout(400)
    check(T(pg)["loss"].get("plannedTarget") == "1.09400" and "1:3 planned" in loss.inner_text(), "planned target 90 pips against a 30-pip stop: 1:3")
    axe(pg, "the new trade review")
    # Reviewing in a row: once it's done, "Next to review" opens the next one waiting
    check(loss.locator("[data-next-review]").count() == 0, "no Next button while the review is still open")
    loss.get_by_role("button", name="A", exact=True).click(); loss.get_by_role("group", name="Setup").get_by_role("button", name="NSS", exact=True).click()
    loss.get_by_role("group", name="Clear draw on liquidity?").get_by_role("button", name="Yes").click(); pg.wait_for_timeout(300)
    check(loss.locator("[data-review]").get_attribute("data-review") == "done" and loss.locator("[data-next-review]").count() == 1, "reviewed: a Next to review button")
    loss.locator("[data-next-review]").click(); pg.wait_for_timeout(500)
    opened = [rows.nth(i) for i in range(rows.count()) if rows.nth(i).locator(".trade-toggle").get_attribute("aria-expanded") == "true"]
    check(len(opened) == 1 and opened[0].get_attribute("data-trade-id") != "loss", "it opens the next trade still to review, and closes this one")
    opened[0].locator(".trade-toggle").click(); pg.wait_for_timeout(200)

    # ── The winning trade: the profits question, its older note kept ──
    win.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    win.locator("[data-more]").click(); pg.wait_for_timeout(200)
    ex = sheet(win, "execution", "Execution")
    qs = [ex.locator("[data-check]").nth(i).get_attribute("data-check") for i in range(ex.locator("[data-check]").count())]
    check("profitsOk" in qs and "filterAvoid" not in qs, f"a winner: the profits question, not the filter one ({qs})")
    ex.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    check("old note: swept the high" in win.locator('[data-old-note="whyEntered"]').inner_text(), "an earlier 'why did you enter' note still shows")
    win.get_by_role("group", name="Setup").get_by_role("button", name="Gene", exact=True).click(); pg.wait_for_timeout(200)
    check(T(pg)["win"].get("setupTag") == "Gene", "setup in one tap")
    win.locator(".trade-toggle").click(); pg.wait_for_timeout(200)

    # the other dollar trade that day shares the daily
    win.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    check(win.locator("[data-finish-bias]").get_by_role("button", name="Bull").get_attribute("aria-pressed") == "true", "GBPUSD that day: DXY's daily already there")
    win.locator(".trade-toggle").click(); pg.wait_for_timeout(200)

    # ── Weekly review: the four markets ──
    nav(pg, "Weekly review")
    wkb = pg.locator("[data-bias-week]")
    check(wkb.get_attribute("data-bias-week") == WK, f"the bias is for the week of {WK} ({wkb.get_attribute('data-bias-week')})")
    syms = [wkb.locator("[data-bias-sym]").nth(i).get_attribute("data-bias-sym") for i in range(wkb.locator("[data-bias-sym]").count())]
    check(syms == ["DXY", "XAUUSD", "USOIL", "NIFTY"], f"four markets, nothing else ({syms})")
    started = WK <= D.isoformat() and D.weekday() > 0
    check((wkb.locator("[data-bias-from]").count() == 1) == started, "during the week: a change counts from a day you pick")
    g = wkb.locator('[data-bias-sym="XAUUSD"]')
    g.get_by_role("group", name="Weekly").get_by_role("button", name="Bear").click(); pg.wait_for_timeout(200)
    line = g.get_by_label("Weekly in one line"); line.fill("drawing to last month's low"); line.blur(); pg.wait_for_timeout(400)
    from_day = D.isoformat() if started else WK
    x = (nsf(pg, "settings").get("bias") or {}).get(from_day, {}).get("XAUUSD", {})
    check(x.get("weekly") == "Bearish" and x.get("weeklyNote") == "drawing to last month's low", f"saved from {from_day}")
    if started:
        wkb.get_by_label("A change counts from").select_option(WK); pg.wait_for_timeout(150)
        wkb.locator('[data-bias-sym="USOIL"]').get_by_role("group", name="Monthly").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(200)
        check((nsf(pg, "settings").get("bias") or {}).get(WK, {}).get("USOIL", {}).get("macro") == "Bullish", "back-dated to Monday")
    axe(pg, "weekly review with the bias")
    pg.close()

    # ── Phone: the review fits ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    nav(ph, "Trades", True)
    ph.locator("[data-trade-row]").first.locator(".trade-toggle").click(); ph.wait_for_timeout(400)
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(ow <= 0, f"[phone] no sideways scroll with the review open ({ow}px)")
    pfb = ph.locator("[data-finish-bias]").first
    bx = pfb.bounding_box() if pfb.count() else None
    check(bx is not None and bx["x"] >= 0 and bx["x"] + bx["width"] <= 390, "[phone] the daily bias row fits")
    ph.close()
    b.close()
finish(errs)
