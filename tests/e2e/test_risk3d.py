"""#84 phase 3d, the money-maths fixes, on screen: starting capital locks once an account has trades; the strip's Room
is the smaller of today's room and the week's and says when the week binds; a prop account held over the firm's reset
asks for the day's loss level from the firm's dashboard (#84 3e), shows — until then, and the day's line moves to it.
Made-up figures only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, ready, reset

D = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()
d = lambda days=0: (D + dt.timedelta(days=days)).isoformat()
# One Kite loss today of ₹15K on ₹10L: today's room 3% = ₹30K − 15K = ₹15K; the week's 2% = ₹20K − 15K = ₹5K, which binds
KITE = [{"id": "k1", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX Gold Mini", "stockName": "GOLDM",
         "segment": "COM", "entry": "72000", "stopLoss": "71000", "exitPrice": "70500", "qty": "1", "multiplier": 10, "pnl": -15000,
         "combinedCharges": {"totalInr": 0}, "date": d(), "exitDate": d(), "entryTime": "10:00", "exitTime": "11:00"}]
# A FundingPips 2-Step funded $100K with gold bought two days ago, still open: held over the reset
PROP = [{"id": "o1", "source": "manual", "platform": "fp1", "status": "Open", "cur": "$", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD",
         "entry": "2000", "stopLoss": "1990", "qty": "1", "date": d(-2), "entryTime": "10:00", "srvOpen": f"{d(-2)} 10:00:00"}]
PROP_SETTINGS = {"accounts": {"fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000,
                                      "status": "active", "start": "2026-01-01", "order": 20}}, "reviewSince": "2099-01-01"}

with sync_playwright() as p:
    b = launch(p)
    errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_hide', JSON.stringify('numbers'));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, dailyDDLimit: 3, weeklyCeilingPct: 2, reviewSince: '2099-01-01' })); }""", [KITE])
    pg.reload(); ready(pg); pg.wait_for_timeout(600)

    # ── Room: the week's ceiling binds ──
    room = pg.locator("[data-risk=strip] [data-strip-room]")
    rt = room.text_content() or ""
    check(room.get_attribute("data-binds") == "week" and "Room · week" in rt, f"Room says the week's ceiling binds ({rt!r})")
    check(re.search(r"₹5(\.0)?K", rt), f"…and shows the week's ₹5K, not today's ₹15K ({rt!r})")
    check("full-size losses" in (room.get_attribute("title") or ""), "its note says how many full-size losses it covers")

    # ── Starting capital: locked once Kite has trades, with a way to correct a mistake ──
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    field = dlg.get_by_label("Kite starting capital (₹)")
    check(field.is_disabled() and "Locked" in dlg.inner_text(), "Kite's starting capital is locked: it has trades")
    dlg.locator("[data-start-unlock]").click(); pg.wait_for_timeout(150)
    check(field.is_enabled() and "changes every past trade's R" in dlg.inner_text(), "Correct a mistake unlocks it and says what it changes")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    check(nsf(pg, "settings").get("totalCapital") == 1000000, "nothing changed by just unlocking")

    # ── Prop: the day's loss level from the firm's dashboard (#84 3e; was the equity at the reset in 3d) ──
    z = b.new_page(viewport={"width": 1440, "height": 1000}); z.on("pageerror", lambda e: errs.append(str(e)))
    z.goto(BASE); reset(z)
    z.evaluate("""([t, s]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_world', JSON.stringify('prop'));
      localStorage.setItem('nsf_settings', JSON.stringify(s)); }""", [PROP, PROP_SETTINGS])
    z.reload(); ready(z); z.wait_for_timeout(700)
    z.locator('[aria-label="Account filter"]').get_by_role("button", name="FP 100K", exact=True).click(); z.wait_for_timeout(500)
    today = z.locator('#cockpit-fp1 [data-row="today"]')
    before = today.locator("[data-room]").inner_text()
    ask = today.locator("[data-day-level]")
    check(ask.count() == 1 and "open over the reset" in ask.inner_text(), f"held over the reset: it asks for the day's loss level ({ask.inner_text() if ask.count() else ''!r})")
    check(before.strip().startswith("—"), f"…and the day's room is — until then, not worked out from the balance ({before!r})")
    ask.get_by_role("button", name="Add the level").click(); z.wait_for_timeout(150)
    today.get_by_label(re.compile("daily loss level")).fill("97850")
    today.locator("[data-day-level-edit]").get_by_role("button", name="Save").click(); z.wait_for_timeout(400)
    s = nsf(z, "settings")
    check((s.get("dayLevel") or {}).get("fp1", {}).get("v") == 97850, "the level is saved for the account, on its firm day")
    after = today.locator("[data-room]").inner_text()
    # the firm's level $97,850 is $2,150 under the $100K balance
    check(re.search(r"\$2\.1K|2,150", after), f"the day's room is $2,150 ({after!r})")
    check("Today's line" in today.inner_text(), "the card says the line is the firm's")
    check(z.get_by_text("Something broke on this screen").count() == 0, "the cockpit opens fine")
    finish(errs)
