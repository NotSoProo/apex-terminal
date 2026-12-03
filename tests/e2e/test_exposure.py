"""Thesis exposure (#54): Exposure by idea on the Dashboard.

Prop: two funded 100K accounts (FundedNext, FundingPips) with dollar-down trades (EURUSD and GBPUSD bought, USDJPY sold
without a stop, AUDUSD bought with its stop at breakeven) and a gold long, a loss already booked today on FundedNext,
and a 50K challenge with an oil long. Together, the funded accounts are one pool of $200K: the risk if every stop hits
and the leverage per idea, the room left under your limit (any number of trades), the challenge left out, a breakeven trade left
out, a missing stop set in one tap, each funded account's daily loss limit if every stop hits. One account on its own
(the challenge, FundingPips). Your limits in Settings, no flag for a 3rd trade on one idea (risk only), the bell (ideas
from the funded accounts, the daily limit on every account) and its taps. Personal: a Nifty put on Kite with no
delta, read in R while your capital is hidden; its delta in one tap. A phone."""
import datetime as dt, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, at_ist_noon, axe, check, finish, launch, ist_today, nsf, ready, reset
from _seed import future_contract

T = ist_today()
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
    # AUDUSD bought, its stop moved to the entry: nothing left to lose at the stop
    fx("be", "FundedNext", "AUDUSD", "Long", "0.6500", "0.6500", 100000, entryTime="09:30"),
    fx("x", "FundedNext", "XAUUSD", "Long", "4000", "3990", 100, entryTime="09:00"),
    # the challenge: 3 lots of oil, $3,000 at the stop on a 50K account
    fx("c", "FN2", "USOIL", "Long", "60", "59", 1000, qty="3", entryTime="09:15"),
    # booked today on FundedNext: a $1,000 loss
    fx("l", "FundedNext", "XAUUSD", "Long", "4000", "3990", 100, entryTime="08:00", status="Closed", exitDate=TODAY, exitTime="08:30", exitPrice="3990", pnl=-1000),
    # booked today on FundingPips: a $400 profit (it gives the day room)
    fx("w", "FundingPips", "AUDJPY", "Long", "100", "99", 1000, entryTime="08:00", status="Closed", exitDate=TODAY, exitTime="08:30", exitPrice="100.4", pnl=400),
    # yesterday: three closed dollar-down trades (risk only: no flag for the number of trades on an idea)
    fx("y1", "FundingPips", "EURUSD", "Long", "1.16", "1.15", 100000, status="Closed", date=ago(1), exitDate=ago(1), entryTime="10:00", exitTime="10:30", exitPrice="1.161", pnl=100),
    fx("y2", "FundingPips", "NZDUSD", "Long", "0.60", "0.59", 100000, status="Closed", date=ago(1), exitDate=ago(1), entryTime="11:00", exitTime="11:30", exitPrice="0.601", pnl=100),
    fx("y3", "FundingPips", "USDCHF", "Short", "0.80", "0.81", 100000 / 0.8, status="Closed", date=ago(1), exitDate=ago(1), entryTime="12:00", exitTime="12:30", exitPrice="0.799", pnl=100),
    # Kite: a Nifty put bought, stop on the premium, no delta yet
    tr("o", platform="Kite", market="NFO", stockName=PUT, entry="120", stopLoss="60", qty="75", multiplier=1, segment="FO"),
]
SETTINGS = {"totalCapital": 2000000, "inrCapital": 2000000, "propMaxTradesDay": 9,
            "accounts": {"FundedNext": {"name": "FN 100K", "size": 100000, "program": "fn-2step", "phase": "funded", "start": ago(30)},
                         "FundingPips": {"name": "FP 100K", "size": 100000, "program": "fp-2step", "phase": "funded", "start": ago(30)},
                         "FN2": {"name": "FN 50K", "kind": "prop", "firm": "FundedNext", "size": 50000, "program": "fn-2step", "phase": "p1", "start": ago(5)}}}

