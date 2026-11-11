"""Thesis exposure (#54): Exposure by idea on the Dashboard.

Two prop accounts with dollar-down trades (EURUSD and GBPUSD bought, USDJPY sold without a stop) and a gold long, a loss
already booked today on FundedNext, and a Nifty put on Kite with no delta: the risk if every stop hits and the leverage
per idea, today's trades on an idea against your limit, missing stops and deltas set in one tap, each prop account's
daily loss limit if every stop hits, your limits in Settings, the same-thesis flag on the 3rd closed trade, a phone."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset
from _seed import future_contract

T = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()
TODAY = T.isoformat()
def ago(n): return (T - dt.timedelta(days=n)).isoformat()
PUT = future_contract("NIFTY").replace("FUT", "25000PE")

def tr(i, **k):
    base = dict(id=i, date=TODAY, exitDate="", status="Open", direction="Long", qty="1", source="manual", setupTag="", grade="", entryTime="10:00", behaviourFlags=[])
    base.update(k); return base
def fx(i, acct, sym, d, entry, stop, mult, qty="1", **k):
    return tr(i, platform=acct, cur="$", market=sym, stockName=sym, direction=d, entry=entry, stopLoss=stop, multiplier=mult, qty=qty, **k)

SEED = [
    fx("e", "FundedNext", "EURUSD", "Long", "1.1600", "1.1550", 100000, qty="2", entryTime="10:00"),
    fx("g", "FundingPips", "GBPUSD", "Long", "1.3400", "1.3350", 100000, entryTime="11:00"),
    fx("j", "FundedNext", "USDJPY", "Short", "150", "", 100000 / 150, entryTime="12:00"),
    fx("x", "FundedNext", "XAUUSD", "Long", "4000", "3990", 100, entryTime="09:00"),
    # booked today on FundedNext: a $1,000 loss
    fx("l", "FundedNext", "XAUUSD", "Long", "4000", "3990", 100, entryTime="08:00", status="Closed", exitDate=TODAY, exitTime="08:30", exitPrice="3990", pnl=-1000),
    # booked today on FundingPips: a $400 profit (it gives the day room)
    fx("w", "FundingPips", "AUDJPY", "Long", "100", "99", 1000, entryTime="08:00", status="Closed", exitDate=TODAY, exitTime="08:30", exitPrice="100.4", pnl=400),
    # yesterday: three closed dollar-down trades, the 3rd past your 2 on one idea
    fx("y1", "FundingPips", "EURUSD", "Long", "1.16", "1.15", 100000, status="Closed", date=ago(1), exitDate=ago(1), entryTime="10:00", exitTime="10:30", exitPrice="1.161", pnl=100),
    fx("y2", "FundingPips", "NZDUSD", "Long", "0.60", "0.59", 100000, status="Closed", date=ago(1), exitDate=ago(1), entryTime="11:00", exitTime="11:30", exitPrice="0.601", pnl=100),
    fx("y3", "FundingPips", "USDCHF", "Short", "0.80", "0.81", 100000 / 0.8, status="Closed", date=ago(1), exitDate=ago(1), entryTime="12:00", exitTime="12:30", exitPrice="0.799", pnl=100),
    # Kite: a Nifty put bought, stop on the premium, no delta yet
    tr("o", platform="Kite", market="NFO", stockName=PUT, entry="120", stopLoss="60", qty="75", multiplier=1, segment="FO"),
]
SETTINGS = {"totalCapital": 2000000, "inrCapital": 2000000, "propMaxTradesDay": 9,
            "accounts": {"FundedNext": {"name": "FN 100K", "size": 100000, "program": "fn-2step", "phase": "funded", "start": ago(30)},
                         "FundingPips": {"name": "FP 100K", "size": 100000, "program": "fp-2step", "phase": "p1", "start": ago(30)}}}

def seed(pg, world):
    pg.goto(BASE); reset(pg)
    pg.evaluate("v => { for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x)); }",
                {"nsf_trades": SEED, "nsf_settings": SETTINGS, "nsf_world": world})
    pg.reload(); ready(pg); pg.wait_for_timeout(500)
def row(pg, key): return pg.locator(f"[data-exposure-row='{key}']")
def T_(pg, i): return next(t for t in nsf(pg, "trades") if t["id"] == i)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg, "prop")

    card = pg.locator("[data-exposure]")
    check(card.count() == 1, "the Dashboard shows Exposure by idea with positions open")
    dxy, gold = row(pg, "prop|DXY"), row(pg, "prop|GOLD")
    d = dxy.inner_text() if dxy.count() else ""
    check("DXY ↓" in d and "dollar down" in d and "3 open" in d, f"one idea for EURUSD + GBPUSD bought and USDJPY sold: DXY ↓, 3 open ({d!r})")
    check("$1.5K" in d and "0.8%" in d and "+ 1 unknown" in d, "risk if every stop hits: $1.5K, 0.75% of the two accounts it's on; USDJPY without a stop counted apart, not as 0")
    check("2.3× leverage" in d, f"leverage: ($232K + $134K + $100K) / $200K = 2.3× ({d!r})")
    check("3 today" in d and "over your 2 a day" in d, "today's trades on the idea: 3, over your 2")
    g = gold.inner_text() if gold.count() else ""
    check("Gold ↑" in g and "$1.0K" in g and "1.0%" in g and "4.0× leverage" in g, f"gold on its own: $1,000, 1% of FN 100K, $400K = 4× ({g!r})")
    dl = pg.locator("[data-exposure-daily='FundedNext']").inner_text() if pg.locator("[data-exposure-daily='FundedNext']").count() else ""
    check("$3.0K of $5.0K" in dl and "60% of your 5%" in dl and "+ 1 without a stop" in dl, f"FN's daily limit if every stop hits: $1K lost today + $2K at the stops = 60% of the 5% ({dl!r})")
    fp = pg.locator("[data-exposure-daily='FundingPips']").inner_text() if pg.locator("[data-exposure-daily='FundingPips']").count() else ""
    check("$100 of $5.0K" in fp and "2% of your 5%" in fp, f"FP: $400 booked today gives room: $500 at the stop less $400 = $100 of $5,000 ({fp!r})")
    axe(pg, "exposure card")

    # the missing stop in one tap: 1% of FN 100K on 1 lot of USDJPY
    m = pg.locator("[data-exposure-missing='j']")
    check(m.count() == 1 and "no stop" in m.inner_text(), "USDJPY: no stop, risk unknown, asked for one")
    m.get_by_role("button", name="Stop that risked 1% of capital").click(); pg.wait_for_timeout(400)
    check(T_(pg, "j")["stopLoss"] == "151.5", f"the 1% stop: 151.5 on a short at 150 ({T_(pg, 'j')['stopLoss']})")
    d = dxy.inner_text()
    check("$2.5K" in d and "1.3%" in d and "unknown" not in d and pg.locator("[data-exposure-missing='j']").count() == 0, f"now known: $2.5K, 1.25% ({d!r})")
    dl = pg.locator("[data-exposure-daily='FundedNext']").inner_text()
    check("$4.0K of $5.0K" in dl and "80%" in dl, f"and FN's daily line: 80% of the 5% ({dl!r})")

    # your limits in Settings: 1% on one idea → over, in red
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Settings")).first.click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Risk on one idea (%)").fill("1"); dlg.get_by_label("DXY leverage (×) · optional").fill("2")
    dlg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(400)
    d = dxy.inner_text()
    check("over your 1%" in d and "over your 2×" in d, f"past your limits: risk over 1%, leverage over 2× ({d!r})")
    st = pg.evaluate("JSON.parse(localStorage.getItem('nsf_settings'))")
    check(st.get("thesisMaxRiskPct") == 1 and st.get("thesisMaxLev", {}).get("DXY") == 2 and st.get("thesisMaxLev", {}).get("GOLD") is None, "saved: 1%, DXY 2×, gold no limit")

    # the same-thesis flag on yesterday's 3rd dollar-down trade
    fl = {i: [f for f in T_(pg, i).get("behaviourFlags") or [] if f.startswith("Same thesis")] for i in ("y1", "y2", "y3")}
    check(fl == {"y1": [], "y2": [], "y3": ["Same thesis (3rd on DXY ↓ today)"]}, f"the 3rd closed trade on one idea that day is flagged ({fl})")

    # Personal: the Nifty put, its delta in one tap
    seed(pg, "personal")
    nf = row(pg, "₹|NIFTY")
    n = nf.inner_text() if nf.count() else ""
    check("Nifty 50 ↓" in n and "— leverage + 1 option without a delta" in n and "₹4.5K" in n, f"a put bought leans Nifty down; risk 75 × ₹60; its delta asked ({n!r})")
    pg.locator("[data-exposure-missing='o']").get_by_role("button", name="0.5").click(); pg.wait_for_timeout(300)
    n = nf.inner_text()
    check(T_(pg, "o").get("delta") == 0.5 and "0.5× leverage" in n and "without a delta" not in n, f"delta 0.5: 75 × 25,000 × 0.5 / ₹20L = 0.5× ({n!r})")

    # a phone
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph, "prop")
    check(ph.locator("[data-exposure]").count() == 1 and ph.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: the card fits, no sideways scroll")

    check(not errs, f"no page errors {errs[:2]}")
    b.close()
finish()
