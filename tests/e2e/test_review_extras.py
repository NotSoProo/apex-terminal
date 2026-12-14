"""The review's additions (#84, Dec 2026): the target on the trade review with its planned R; a mistake logged on a trade
(the mistake, the thought process, mindset and trigger), shown on the review, edited and deleted, and one on the whole
day; a setup you didn't take from Quick add, in R, in the journal under its day and in Review → Day; the check after
the session (the day's bias per market, the draw on liquidity, the scenario, the plan, a line), saved; Review → Month in
numbers against hand-worked figures (every rule followed vs a rule missed, mistakes with their cost, setups not taken)
and in words; the lists edited in Settings; axe and a phone. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, IST, NO_NUDGES, axe, check, finish, launch, nsf, ready, reset, go, open_trade, open_settings, review_tab

D = dt.datetime.now(IST).date(); TODAY = D.isoformat(); MONTH = TODAY[:7]
TARGET_FROM = "2026-12-15"
ALL = {"range": True, "smt": True, "keytime": True, "ob": True, "closing": True, "news": True}
ACCT = {"FP": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "tz": "ny", "start": "2026-01-01"}}
def T(i, pnl, **k):
    # the Dow (no bias market: its own daily bias); (40,000 − 39,990) × 1 × 100 = $1,000 at the stop, so $1,000 is 1R
    return {"id": i, "source": "manual", "platform": "FP", "cur": "$", "direction": "Long", "status": "Closed", "market": "US30", "stockName": "US30",
            "entry": "40000", "stopLoss": "39990", "target": "40020", "exitPrice": "40010", "qty": "1", "multiplier": 100, "commission": 0, "swap": 0, "pnl": pnl,
            "date": TODAY, "exitDate": TODAY, "entryTime": "10:00", "exitTime": "11:00", "setupTag": "NSS 4H", "dailyBias": "Bullish",
            "checks": dict(ALL), "mood": "Calm", "exitType": "Target" if pnl > 0 else "Stop", **k}
# The month (hand-worked): 4 trades, 2 won (50%), net +2 +1 −1 −1 = +1R; lines 28 answered, 26 aligned (93%);
# every rule followed: t1, t2, 2 of 2 won, avg +1.5R; a rule missed: t3, t4, 0 of 2, avg −1R
TRADES = [T("t1", 2000), T("t2", 1000), T("t3", -1000, target="", checks={**ALL, "smt": False}), T("t4", -1000, checks={**ALL, "ob": False})]
SETTINGS = {"totalCapital": 1000000, "reviewSince": "2000-01-01", "reviewV2From": "2026-11-16", "accounts": ACCT,
            "bias": {TODAY: {"XAUUSD": {"daily": "Bullish"}, "DXY": {"daily": "Bearish"}}}}
errs = []

def seed(pg, trades=TRADES, settings=SETTINGS):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('prop')); eval(n); }""", [trades, settings, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
def reviews(pg): return nsf(pg, "reviews") or {}
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""
def dialog(pg): return pg.get_by_role("dialog")
def chip(scope, name): scope.get_by_role("button", name=name, exact=True).first.click(); scope.page.wait_for_timeout(120)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1100}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── the trade review: the target, then a mistake ──
    go(pg, "Trades")
    row = open_trade(pg.locator("[data-trade-id='t3']"))
    rv = row.locator("[data-review-v2]")
    left = txt(rv.locator("[data-rv2-left]"))
    check(("target" in left) == (TODAY >= TARGET_FROM), f"the target asked for from {TARGET_FROM} ({left!r})")
    rv.locator("[data-rv2-target] input").fill("40030"); rv.locator("[data-rv2-target] input").blur(); pg.wait_for_timeout(500)
    check(next(t for t in nsf(pg, "trades") if t["id"] == "t3").get("target") in ("40030", 40030), "the target saved on the trade")
    check("3R planned" in txt(rv.locator("[data-rv2-planned]")), f"its planned R: 30 over 10 ({txt(rv.locator('[data-rv2-planned]'))!r})")
    check(rv.locator("[data-trade-mistakes]").count() == 0, "no mistakes card until one is logged")
    rv.locator("[data-log-mistake]").click(); pg.wait_for_timeout(300)
    sh = dialog(pg)
    check(sh.locator("[data-mistake-sheet]").count() == 1 and sh.get_by_role("button", name="Save mistake").is_disabled(), "the mistake sheet opens; Save waits for a mistake")
    axe(pg, "the mistake sheet")
    chip(sh, "Moved my stop"); sh.get_by_label("My thought process").fill("It would sweep the low and turn")
    chip(sh, "Anxious"); chip(sh, "Previous loss")
    sh.get_by_role("button", name="Save mistake").click(); pg.wait_for_timeout(500)
    ms = {k: v for k, v in reviews(pg).items() if k.startswith("mistake_")}
    m = next(iter(ms.values()), {})
    check(len(ms) == 1 and m.get("tradeId") == "t3" and m.get("mistake") == "Moved my stop" and m.get("mindset") == "Anxious"
          and m.get("trigger") == "Previous loss" and m.get("thought") == "It would sweep the low and turn" and m.get("day") == TODAY, f"saved with the review's entries ({m})")
    card = txt(rv.locator("[data-trade-mistakes]"))
    check("Moved my stop" in card and "Anxious · previous loss" in card, f"shown on the review ({card!r})")
    # edit it, then a second, then delete the second
    rv.locator("[data-trade-mistakes] [data-mistake]").first.click(); pg.wait_for_timeout(300)
    sh = dialog(pg); chip(sh, "Frustrated"); sh.get_by_role("button", name="Save changes").click(); pg.wait_for_timeout(400)
    check(next(iter({k: v for k, v in reviews(pg).items() if k.startswith("mistake_")}.values()))["mindset"] == "Frustrated", "edited in place")
    rv.locator("[data-log-mistake]").click(); pg.wait_for_timeout(300)
    sh = dialog(pg); chip(sh, "Oversized"); sh.get_by_role("button", name="Save mistake").click(); pg.wait_for_timeout(400)
    check(rv.locator("[data-trade-mistakes] [data-mistake]").count() == 2, "two on the trade")
    rv.locator("[data-trade-mistakes] [data-mistake]").nth(1).click(); pg.wait_for_timeout(300)
    dialog(pg).locator("[data-mistake-delete]").click(); pg.wait_for_timeout(400)
    check(rv.locator("[data-trade-mistakes] [data-mistake]").count() == 1 and len([k for k in reviews(pg) if k.startswith("mistake_")]) == 1, "deleted")

    # ── a setup I didn't take, from Quick add ──
    pg.locator("header [data-add-trade]").first.click(); pg.wait_for_timeout(400)
    pg.locator("[data-qa-setup] button").click(); pg.wait_for_timeout(400)
    sh = dialog(pg)
    check(sh.locator("[data-setup-sheet]").count() == 1 and sh.get_by_role("button", name="Save setup").is_disabled(), "Quick add's link opens the setup sheet, Save waiting")
    sh.get_by_role("group", name="Missed or skipped").get_by_role("button", name="Chose not to take it").click()
    sh.get_by_label("Market").fill("eurusd"); sh.get_by_label("Time").fill("19:15")
    sh.get_by_role("group", name="Direction").get_by_role("button", name="Short").click()
    sh.get_by_label("Entry").fill("1.0532"); sh.get_by_label("Stop").fill("1.0547"); sh.get_by_label("Target").fill("1.0487")
    sh.get_by_label("Why not").fill("Felt late")
    check("Still needed: what price did" in txt(sh.locator("[data-setup-r]")), "it says what's still needed")
    chip(sh, "Hit target")
    check("+3R" in txt(sh.locator("[data-setup-r]")), f"it would have made +3R: 45 pips over 15 ({txt(sh.locator('[data-setup-r]'))!r})")
    axe(pg, "the setup sheet")
    sh.get_by_role("button", name="Save setup").click(); pg.wait_for_timeout(500)
    ss = [v for k, v in reviews(pg).items() if k.startswith("setup_")]
    check(len(ss) == 1 and ss[0]["market"] == "EURUSD" and ss[0]["kind"] == "skipped" and ss[0]["why"] == "Felt late" and ss[0]["day"] == TODAY, f"saved ({ss})")
    check(not any(t.get("market") == "EURUSD" for t in nsf(pg, "trades")), "never a trade: no money anywhere")
    go(pg, "Trades")
    jr = txt(pg.locator(f"[data-journal-setups='{TODAY}']"))
    check("EURUSD" in jr and "Not taken" in jr and "+3R" in jr and "chose not to" in jr, f"in the journal under its day ({jr!r})")

    # ── Review → Day: the check after the session, the day's setups ──
    review_tab(pg, "Day")
    dc = pg.locator("[data-day-check]")
    bias_rows = pg.locator("[data-day-bias]").evaluate_all("els => els.map(e => e.dataset.dayBias)")
    check(bias_rows == ["DXY", "XAUUSD"], f"a row for each market with a daily bias today ({bias_rows})")
    pg.locator("[data-day-bias='XAUUSD']").get_by_role("button", name="Right").click()
    pg.locator("[data-day-bias='DXY']").get_by_role("button", name="Partly").click()
    pg.locator("[data-day-choice='dol']").get_by_role("button", name="Yes").click()
    pg.locator("[data-day-choice='scenario']").get_by_role("button", name="My main").click()
    pg.locator("[data-day-choice='plan']").get_by_role("button", name="No").click(); pg.wait_for_timeout(150)
    check(pg.locator("[data-day-mistake]").count() == 1, "didn't follow the plan: a link to log it as a mistake")
    pg.locator("[data-day-lesson] input, input[data-day-lesson]").first.fill("Waited for the close; the second entry was greed")
    pg.locator("[data-day-save]").click(); pg.wait_for_timeout(400)
    day = reviews(pg).get("day_" + TODAY, {})
    check(day.get("bias") == {"XAUUSD": "right", "DXY": "partly"} and day.get("dol") == "yes" and day.get("scenario") == "main" and day.get("plan") == "no"
          and day.get("lesson", "").startswith("Waited") and day.get("completedAt"), f"the day saved ({day})")
    check(pg.locator("[data-day-save]").inner_text() == "Saved", "and says so")
    pg.locator("[data-day-mistake]").click(); pg.wait_for_timeout(300)
    sh = dialog(pg)
    check(sh.get_by_role("group", name="About").count() == 0, "a mistake from the day is the day's")
    chip(sh, "Overtraded"); chip(sh, "Bored"); sh.get_by_role("button", name="Save mistake").click(); pg.wait_for_timeout(400)
    check("EURUSD" in txt(pg.locator("[data-day-setups]")), "the day's setups not taken")
    axe(pg, "Review → Day")

    # ── Review → Month: the numbers against hand-worked figures, then the words ──
    pg.goto(BASE + f"review/month/{MONTH}"); ready(pg); pg.wait_for_timeout(800)
    nums = {k: txt(pg.locator(f"[data-month-{k}]")) for k in ("trades", "win", "net", "rules")}
    check(nums == {"trades": "4", "win": "50%", "net": "+1R", "rules": "93%"}, f"4 trades, 50% won, +1R, 26 of 28 lines aligned ({nums})")
    fol, mis = txt(pg.locator("[data-rules='followed']")), txt(pg.locator("[data-rules='missed']"))
    check("Every rule followed · 2" in fol and "100%" in fol and "avg +1.5R" in fol, f"every rule followed: 2 of 2 won, avg +1.5R ({fol!r})")
    check("A rule missed · 2" in mis and "0%" in mis and "avg −1R" in mis, f"a rule missed: 0 of 2, avg −1R ({mis!r})")
    mm = txt(pg.locator("[data-month-mistake='Moved my stop']"))
    check("1×" in mm and "−1R" in mm and "previous loss" in mm, f"Moved my stop: once, on t3 (−1R), after a previous loss ({mm!r})")
    check("on the day, not a trade" in txt(pg.locator("[data-month-mistake='Overtraded']")), "the day's mistake: no R")
    sk = txt(pg.locator("[data-month-setup='skipped']"))
    check("Chose not to · 1" in sk and "1 hit target" in sk and "+3R passed up" in sk, f"setups not taken ({sk!r})")
    check(pg.get_by_label("Recurring weaknesses").get_attribute("placeholder").startswith("Hint:"), "a hint from the month's top mistake")
    pg.get_by_label("Strengths").fill("Waited for confirmation on every A+")
    pg.get_by_label("Priorities for next month").fill("Stop stays where it is")
    pg.locator("[data-month-words] [data-review-save]").click(); pg.wait_for_timeout(400)
    mw = reviews(pg).get(MONTH, {})
    check(mw.get("strengths", "").startswith("Waited") and mw.get("priorities") == "Stop stays where it is" and mw.get("completedAt"), f"the month's words saved ({mw})")
    axe(pg, "Review → Month")

    # ── Settings: the lists ──
    open_settings(pg)
    ta = pg.locator("[data-review-lists] textarea").first
    ta.fill(ta.input_value() + "\nLate entry")
    pg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(400)
    check("Late entry" in (nsf(pg, "settings").get("reviewLists") or {}).get("mistakes", []), "a mistake added to the list")
    review_tab(pg, "Day"); pg.locator("[data-day-mistake]").click(); pg.wait_for_timeout(300)
    check(dialog(pg).get_by_role("button", name="Late entry").count() == 1, "and offered in the sheet")
    dialog(pg).get_by_role("button", name="Close").first.click(); pg.wait_for_timeout(200)

    # ── a phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    review_tab(ph, "Day")
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(ow <= 0 and ph.locator("[data-day-check]").is_visible(), f"[phone] the day's check fits ({ow}px over)")
    ph.goto(BASE + f"review/month/{MONTH}"); ready(ph); ph.wait_for_timeout(700)
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(ow <= 0 and ph.locator("[data-rules-card]").is_visible(), f"[phone] the month fits ({ow}px over)")
    finish(errs)