def seed(pg, world, settings=SETTINGS, trades=SEED):
    pg.goto(BASE); reset(pg)
    pg.evaluate("v => { for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x)); }",
                {"nsf_trades": trades, "nsf_settings": settings, "nsf_world": world})
    pg.reload(); ready(pg); pg.wait_for_timeout(500)
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""
def row(pg, key): return pg.locator(f"[data-exposure-row='{key}']")
def daily(pg, acct): return txt(pg.locator(f"[data-exposure-daily='{acct}']"))
def T_(pg, i): return next(t for t in nsf(pg, "trades") if t["id"] == i)
def chip(pg, name): pg.locator('[aria-label="Account filter"]').get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 900}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    at_ist_noon(pg)  # today's trades are booked at set IST times, and each firm's day turns at its own hour
    seed(pg, "prop")

    # ── all prop: the funded accounts together, $200K ──
    card = pg.locator("section[aria-labelledby='exposure']")
    check(pg.locator("[data-exposure]").count() == 1, "the Dashboard shows Exposure by idea with positions open")
    check("Funded accounts together, as a % of their combined" in txt(card), f"it says what it's measured against ({txt(card)[:160]!r})")
    d = txt(row(pg, "prop|DXY"))
    check("DXY ↓" in d and "dollar down" in d and "3 open" in d, f"EURUSD + GBPUSD bought and USDJPY sold: DXY ↓, 3 open; AUDUSD at breakeven isn't one of them ({d!r})")
    check("$1.5K · 0.8% + 1 unknown" in d, "risk if every stop hits: $1.5K, 0.75% of the funded $200K; USDJPY without a stop counted apart, not as 0")
    check("2.3× leverage" in d, f"leverage: ($232K + $134K + $100K) / $200K = 2.3× ({d!r})")
    check("today" not in d and "a day" not in d, "no count of trades on the idea: risk only")
    check("if every stop hits · room unknown: 1 without a stop" in d, f"USDJPY has no stop: the room left isn't known, not counted as if it risked 0 ({d!r})")
    check(pg.locator("[data-exposure-missing='be']").count() == 0, "breakeven: no 'no stop' row, no stop buttons")
    g = txt(row(pg, "prop|GOLD"))
    check("Gold ↑" in g and "$1.0K · 0.5%" in g and "2.0× leverage" in g, f"gold: $1,000 of $200K, $400K = 2× ({g!r})")
    check(row(pg, "prop|OIL").count() == 0, "the challenge's oil isn't in the funded accounts together")
    check("$3.0K of $5.0K · 60% of your 5% + 1 without a stop" in daily(pg, "FundedNext"), f"FN's daily limit if every stop hits: $1K lost + $2K at the stops = 60%; breakeven adds nothing ({daily(pg, 'FundedNext')!r})")
    check("$100 of $5.0K · 2% of your 5%" in daily(pg, "FundingPips"), f"FP: $500 at the stop less $400 made today ({daily(pg, 'FundingPips')!r})")
    check(pg.locator("[data-exposure-daily='FN2']").count() == 0, "the challenge's daily line shows on its own view")
    axe(pg, "exposure card")

    # the missing stop in one tap: 1% of FN 100K on 1 lot of USDJPY
    m = pg.locator("[data-exposure-missing='j']")
    check(m.count() == 1 and "no stop" in m.inner_text(), "USDJPY: no stop, risk unknown, asked for one")
    m.get_by_role("button", name="Stop that risked 1% of capital").click(); pg.wait_for_timeout(400)
    check(T_(pg, "j")["stopLoss"] == "151.5", f"the 1% stop: 151.5 on a short at 150 ({T_(pg, 'j')['stopLoss']})")
    d = txt(row(pg, "prop|DXY"))
    check("$2.5K · 1.3%" in d and "unknown" not in d and pg.locator("[data-exposure-missing='j']").count() == 0, f"now known: $2.5K, 1.25% of $200K ({d!r})")
    check("if every stop hits · 0.75% left of your 2%" in d, f"and the room left under your 2%: 0.75%, rounded down ({d!r})")
    check("$4.0K of $5.0K · 80%" in daily(pg, "FundedNext"), f"and FN's daily line: 80% of the 5% ({daily(pg, 'FundedNext')!r})")

    # the trade runs, its stop goes to breakeven: it leaves the card
    pg.evaluate("""() => { const t = JSON.parse(localStorage.getItem('nsf_trades')); t.find(x => x.id === 'j').stopLoss = '150';
      localStorage.setItem('nsf_trades', JSON.stringify(t)); }""")
    pg.reload(); ready(pg); pg.wait_for_timeout(500)
    d = txt(row(pg, "prop|DXY"))
    check("2 open" in d and "$1.5K · 0.8%" in d and "1.8× leverage" in d, f"USDJPY at breakeven: gone from the risk and the leverage, ($232K + $134K) / $200K ({d!r})")
    check(daily(pg, "FundedNext").startswith("FN 100K $3.0K of $5.0K · 60% of your 5%") and "without a stop" not in daily(pg, "FundedNext"), f"and from FN's daily line ({daily(pg, 'FundedNext')!r})")

    # your limits in Settings
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Settings")).first.click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Risk on one idea (%)").fill("0.5"); dlg.get_by_label("DXY leverage (×) · optional").fill("1.5")
    dlg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(400)
    d = txt(row(pg, "prop|DXY"))
    check("over your 0.5%" in d and "over your 1.5×" in d, f"past your limits: risk over 0.5%, leverage over 1.5× ({d!r})")
    st = pg.evaluate("JSON.parse(localStorage.getItem('nsf_settings'))")
    check(st.get("thesisMaxRiskPct") == 0.5 and st.get("thesisMaxLev", {}).get("DXY") == 1.5 and st.get("thesisMaxLev", {}).get("GOLD") is None, "saved: 0.5%, DXY 1.5×, gold no limit")

    # risk only: three closed dollar-down trades in a day aren't flagged for it
    fl = [f for i in ("y1", "y2", "y3") for f in T_(pg, i).get("behaviourFlags") or [] if f.startswith("Same thesis")]
    check(fl == [], f"no flag for the number of trades on one idea ({fl})")

    # ── one account on its own ──
    seed(pg, "prop")
    chip(pg, "FN 50K")
    check("FN 50K on its own, as a % of its size" in txt(card), f"the challenge on its own ({txt(card)[:120]!r})")
    o = txt(row(pg, "prop|OIL"))
    check("Oil ↑" in o and "$3.0K · 6.0%" in o and "3.6× leverage" in o, f"its oil: $3,000 of 50K, $180K = 3.6× ({o!r})")
    check("$3.0K of $2.5K · 120% of your 5%" in daily(pg, "FN2"), f"its daily limit: every stop would break it ({daily(pg, 'FN2')!r})")
    chip(pg, "FP 100K")
    d = txt(row(pg, "prop|DXY"))
    check("1 open" in d and "$500 · 0.5%" in d and "1.3× leverage" in d, f"FundingPips alone: GBPUSD, $500 of 100K, $134K ({d!r})")

    # ── the bell: ideas from the funded accounts together, the daily limit on every account ──
    seed(pg, "prop", {**SETTINGS, "thesisMaxRiskPct": 0.5})
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Trades")).first.click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name=re.compile("^Notifications")).first.click(); pg.wait_for_timeout(250)
    nt = txt(pg.get_by_role("dialog", name="Notifications"))
    check("DXY ↓: 0.8% at risk, over your 0.5%" in nt and "trade today" not in nt, f"the dollar, past your 0.5%; no count of trades ({nt!r})")
    check("Gold" not in nt and "Oil" not in nt, "gold at exactly 0.5% isn't past it; the challenge's oil isn't in the funded ideas")
    check("FN 50K: every open stop would break the daily limit (120% of your 5%)" in nt, "the challenge's daily limit does warn: breaking it fails the challenge")
    check(not re.search(r"[$₹]", nt), "percentages only: the bell shows no money")
    pg.get_by_role("dialog", name="Notifications").get_by_role("button", name=re.compile("^DXY ↓")).click(); pg.wait_for_timeout(900)
    top = pg.evaluate("document.getElementById('exposure')?.getBoundingClientRect().top ?? null")
    check(top is not None and -5 <= top < 250 and "Funded accounts together" in txt(card), f"it opens the Dashboard at the card, the funded accounts together (top {top})")
    pg.get_by_role("button", name=re.compile("^Notifications")).first.click(); pg.wait_for_timeout(250)
    pg.get_by_role("dialog", name="Notifications").get_by_role("button", name=re.compile("^FN 50K")).click(); pg.wait_for_timeout(900)
    check("FN 50K on its own" in txt(card) and pg.locator("[data-exposure-daily='FN2']").count() == 1, "the challenge's alert opens that account's card")

    # ── Personal: the Nifty put; your capital hidden → R; its delta in one tap ──
    seed(pg, "personal")
    nf = row(pg, "₹|NIFTY")
    n = txt(nf)
    check("Nifty 50 ↓" in n and "— leverage + 1 option without a delta" in n, f"a put bought leans Nifty down; its delta asked ({n!r})")
    check("−0.22R" in n and "₹" not in n.split("if every stop")[0], "your capital hidden: the risk reads in R (75 × ₹60 of ₹20L), no ₹ beside a % (ST4)")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(200)
    check("−₹4.5K · 0.2%" in txt(nf), f"capital shown: rupees and the % of all your ₹ capital ({txt(nf)!r})")
    pg.locator("[data-exposure-missing='o']").get_by_role("button", name="0.5").click(); pg.wait_for_timeout(300)
    n = txt(nf)
    check(T_(pg, "o").get("delta") == 0.5 and "0.5× leverage" in n and "without a delta" not in n, f"delta 0.5: 75 × 25,000 × 0.5 / ₹20L = 0.5× ({n!r})")
    chip(pg, "Kite")
    check("Kite and Offline together" in txt(card) and row(pg, "₹|NIFTY").count() == 1, f"Kite's own view: still your one ₹ pot, as the bell sees it ({txt(card)[:100]!r})")

    # ── the calculators are as they were ──
    pg.locator("nav.sidebar").get_by_role("button", name="Calculator").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-thesis-after]").count() == 0, "no exposure line in the calculator")

    # a phone
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    at_ist_noon(ph)
    seed(ph, "prop")
    check(ph.locator("[data-exposure]").count() == 1 and ph.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: the card fits, no sideways scroll")

    check(not errs, f"no page errors {errs[:2]}")
    b.close()
finish()
