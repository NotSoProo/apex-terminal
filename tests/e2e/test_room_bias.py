"""The prop room with what's open (one number, one bar), and the Bias edge card. Made-up trades only.

Room: today's room takes off the open loss you type (MT5's Profit) and says so; an open profit adds nothing; the bar shows
closed, open and every-stop-hit; red with a one-line reason when one more loss or every stop would break the limit.
Bias edge: one sentence, three bars of average R, the market and LTF split a tap away."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset

UTC = dt.timezone.utc
def srv_now():  # FundingPips' server clock (New York close: UTC+2, +3 in US summer time); approximate DST by month
    n = dt.datetime.now(UTC)
    return n + dt.timedelta(hours=3 if 3 < n.month < 11 or (n.month == 3 and n.day > 14) or (n.month == 11 and n.day < 3) else 2)
S = srv_now() - dt.timedelta(minutes=2)
SD, ST = S.strftime("%Y-%m-%d"), S.strftime("%H:%M:%S")
IST = dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30))).date()
ACCT = {"FP": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "p1", "size": 100000, "tz": "ny", "risk": 1, "start": "2026-01-01"}}
CLOSED = {"id": "c1", "source": "manual", "platform": "FP", "cur": "$", "market": "XAUUSD", "stockName": "XAUUSD", "direction": "Long", "status": "Closed",
          "entry": "2600", "stopLoss": "2590", "exitPrice": "2590", "qty": "1", "multiplier": 100, "pnl": -1000, "commission": 0, "swap": 0,
          "date": IST.isoformat(), "exitDate": IST.isoformat(), "srvOpen": f"{SD} {ST}", "srvClose": f"{SD} {ST}"}
OPEN = {"id": "o1", "source": "manual", "platform": "FP", "cur": "$", "market": "EURUSD", "stockName": "EURUSD", "direction": "Long", "status": "Open",
        "entry": "1.10000", "stopLoss": "1.09800", "qty": "1", "multiplier": 100000, "pnl": 0, "date": IST.isoformat(), "entryTime": "10:00", "exitPrice": "", "exitDate": ""}

def seed(pg, trades, settings, world="prop", views=None):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, w, v]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify(w)); if (v) localStorage.setItem('nsf_views', JSON.stringify(v)); }""", [trades, settings, world, views])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1100}); pg.on("pageerror", lambda e: errs.append(str(e)))

    # ── The room: closed −$1,000 of a $5,000 limit; EURUSD open with a $200 stop ──
    seed(pg, [CLOSED, OPEN], {"totalCapital": 1000000, "reviewSince": "2000-01-01", "accounts": ACCT})
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="FP 100K", exact=True).click(); pg.wait_for_timeout(500)
    row = pg.locator('[data-row="today"]')
    room = row.locator("[data-room]")
    check(room.count() == 1 and "$4.0K" in txt(room), f"one number: $5,000 less the $1,000 closed ({txt(room)!r})")
    check(row.locator("[data-floating]").count() == 0 and "tap the room" in txt(pg.locator(".cockpit")).lower(), "nothing open given: it says how")
    check(row.locator("[data-stops]").count() == 1, "the outline: where every open stop would take today")
    check(row.locator("[data-open]").count() == 0 and row.locator("[data-today-why]").count() == 0, "no open segment, nothing red")
    # type what's open: −$1,500
    room.click(); pg.wait_for_timeout(150)
    box = row.get_by_label("Open P&L now ($)")
    check(box.count() == 1 and box.get_attribute("inputmode") == "decimal", "a number box opens on the room")
    box.fill("-1500"); box.press("Enter"); pg.wait_for_timeout(300)
    f = (nsf(pg, "settings").get("floating") or {}).get("FP") or {}
    check(f.get("v") == -1500 and f.get("src") == "typed" and f.get("at"), f"saved with its time ({f})")
    check("$2.5K" in txt(row.locator("[data-room]")), f"room now $2,500 ({txt(row.locator('[data-room]'))!r})")
    note = txt(row.locator("[data-floating]"))
    check(re.search(r"incl\. −\$1\.5K open · \d\d:\d\d", note) is not None, f"says what it includes, and when ({note!r})")
    check(row.locator("[data-open]").count() == 1, "the shaded part: what's open now")
    # an open loss big enough that one more $1,000 loss breaks the limit: red, one line why, and the bell says it
    row.locator("[data-room]").click(); row.get_by_label("Open P&L now ($)").fill("-3200"); row.get_by_label("Open P&L now ($)").press("Enter"); pg.wait_for_timeout(300)
    why = txt(row.locator("[data-today-why]"))
    check(row.locator(".today-bar[data-red]").count() == 1 and "One more loss" in why, f"red, with the reason ({why!r})")
    pg.locator("[data-bell]").first.click() if pg.locator("[data-bell]").count() else pg.get_by_role("button", name=re.compile("^Notifications|needs you", re.I)).first.click()
    pg.wait_for_timeout(300)
    check(pg.get_by_text(re.compile("FP 100K: one more loss breaks the daily limit, with what's open")).count() >= 1, "the bell says it")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    # an open profit adds no room
    row.locator("[data-room]").click(); row.get_by_label("Open P&L now ($)").fill("800"); row.get_by_label("Open P&L now ($)").press("Enter"); pg.wait_for_timeout(300)
    check("$4.0K" in txt(row.locator("[data-room]")) and "counts once closed" in txt(row.locator("[data-floating]")), "an open profit: noted, not counted")
    # clear
    row.locator("[data-room]").click(); row.get_by_role("button", name="Clear").click(); pg.wait_for_timeout(300)
    check(row.locator("[data-floating]").count() == 0 and (nsf(pg, "settings").get("floating") or {}).get("FP") is None, "cleared")
    axe(pg, "cockpit with the room")
    # yesterday's (server day) is gone
    old = int((dt.datetime.now(UTC) - dt.timedelta(days=1, hours=2)).timestamp() * 1000)
    seed(pg, [CLOSED, OPEN], {"totalCapital": 1000000, "reviewSince": "2000-01-01", "accounts": ACCT, "floating": {"FP": {"v": -1500, "at": old, "src": "typed"}}})
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="FP 100K", exact=True).click(); pg.wait_for_timeout(500)
    check("$4.0K" in txt(pg.locator('[data-row="today"] [data-room]')), "yesterday's open figure doesn't count today")

    # phone: the room and the box fit
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph, [CLOSED, OPEN], {"totalCapital": 1000000, "reviewSince": "2000-01-01", "accounts": ACCT})
    ph.locator('[aria-label="Account filter"]').get_by_role("button", name="FP 100K", exact=True).click(); ph.wait_for_timeout(500)
    ph.locator('[data-row="today"] [data-room]').click(); ph.wait_for_timeout(200)
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    bx = ph.get_by_label("Open P&L now ($)").bounding_box()
    check(ow <= 0 and bx and bx["x"] >= 0 and bx["x"] + bx["width"] <= 390, f"[phone] the box fits, no sideways scroll ({ow}px)")
    ph.close()

    # ── Bias edge ──
    D = IST
    day = lambda n: (D - dt.timedelta(days=n)).isoformat()
    mon = (D - dt.timedelta(days=D.weekday() + 7)).isoformat()  # last week's Monday: the bias for the trades below
    T = lambda i, sym, side, n, pnl, **k: {"id": i, "source": "manual", "platform": "FP", "cur": "$", "market": sym, "stockName": sym, "direction": side, "status": "Closed",
                                           "entry": "1", "exitPrice": "1", "qty": "1", "pnl": pnl, "commission": 0, "swap": 0, "date": day(n), "exitDate": day(n), **k}
    d1, d2 = (D - dt.timedelta(days=D.weekday() + 7 - 1)).isoformat(), (D - dt.timedelta(days=D.weekday() + 7 - 2)).isoformat()  # last Tue, Wed
    n1, n2 = (D - dt.date.fromisoformat(d1)).days, (D - dt.date.fromisoformat(d2)).days
    bias = {mon: {"DXY": {"macro": "Bullish", "weekly": "Bullish"}}, d1: {"DXY": {"daily": "Bullish"}}, d2: {"DXY": {"daily": "Bearish"}}}
    trades = [T("a1", "USDJPY", "Long", n1, 2000), T("a2", "EURUSD", "Short", n1, -500), T("x1", "USDJPY", "Long", n2, -1000, ltfBias="Bullish")]
    seed(pg, trades, {"totalCapital": 1000000, "reviewSince": "2000-01-01", "accounts": ACCT, "bias": bias})
    pg.get_by_role("group", name="Period").first.get_by_role("button", name="All", exact=True).click()
    pg.wait_for_timeout(300)
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Breakdown").click(); pg.wait_for_timeout(400)
    card = pg.locator("[data-bias-edge]")
    lead = txt(card.locator("[data-bias-lead]"))
    check(card.count() == 1 and "Against your daily: −1R a trade (1 trade)" in lead and "With all three: +0.75R" in lead, f"one sentence ({lead!r})")
    vals = {card.locator("[data-bias-group]").nth(i).get_attribute("data-bias-group"): txt(card.locator("[data-bias-group]").nth(i).locator(".be-val")) for i in range(3)}
    check(vals == {"All three": "+0.75R", "Daily only": "—", "Against daily": "−1R"}, f"three bars of average R ({vals})")
    check(card.locator("[data-bias-group][data-few]").count() == 3 and "needs about 20" in txt(card.locator("[data-bias-thin]")), "too few to tell yet: greyed and said")
    check(card.locator("[data-bias-detail]").count() == 0, "the detail waits for a tap")
    card.locator("[data-bias-more]").click(); pg.wait_for_timeout(200)
    det = txt(card.locator("[data-bias-detail]"))
    sp = lambda k: txt(card.locator(f'[data-bias-split="{k}"]'))
    check(sp("DXY") == "DXY +0.75R 2 −1R 1" and sp("LTF") == "LTF −1R 1 — 0", f"by market and LTF ({sp('DXY')!r}, {sp('LTF')!r})")
    axe(pg, "bias edge card")
    b.close()
finish(errs)
