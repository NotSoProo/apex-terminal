"""#84 phase 3e, the money fixes before the new design, on screen: the daily and monthly loss limits in Settings with a
warning when the day's limit is bigger than the week's; Room ignoring an open gain; a prop trade with no stop taking
1% of the account as its 1R until you set its planned risk, and one with a stop measured from it; the weekly review's
return, time-weighted, per book. Made-up figures only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, check, finish, launch, nsf, ready, reset, open_trade, go

D = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()
d = lambda days=0: (D + dt.timedelta(days=days)).isoformat()
NOW_MS = int(dt.datetime.now(dt.timezone.utc).timestamp() * 1000)
# Kite ₹10L, Offline ₹2L, each its own. Today: Kite lost ₹4K on one closed trade; a crude position carried in is up ₹6K today
KITE = {"id": "k1", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX Gold Mini", "stockName": "GOLDM",
        "segment": "COM", "entry": "72000", "stopLoss": "71000", "exitPrice": "71600", "qty": "1", "multiplier": 10, "pnl": -4000,
        "combinedCharges": {"totalInr": 0}, "date": d(), "exitDate": d(), "entryTime": "10:00", "exitTime": "11:00"}
OFF = {**KITE, "id": "f1", "platform": "Offline", "pnl": 2000, "exitPrice": "72200"}
LIVE = {"syncedAt": NOW_MS, "positions": [{"sym": "CRUDEOIL", "product": "NRML", "qty": 1, "overnight": 1, "pnl": 9000, "m2m": 6000}]}
SETTINGS = {"totalCapital": 1200000, "dailyDDLimit": 3, "weeklyCeilingPct": 2, "reviewSince": "2099-01-01",
            "accounts": {"Kite": {"startCapital": 1000000}, "Offline": {"startCapital": 200000, "lotFee": "", "share": 100}}}
# A FundingPips $100K funded account: one trade with no stop (+$300), one with a stop 1.08 → 1.079 on 2 lots ($200 planned)
PROP = [{"id": "p1", "source": "manual", "platform": "fp1", "cur": "$", "status": "Closed", "direction": "Long", "market": "EURUSD", "stockName": "EURUSD",
         "entry": "1.08", "exitPrice": "1.0815", "qty": "2", "multiplier": 100000, "pnl": 300, "date": d(), "exitDate": d(), "entryTime": "10:00", "exitTime": "11:00"},
        {"id": "p2", "source": "manual", "platform": "fp1", "cur": "$", "status": "Closed", "direction": "Long", "market": "GBPUSD", "stockName": "GBPUSD",
         "entry": "1.08", "stopLoss": "1.079", "exitPrice": "1.0815", "qty": "2", "multiplier": 100000, "pnl": 300, "date": d(), "exitDate": d(), "entryTime": "12:00", "exitTime": "13:00"}]
PROP_SETTINGS = {"accounts": {"fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000,
                                      "status": "active", "start": "2026-01-01", "order": 20}}, "reviewSince": "2099-01-01"}

with sync_playwright() as p:
    b = launch(p)
    errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, k, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_hide', JSON.stringify('numbers'));
      localStorage.setItem('nsf_settings', JSON.stringify(s)); localStorage.setItem('nsf_kite_live', JSON.stringify(k)); eval(n); }""", [[KITE, OFF], SETTINGS, LIVE, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
    go(pg, "Trades")  # the strip: the journal's header (Today has its own tiles, #84 4d)

    # ── Room: an open gain never adds room ──
    # Today: 3% of ₹12L = ₹36K, the books' closed −₹4K + ₹2K = −₹2K; the open +₹6K adds nothing → ₹34K.
    # Week: 2% of ₹12L = ₹24K − ₹2K closed = ₹22K, the open +₹9K adds nothing: the week binds at ₹22K
    room = pg.locator("[data-risk=strip] [data-strip-room]")
    rt = room.text_content() or ""
    check(room.get_attribute("data-binds") == "week" and re.search(r"₹22(\.0)?K", rt), f"Room: the week's ₹22K, the open +₹9K not added ({rt!r})")

    # ── Settings: daily and monthly limits, and the warning when the day's is bigger than the week's ──
    go(pg, "Settings"); pg.wait_for_timeout(250)
    dlg = pg.get_by_role("dialog", name="Settings")
    daily, monthly = dlg.get_by_label("Daily loss limit (%)"), dlg.get_by_label("Monthly loss limit (%)")
    check(daily.input_value() == "3" and monthly.input_value() == "10", "the daily and monthly limits show, with their values")
    check("bigger than your weekly ceiling" in dlg.inner_text(), "3% a day (₹36K) is more than 2% a week (₹24K): it warns")
    daily.fill("1.5"); monthly.fill("8"); pg.wait_for_timeout(150)
    check("bigger than your weekly ceiling" not in dlg.inner_text(), "1.5% a day is within the week: no warning")
    dlg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(300)
    s = nsf(pg, "settings")
    check(s.get("dailyDDLimit") == 1.5 and s.get("monthlyDDLimit") == 8, f"saved: daily 1.5%, monthly 8% ({s.get('dailyDDLimit')}, {s.get('monthlyDDLimit')})")
    rt = room.text_content() or ""
    check(room.get_attribute("data-binds") == "day" and re.search(r"₹16(\.0)?K", rt), f"1.5% of ₹12L = ₹18K − ₹2K: today binds at ₹16K ({rt!r})")

    # ── The weekly review: time-weighted, each book on its own capital (shown with your capital, ST4) ──
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    go(pg, "Weekly review"); pg.wait_for_timeout(400)  # Review's Week (#84 4f)
    if pg.locator("[data-review-week]").inner_text().find("this week") < 0: pg.get_by_role("button", name="Next week").click(); pg.wait_for_timeout(300)  # a Monday opens on last week
    row = lambda b_: pg.inner_text(f"[data-review-book='{b_}']") if pg.locator(f"[data-review-book='{b_}']").count() else ""
    tt = f"Kite {row('kite')} | Offline {row('offline')}"
    check("return −0.40%" in row("kite") and "return +1.00%" in row("offline"), f"Kite −₹4K on ₹10L, Offline +₹2K on ₹2L, apart ({tt!r})")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── Prop: a trade's 1R is the risk planned at entry ──
    z = b.new_page(viewport={"width": 1440, "height": 1000}); z.on("pageerror", lambda e: errs.append(str(e)))
    z.goto(BASE); reset(z)
    z.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_world', JSON.stringify('prop'));
      localStorage.setItem('nsf_hide', JSON.stringify('numbers')); localStorage.setItem('nsf_settings', JSON.stringify(s)); eval(n); }""", [PROP, PROP_SETTINGS, NO_NUDGES])
    z.reload(); ready(z); z.wait_for_timeout(700)
    go(z, "Trades"); z.wait_for_timeout(400)
    row = z.locator("[data-trade-row]").filter(has_text="EURUSD").first
    open_trade(row, wait=300)
    body = z.locator(".trade.open")
    field = body.get_by_label(re.compile("^Planned risk"))
    check(field.count() == 1 and field.input_value() == "" and "1% of the account" in body.inner_text(), "no stop: the planned risk is 1% of the account until you set it")
    check("Made +0.3R" in body.inner_text(), f"+$300 on $1,000 (1% of $100K): +0.3R ({body.inner_text()[:400]!r})")
    field.fill("500"); field.press("Tab"); z.wait_for_timeout(400)
    t = next(x for x in nsf(z, "trades") if x["id"] == "p1")
    check(t.get("plannedRisk") == 500, f"the planned risk is saved on the trade ({t.get('plannedRisk')})")
    check("Made +0.6R" in body.inner_text(), "+$300 on your $500: +0.6R")
    row2 = z.locator("[data-trade-row]").filter(has_text="GBPUSD").first
    open_trade(row2, wait=300)
    b2 = z.locator(".trade.open").filter(has_text="GBPUSD")
    check(b2.locator("[data-planned-risk-stop]").count() == 1 and "first stop" in b2.inner_text() and "Made +1.5R" in b2.inner_text(),
          "with a stop: 1R from the entry to the first stop ($200), +$300 is +1.5R")
    check(z.get_by_text("Something broke on this screen").count() == 0 and pg.get_by_text("Something broke on this screen").count() == 0, "every screen opens fine")
    finish(errs)
