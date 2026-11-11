"""The trade review, slimmed down, and the weekly bias: macro and weekly set once a week per instrument in the weekly
review, shown in each trade's review with whether it sided with the trade; daily and LTF picked per trade; what
failed; the execution checklist (losing trades get the filter question, winners the profits one); stop, target and
planned target with their reward:risk; older notes kept. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset, sheet

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
D = dt.datetime.now(IST).date()
d = lambda n: (D + dt.timedelta(days=n)).isoformat()
monday = lambda day: day - dt.timedelta(days=day.weekday())
WK = (D + dt.timedelta(days=1)).isoformat() if D.weekday() == 6 else monday(D).isoformat()  # the week the weekly review sets
TRADE_WK = monday(D - dt.timedelta(days=1)).isoformat()  # the trades are from yesterday
P = lambda i, **k: {"id": i, "source": "manual", "platform": "FundingPips", "cur": "$", "direction": "Short", "status": "Closed", "market": "GBP/CHF", "stockName": "GBPCHF",
                    "entry": "1.10300", "stopLoss": "1.10600", "exitPrice": "1.10600", "qty": "1", "multiplier": 100000, "commission": 0, "swap": 0, "pnl": -372,
                    "date": d(-1), "exitDate": d(-1), "entryTime": "11:00", "exitTime": "12:00", **k}
SEED = [P("loss"), P("win", exitPrice="1.09700", pnl=744, entryTime="14:00", exitTime="15:00", whyEntered="old note: swept the high"),
        {"id": "kite", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX", "stockName": "CRUDEOIL26NOVFUT", "segment": "COM",
         "entry": "6000", "exitPrice": "6050", "stopLoss": "5980", "qty": "1", "multiplier": 100, "pnl": 5000, "date": d(-2), "exitDate": d(-2), "entryTime": "10:00", "exitTime": "11:00"}]
BIAS = {TRADE_WK: {"GBPCHF": {"macro": "Bearish", "macroNote": "the bigger story", "weekly": "Bullish", "weeklyNote": "into the high"}}}

def nav(pg, name, mobile=False):
    (pg.locator("nav.tabbar") if mobile else pg.locator("nav.sidebar")).get_by_role("button", name=re.compile("^" + re.escape(name))).first.click(); pg.wait_for_timeout(350)
def T(pg): return {t["id"]: t for t in nsf(pg, "trades")}
def seed(pg, world="prop"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, bias, world]) => { localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, bias, reviewSince: '2000-01-01',
        accounts: { FundingPips: { name: 'FundingPips', kind: 'prop', firm: 'FundingPips', program: 'fp-1step', phase: 'p1', size: 100000 } } }));
      localStorage.setItem('nsf_world', JSON.stringify(world)); }""", [SEED, BIAS, world])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1200}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav(pg, "Trades")
    rows = pg.locator("[data-trade-row]")
    win = rows.filter(has_text="+$744").first if rows.filter(has_text="+$744").count() else rows.nth(0)
    loss = [rows.nth(i) for i in range(rows.count()) if "−$372" in rows.nth(i).inner_text()][0]

    # ── The losing trade ──
    loss.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    # Finish first (JR2): the bias, what failed and the execution checks sit under More until the review is done
    check(loss.locator("[data-more]").get_attribute("aria-expanded") == "false" and loss.locator("[data-bias]").count() == 0, "the bias waits under More while the review is open")
    loss.locator("[data-more]").click(); pg.wait_for_timeout(200)
    bias = loss.locator("[data-bias]")
    check(bias.get_attribute("data-bias") == "GBPCHF", "the review knows the instrument")
    # One line on the trade (JR8): what's set and whether the trade went with it; notes, daily and LTF a tap away
    summ = bias.locator("[data-bias-summary]").inner_text()
    check(summ == "Bear macro · Bull weekly" and bias.locator('[data-bias-row]').count() == 0, f"one bias line, details folded ({summ!r})")
    bias.locator("[data-bias-more]").click(); pg.wait_for_timeout(150)
    macro = bias.locator('[data-bias-row="Macro"]').inner_text(); weekly = bias.locator('[data-bias-row="Weekly"]').inner_text()
    check("Bearish" in macro and "with the trade" in macro and "the bigger story" in macro, f"macro from the weekly review, with a short: sides with it ({macro!r})")
    check("Bullish" in weekly and "against the trade" in weekly, f"weekly bullish against a short ({weekly!r})")
    bias.get_by_role("group", name="Daily bias").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(200)
    check(T(pg)["loss"].get("dailyBias") == "Bullish" and "against the trade" in bias.locator('[data-bias-row="Daily"]').inner_text(), "daily picked: Bullish, against the short")
    note = bias.get_by_label("Daily in one line"); note.fill("swept the Asia high"); note.blur(); pg.wait_for_timeout(400)
    check(T(pg)["loss"].get("dailyNote") == "swept the Asia high", "the daily line is saved")
    bias.get_by_role("group", name="Daily bias").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(200)
    check(not T(pg)["loss"].get("dailyBias"), "tapping the picked one clears it")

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

    # ── Weekly review: set the bias for the week ──
    nav(pg, "Weekly review")
    wkb = pg.locator("[data-bias-week]")
    check(wkb.get_attribute("data-bias-week") == WK, f"the bias is for the week of {WK} ({wkb.get_attribute('data-bias-week')})")
    syms = [wkb.locator("[data-bias-sym]").nth(i).get_attribute("data-bias-sym") for i in range(wkb.locator("[data-bias-sym]").count())]
    check("GBPCHF" in syms and "CRUDEOIL" in syms, f"the instruments you trade, named without the contract ({syms})")
    g = wkb.locator('[data-bias-sym="GBPCHF"]')
    check(g.locator("[data-carried]").count() == (1 if WK != TRADE_WK else 0), "an earlier week's macro shows as carried")
    g.get_by_role("group", name="Weekly").get_by_role("button", name="Bear").click(); pg.wait_for_timeout(200)
    line = g.get_by_label("Weekly in one line"); line.fill("drawing to last month's low"); line.blur(); pg.wait_for_timeout(400)
    c = wkb.locator('[data-bias-sym="CRUDEOIL"]')
    c.get_by_role("group", name="Macro").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(200)
    bias = nsf(pg, "settings").get("bias", {})
    check(bias.get(WK, {}).get("GBPCHF", {}).get("weekly") == "Bearish" and bias[WK]["GBPCHF"].get("weeklyNote") == "drawing to last month's low", "the week's bias is saved as you pick it")
    check(bias.get(WK, {}).get("CRUDEOIL", {}).get("macro") == "Bullish", "and per instrument")
    wkb.get_by_label("Add an instrument").fill("xauusd"); wkb.get_by_role("button", name="Add", exact=True).click(); pg.wait_for_timeout(200)
    check(wkb.locator('[data-bias-sym="XAUUSD"]').count() == 1, "an instrument added by hand")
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
    ph.close()
    b.close()
finish(errs)
