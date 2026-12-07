"""The trade review, slimmed down, and the three-level bias (#51, #75): monthly and weekly on seven markets (Nifty 50,
DXY, EURUSD, Gold / Silver, Oil, Nasdaq / S&P, BTC), set on the Bias card at the top of Review in both worlds (the
weekly review shows the same card): a late first pick covering the whole week or month, a change from a day, last
month's monthly carried faint until kept; the reminder on the Dashboard and the dot on Review until all seven are set.
Each trade reads its bias through the markets (AUDUSD sold is a bet on DXY up; EURUSD its own; NAS100 and BTC their
rows; the Dow none); the daily bias, one per market and day, asked in Finish and needed to finish a prop trade; the
question when it goes against the weekly; "Against daily" on the trade; what failed; the execution checklist (losing
trades get the filter question, winners the profits one); older notes kept. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset, sheet

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
D = dt.datetime.now(IST).date()
d = lambda n: (D + dt.timedelta(days=n)).isoformat()
monday = lambda day: day - dt.timedelta(days=day.weekday())
CARD = D + dt.timedelta(days=1) if D.weekday() == 6 else D  # the day the Bias card speaks for: Sunday's is next week's
WK = monday(CARD).isoformat()                                 # the week it sets
MS = CARD.replace(day=1).isoformat()                          # the month it sets
LAST_MONTH = (CARD.replace(day=1) - dt.timedelta(days=20)).isoformat()
TRADE_WK = monday(D - dt.timedelta(days=1)).isoformat()  # the trades are from yesterday
DAY = d(-1)
P = lambda i, **k: {"id": i, "source": "manual", "platform": "FundingPips", "cur": "$", "direction": "Short", "status": "Closed", "market": "AUDUSD", "stockName": "AUDUSD",
                    "entry": "1.10300", "stopLoss": "1.10600", "exitPrice": "1.10600", "qty": "1", "multiplier": 100000, "commission": 0, "swap": 0, "pnl": -300,
                    "date": DAY, "exitDate": DAY, "entryTime": "11:00", "exitTime": "12:00", **k}
SEED = [P("loss"), P("win", market="GBPUSD", stockName="GBPUSD", entry="1.30300", stopLoss="1.30600", exitPrice="1.29700", pnl=600, entryTime="14:00", exitTime="15:00", whyEntered="old note: swept the high"),
        {"id": "kite", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX", "stockName": "CRUDEOIL26NOVFUT", "segment": "COM",
         "entry": "6000", "exitPrice": "6050", "stopLoss": "5980", "qty": "1", "multiplier": 100, "pnl": 5000, "date": d(-2), "exitDate": d(-2), "entryTime": "10:00", "exitTime": "11:00"},
        # #75's markets, the day before: EURUSD its own, Nasdaq / S&P, BTC; the Dow none
        P("eu", market="EURUSD", stockName="EURUSD.r", direction="Long", entry="1.08000", stopLoss="1.07700", exitPrice="1.08300", pnl=300, entryTime="09:00", exitTime="10:00"),
        P("nas", market="NAS100", stockName="NAS100", direction="Long", entry="21000", stopLoss="20900", exitPrice="21100", qty="1", multiplier=1, pnl=100, entryTime="16:00", exitTime="17:00"),
        P("btc", market="BTCUSD", stockName="BTCUSD", direction="Short", entry="95000", stopLoss="96000", exitPrice="94000", qty="0.1", multiplier=1, pnl=100, entryTime="18:00", exitTime="19:00"),
        P("dow", market="US30", stockName="US30", direction="Long", entry="44000", stopLoss="43900", exitPrice="44100", qty="1", multiplier=1, pnl=100, entryTime="20:00", exitTime="21:00")]
BIAS = {TRADE_WK: {"DXY": {"macro": "Bearish", "macroNote": "the bigger story", "weekly": "Bullish", "weeklyNote": "into the high"},
                   "EURUSD": {"macro": "Bullish", "weekly": "Bearish"}}}

def nav(pg, name, mobile=False):
    (pg.locator("nav.tabbar") if mobile else pg.locator("nav.sidebar")).get_by_role("button", name=re.compile("^" + re.escape(name))).first.click(); pg.wait_for_timeout(350)
def T(pg): return {t["id"]: t for t in nsf(pg, "trades")}
def B(pg, day=DAY): return (nsf(pg, "settings").get("bias") or {}).get(day, {}).get("DXY", {})
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""
def seed(pg, world="prop"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, bias, world, from]) => { localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_settings', JSON.stringify({ reviewV2From: '2099-01-01', totalCapital: 1000000, bias, reviewSince: '2000-01-01', dailyBiasFrom: from, biasMarketsFrom: '2000-01-01',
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

    # ── The losing trade: AUDUSD sold, a bet on DXY up ──
    loss.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    fb = loss.locator("[data-finish-bias]")
    check(fb.get_attribute("data-finish-bias") == "DXY", "Finish asks the daily bias on the trade's market: DXY for AUDUSD")
    check("M ↓ W ↑ D" in txt(fb), f"beside the monthly and weekly as they stood that day ({txt(fb)!r})")
    status = txt(loss.locator("[data-review]"))
    check("daily bias" in status and loss.locator("[data-finish-bias] .review-need").count() == 1, f"a prop trade needs it to finish ({status!r})")
    # Finish first (JR2): the bias details, what failed and the execution checks sit under More
    check(loss.locator("[data-more]").get_attribute("aria-expanded") == "false" and loss.locator("[data-bias]").count() == 0, "the bias details wait under More")
    loss.locator("[data-more]").click(); pg.wait_for_timeout(200)
    bias = loss.locator("[data-bias]")
    summ = txt(bias.locator("[data-bias-summary]"))
    check(bias.get_attribute("data-bias") == "DXY" and summ == "DXY · M ↓ W ↑ D ?", f"one line: the market and its three ({summ!r})")
    check("with the trade" in txt(bias), "the weekly (DXY up) sides with AUDUSD sold")

    # the daily, against the weekly: asked whether the weekly changed
    fb.get_by_role("group", name="DXY daily bias").get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
    check(B(pg).get("daily") == "Bearish" and "daily bias" not in txt(loss.locator("[data-review]")), "picked: saved for DXY that day, no longer needed")
    check(loss.locator("[data-against-daily]").count() == 1 and loss.get_by_text("Against daily", exact=True).count() == 1, "AUDUSD sold against DXY down: said on the trade, not a flag")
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

    # ── #75: EURUSD reads its own, Nasdaq / S&P and BTC theirs, the Dow none ──
    for tid, mkt, mw in [("eu", "EURUSD", "M ↑ W ↓ D"), ("nas", "NASSPX", "M ? W ? D"), ("btc", "BTC", "M ? W ? D")]:
        r = pg.locator(f"[data-trade-id='{tid}']"); r.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
        f = r.locator("[data-finish-bias]")
        check(f.get_attribute("data-finish-bias") == mkt, f"#75: {tid} asks the daily on {mkt} ({f.get_attribute('data-finish-bias')})")
        check(mw in txt(f), f"#75: {tid}'s monthly and weekly are {mkt}'s own ({txt(f)!r})")
        check("daily bias" in txt(r.locator("[data-review]")), f"#75: a prop {tid} trade needs the daily to finish")
        if tid == "eu":
            check(r.locator("[data-against-daily]").count() == 0, "EURUSD bought with EURUSD's weekly down: no warning that EURUSD and DXY disagree")
            dxy_daily = B(pg, DAY).get("daily")
            f.get_by_role("group", name="EURUSD daily bias").get_by_role("button", name="Bull").click(); pg.wait_for_timeout(250)
            ask = r.locator("[data-bias-ask]")
            check(ask.count() == 1 and "weekly EURUSD is Bear" in txt(ask), f"#75: the 'weekly changed?' ask on EURUSD's own weekly ({txt(ask)!r})")
            check(B(pg, DAY).get("daily") == dxy_daily and (nsf(pg, "settings")["bias"][DAY].get("EURUSD") or {}).get("daily") == "Bullish", "#75: EURUSD's daily is its own, DXY's stays")
            ask.get_by_role("button", name="No, just today").click(); pg.wait_for_timeout(200)
        r.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
    dow = pg.locator("[data-trade-id='dow']"); dow.locator(".trade-toggle").click(); pg.wait_for_timeout(400)
    check(dow.locator("[data-finish-bias]").count() == 0 and "daily bias" not in txt(dow.locator("[data-review]")), "#75: US30 (the Dow) has no bias market, nothing asked")
    dow.locator(".trade-toggle").click(); pg.wait_for_timeout(200)

    # ── #75: the reminder on the Dashboard and the dot on Review ──
    pg.evaluate("""([ms, last]) => { const s = JSON.parse(localStorage.getItem('nsf_settings'));
      s.bias[last] = { ...(s.bias[last] || {}), XAUUSD: { macro: 'Bullish' } }; localStorage.setItem('nsf_settings', JSON.stringify(s)); }""", [MS, LAST_MONTH])
    pg.reload(); ready(pg); pg.wait_for_timeout(600)
    nav(pg, "Dashboard")
    rem = pg.locator("[data-bias-reminder]")
    # on a Monday no market has this week's weekly yet: it says "all 7 markets" rather than naming them
    wk = txt(rem.locator("[data-bias-due='weekly']"))
    check(rem.count() == 1 and ("Nasdaq / S&P" in wk or "all 7 markets" in wk) and "BTC" in txt(rem), f"the Dashboard says which weekly is missing ({txt(rem)!r})")
    check(rem.locator("[data-bias-due='monthly']").count() == 1, "and the month's monthly")
    check(pg.locator("nav.sidebar [data-bias-dot]").count() == 1, "a dot on Review")
    check(pg.locator("[role=dialog]").count() == 0, "no pop-up")
    rem.locator("[data-bias-open]").click(); pg.wait_for_timeout(500)

    # ── #75: the Bias card, top of Review, in Prop ──
    card = pg.locator("[data-review-page] [data-bias-card]")
    check(card.count() == 1 and card.get_attribute("data-bias-card") == WK, f"Set bias opens Review with the card on top, for the week of {WK}")
    check(pg.locator("[data-review-page] > *").first.get_attribute("data-bias-card") == WK, "the card is the first thing on Review")
    syms = [card.locator("[data-bias-sym]").nth(i).get_attribute("data-bias-sym") for i in range(card.locator("[data-bias-sym]").count())]
    check(syms == ["NIFTY", "DXY", "EURUSD", "XAUUSD", "USOIL", "NASSPX", "BTC"], f"seven rows ({syms})")
    check(f"week of" in txt(card.locator("h2")) and re.search(r"\d of 7 set", txt(card)) is not None, f"header: the week and N of 7 set ({txt(card.locator('h2'))!r})")
    BS = lambda day, m: (nsf(pg, "settings").get("bias") or {}).get(day, {}).get(m, {})
    # last month's monthly, faint until kept
    gm = card.locator('[data-bias-sym="XAUUSD"]').get_by_role("group", name="Gold / Silver monthly")
    kept = gm.locator("button.carried")
    check(kept.count() == 1 and kept.get_attribute("data-v") == "Bullish" and kept.get_attribute("aria-pressed") == "false", "Gold / Silver: last month's Bull carried over, faint, not set")
    kept.click(); pg.wait_for_timeout(250)
    check(BS(MS, "XAUUSD").get("macro") == "Bullish" and gm.locator("[aria-pressed=true]").get_attribute("data-v") == "Bullish", f"tapped: kept from the 1st ({MS})")
    # BTC's weekly, set late: the whole week
    bw = card.locator('[data-bias-sym="BTC"]').get_by_role("group", name="BTC weekly")
    bw.get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
    check(BS(WK, "BTC").get("weekly") == "Bearish", f"a first pick counts from Monday ({WK}), whatever the day")
    # corrected in the same visit: it replaces the first pick, the week isn't split
    bw.get_by_role("button", name="Bull").click(); pg.wait_for_timeout(250)
    check(BS(WK, "BTC").get("weekly") == "Bullish" and not BS(D.isoformat(), "BTC").get("weekly") if WK != D.isoformat() else BS(WK, "BTC").get("weekly") == "Bullish", "a first pick corrected right away replaces itself")
    # another visit: a change counts from today (Sunday's card: from next Monday)
    nav(pg, "Dashboard"); nav(pg, "Daily review")
    card = pg.locator("[data-review-page] [data-bias-card]"); bw = card.locator('[data-bias-sym="BTC"]').get_by_role("group", name="BTC weekly")
    bw.get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
    started = WK < D.isoformat()
    if started:
        check(BS(WK, "BTC").get("weekly") == "Bullish" and BS(D.isoformat(), "BTC").get("weekly") == "Bearish", "a change counts from today; the days before keep Bull")
        bw.get_by_role("button", name="Bull").click(); pg.wait_for_timeout(250)
        check(BS(WK, "BTC").get("weekly") == "Bullish", "tapping Bull (Monday's, already in place) on a later day leaves Monday alone")
        check(BS(D.isoformat(), "BTC").get("weekly") == "Bullish", "…and is today's change")
        bw.get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
        card.get_by_label("A change counts from").select_option(WK); pg.wait_for_timeout(150)
        bw.get_by_role("button", name="Bear").click(); pg.wait_for_timeout(250)
        check(BS(WK, "BTC").get("weekly") == "Bearish" and not BS(D.isoformat(), "BTC").get("weekly"), "back-dating the pick you have: from Monday on, today's entry folded in")
    else:
        check(BS(WK, "BTC").get("weekly") == "Bearish", "on the week's first day a change is the week's")
        check(card.locator("[data-bias-from] select").count() == 0, "nothing to back-date to yet")
    # a note before the weekly, kept with it
    note = card.get_by_label("Nasdaq / S&P note"); note.fill("CPI on Wednesday"); note.blur(); pg.wait_for_timeout(450)
    check(BS(WK, "NASSPX").get("weeklyNote") == "CPI on Wednesday", "one line a row, saved with the week")
    # set them all: monthly kept or picked, weekly picked; neutral counts
    if card.locator("[data-bias-keep-month]").count(): card.locator("[data-bias-keep-month]").click(); pg.wait_for_timeout(200)
    for m in syms:
        row = card.locator(f'[data-bias-sym="{m}"]')
        for g in row.get_by_role("group").all():
            if g.locator("[aria-pressed=true]").count() == 0: g.get_by_role("button", name="Neutral").click(); pg.wait_for_timeout(120)
    check(txt(card.locator("[data-bias-count]")) == "7 of 7 set" and card.locator(".bc-dot").count() == 0, f"all seven set ({txt(card.locator('[data-bias-count]'))!r})")
    check(pg.locator("nav.sidebar [data-bias-dot]").count() == 0, "the dot goes")
    nav(pg, "Dashboard")
    check(pg.locator("[data-bias-reminder]").count() == 0, "and the reminder")
    axe(pg, "the Bias card and the Dashboard without the reminder")
    nav(pg, "Daily review")
    axe(pg, "Review with the Bias card")

    # ── The weekly review shows the same card ──
    nav(pg, "Weekly review")
    wkb = pg.get_by_role("dialog").locator("[data-bias-card]")
    check(wkb.get_attribute("data-bias-card") == WK and txt(wkb.locator("[data-bias-count]")) == "7 of 7 set", f"the weekly review: the same card, the same picks ({wkb.get_attribute('data-bias-card')})")
    axe(pg, "weekly review with the Bias card")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.close()

    # ── Personal: the card on Review and the reminder too ──
    pp = b.new_page(viewport={"width": 1440, "height": 1000})
    pp.on("pageerror", lambda e: errs.append(str(e)))
    seed(pp, "personal")
    nav(pp, "Dashboard")
    check(pp.locator("[data-bias-reminder]").count() == 1 and pp.locator("nav.sidebar [data-bias-dot]").count() == 1, "Personal: the reminder and the dot")
    nav(pp, "Daily review")
    check(pp.locator("[data-review-page] [data-bias-card]").count() == 1, "Personal: the card on Review")
    pp.locator('[data-bias-sym="NIFTY"]').get_by_role("group", name="Nifty 50 weekly").get_by_role("button", name="Bull").click(); pp.wait_for_timeout(250)
    check((nsf(pp, "settings").get("bias") or {}).get(WK, {}).get("NIFTY", {}).get("weekly") == "Bullish", "one bias for both worlds")
    pp.close()

    # ── Phone: the review fits; the card two lines a row ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    check(ph.locator(".tabbar [data-bias-dot]").count() == 1, "[phone] a dot on the Review tab")
    nav(ph, "Review", True)
    pc = ph.locator("[data-bias-card]")
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(pc.count() == 1 and ow <= 0, f"[phone] the card on Review, no sideways scroll ({ow}px)")
    r0 = pc.locator('[data-bias-sym="NASSPX"]')
    nb, mb, wb = (r0.get_by_label("Nasdaq / S&P note").bounding_box(), r0.get_by_role("group", name="Nasdaq / S&P monthly").bounding_box(), r0.get_by_role("group", name="Nasdaq / S&P weekly").bounding_box())
    check(abs(mb["y"] - wb["y"]) < 2 and nb["y"] > mb["y"] + mb["height"] - 1 and wb["x"] + wb["width"] <= 390, "[phone] two lines: name, monthly and weekly, then the note")
    axe(ph, "[phone] the Bias card")
    nav(ph, "Trades", True)
    ph.locator("[data-trade-id='loss'] .trade-toggle").click(); ph.wait_for_timeout(400)
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(ow <= 0, f"[phone] no sideways scroll with the review open ({ow}px)")
    pfb = ph.locator("[data-finish-bias]").first
    bx = pfb.bounding_box() if pfb.count() else None
    check(bx is not None and bx["x"] >= 0 and bx["x"] + bx["width"] <= 390, "[phone] the daily bias row fits")
    ph.close()
    b.close()
finish(errs)
