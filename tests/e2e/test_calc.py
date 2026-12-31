"""Independent re-calculation of every dashboard number, before and after adding a trade through the UI.
Python computes the expected values from the raw trades (own charges formula + formatting), the browser shows
the app's values, and every period × account combination is compared.

Views: Personal is your own money (every ₹ account); a prop account shows its own P&L in $, never converted.
Capital moves with your P&L: the weekly ceiling and % returns use the capital at the start of the week / period."""
import re, json, sys, datetime as dt
from decimal import Decimal, ROUND_HALF_UP
from playwright.sync_api import sync_playwright
from _nsf import BASE, book_view, launch, open_offline, reset, go, set_world, tab, prop_account, insights
TODAY = dt.date.today()
D = lambda k: (TODAY - dt.timedelta(days=k)).isoformat()
CAP = 1_000_000
fails, checks = [], 0
def check(cond, msg):
    global checks; checks += 1
    if not cond: fails.append(msg); print("FAIL", msg)

def T(id_, platform, market, direction, entry, exit_, qty, mult, pnl, day, seg, stop="", time="10:00"):
    d = D(day)
    return {"id": id_, "source": "manual", "platform": platform, "market": market, "stockName": market, "direction": direction,
            "entry": str(entry), "exitPrice": str(exit_), "qty": str(qty), "multiplier": mult, "pnl": pnl, "status": "Closed",
            "date": d, "exitDate": d, "entryTime": time, "segment": seg, "stopLoss": str(stop), "target": "", "grade": "A"}
SEED = [
    T("k1", "Kite", "MCX Crude Oil", "Long", 6400, 6280, 100, 1, -12000, 0, "COM", stop=6300),
    T("k2", "Kite", "Nifty 50", "Long", 24800, 24950, 65, 1, 9750, 1, "FO"),
    T("o1", "Offline", "MCX Silver Mini", "Long", 88000, 89000, 5, 1, 5000, 10, "COM"),
    T("p1", "FundingPips", "XAU/USD (Gold)", "Long", 2650, 2660, 1, 100, 1000, 3, ""),
    T("k3", "Kite", "BankNifty", "Short", 52000, 52300, 30, 1, -9000, 40, "FO"),
    T("o2", "Offline", "MCX Copper", "Long", 800, 810, 2500, 1, 25000, 200, "COM"),
    T("k4", "Kite", "MCX Crude Oil", "Short", 7000, 6900, 100, 1, 10000, 400, "COM"),
]
ADDED = {"platform": "Offline", "market": "MCX Gold Mini", "direction": "Long", "entry": 72000, "exitPrice": 72300, "qty": 2, "multiplier": 10, "pnl": 6000, "date": D(0), "segment": "COM"}

# ── reference implementation ──
def fo_rates(d):
    d = d or TODAY.isoformat()
    if d >= "2026-04-01": return dict(fs=0.0005, os=0.0015, fe=0.0000183, oe=0.0003553)
    if d >= "2024-10-01": return dict(fs=0.0002, os=0.001, fe=0.0000173, oe=0.0003503)
    return dict(fs=0.000125, os=0.000625, fe=0.000019, oe=0.0005)
CONTRACT = {"MCX Gold": 100, "MCX Gold Mini": 10, "MCX Silver": 30, "MCX Silver Mini": 5, "MCX Crude Oil": 100, "MCX Natural Gas": 1250, "MCX Copper": 2500,
            "MCX Aluminium": 5000, "Nifty 50": 65, "BankNifty": 30, "Stocks": 1}
def lots(t):
    c = CONTRACT.get(t["market"])
    return round(float(t["qty"]) * float(t.get("multiplier") or 1) / c, 2) if c else float(t["qty"])
def charges(t):
    if t["platform"] in ("FundingPips", "FundedNext", "Exness"): return 0.0
    if t["platform"] == "Offline": return 5000 * lots(t)   # the offline broker: a flat ₹5,000 a lot for the trade, nothing else
    qty, entry, ex, mult = float(t["qty"]), float(t["entry"]), float(t["exitPrice"] or 0), float(t.get("multiplier") or 1)
    m, seg = t["market"], t.get("segment")
    if t.get("isOption"): seg = "OPT"
    elif seg == "COM" or "MCX" in m: seg = "COM"
    elif seg == "FO" or m.endswith("FUT") or "Nifty" in m or "BankNifty" in m or "Futures" in m: seg = "EQ_FUT"
    elif not seg: seg = "EQ_INTRADAY"
    short = t.get("direction") == "Short"
    ev, xv = entry * qty * mult, ex * qty * mult
    buy, sell = (xv, ev) if short else (ev, xv)
    bd = (t.get("exitDate") or t["date"]) if short else t["date"]
    sd = t["date"] if short else (t.get("exitDate") or t["date"])
    legs = (t.get("entryLegs") or []) + (t.get("exitLegs") or [])
    orders = [float(l["qty"]) * float(l["price"]) * mult for l in legs] if legs else [v for v in (ev, xv) if v > 0]
    turn = buy + sell
    if seg == "EQ_FUT":
        rb, rs = fo_rates(bd), fo_rates(sd)
        br = sum(min(v * 0.0003, 20) for v in orders); stt = sell * rs["fs"]; exch = buy * rb["fe"] + sell * rs["fe"]; stamp = 0.00002
    elif seg == "OPT":
        rb, rs = fo_rates(bd), fo_rates(sd)
        br = 20 * len(orders); stt = sell * rs["os"]; exch = buy * rb["oe"] + sell * rs["oe"]; stamp = 0.00003
    elif seg == "COM": br = sum(min(v * 0.0003, 20) for v in orders); stt = sell * 0.0001; exch = turn * 0.000021; stamp = 0.00002
    elif seg == "EQ_DELIVERY": br = 0; stt = turn * 0.001; exch = turn * 0.0000307; stamp = 0.00015
    else: br = sum(min(v * 0.0003, 20) for v in orders); stt = sell * 0.00025; exch = turn * 0.0000307; stamp = 0.00003
    sebi = turn * 0.000001
    dp = 15.34 if seg == "EQ_DELIVERY" and sell > 0 else 0
    return br + stt + exch + sebi + (br + exch + sebi) * 0.18 + buy * stamp + dp
PROP = ("FundingPips", "FundedNext")
SHARE = {"Offline": 0.5}   # Offline is half yours (a partner owns the rest): its trades count at your half
net = lambda t: (float(t["pnl"]) - charges(t)) * SHARE.get(t["platform"], 1)   # your money, in the trade's own currency: ₹, or $ for prop accounts
personal_of = lambda ts: [t for t in ts if t["platform"] not in PROP]

def jsfix(x, d): return str(Decimal(x).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP))
def indian(n):
    s = str(int(Decimal(n).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
    if len(s) <= 3: return s
    head, tail = s[:-3], s[-3:]
    parts = []
    while len(head) > 2: parts.insert(0, head[-2:]); head = head[:-2]
    if head: parts.insert(0, head)
    return ",".join(parts + [tail])
def cut(x, d):
    f = 10 ** d; import math; return f"{math.floor(x * f + 1e-6) / f:.{d}f}"
def fmt_abs(a, cur="₹"):
    if cur == "$":
        if a >= 1e6: return "$" + cut(a / 1e6, 2) + "M"
        if a >= 1e3: return "$" + cut(a / 1e3, 1) + "K"
        return "$" + (f"{a:.2f}".removesuffix(".00") if a < 100 else str(int(Decimal(a).quantize(Decimal(1), rounding=ROUND_HALF_UP))))
    if a >= 1e7: return cur + cut(a / 1e7, 2) + "Cr"
    if a >= 1e5: return cur + cut(a / 1e5, 2) + "L"
    if a >= 1e3: return cur + cut(a / 1e3, 1) + "K"
    return cur + str(int(Decimal(a).quantize(Decimal(1), rounding=ROUND_HALF_UP)))
def amt(n, signed=False, full=False, cur="₹"):
    s = ("₹" + indian(abs(n))) if full else fmt_abs(abs(n), cur)
    return ("−" if n < 0 and abs(n) >= 0.5 else "+" if signed and n >= 0.5 else "") + s

def week_start(d):
    return (d - dt.timedelta(days=d.weekday())).isoformat()
PSTART = {"Today": TODAY.isoformat(), "Week": week_start(TODAY), "Month": TODAY.isoformat()[:8] + "01",
          "3M": D(90), "YTD": TODAY.isoformat()[:4] + "-01-01", "All": "0000"}

def expected(trades, period, account):
    xs = [t for t in trades if t["date"] >= PSTART[period] and (t["platform"] not in PROP if account == "Personal" else t["platform"] == account)]
    cur = "$" if account in PROP else "₹"
    amt_ = lambda n, signed=False: amt(n, signed=signed, cur=cur)
    n = [net(t) for t in xs]
    tot = sum(n); wins = [v for v in n if v > 0]; losses = [v for v in n if v < 0]
    ws, ls = sum(wins), abs(sum(losses))
    pf = (jsfix(ws / ls, 1) if ls > 0 else ("∞" if wins else "—"))  # one decimal, as the tile shows it
    return {
        "hero": amt_(tot, signed=True),
        "Win rate": (jsfix(len(wins) / len(xs) * 100, 0) + "%") if xs else "—",
        "Profit factor": pf,
        "Trades": str(len(xs)),
        "Expectancy": amt_(tot / len(xs), signed=True) if xs else "—",
        "Average win": amt_(ws / len(wins)) if wins else "—",
        "Average loss": amt_(-ls / len(losses)) if losses else "—",
    }

def read_dash(pg):
    pg.wait_for_timeout(900)  # count-up animation
    vals = {"hero": pg.inner_text(".hero-value").strip()}
    for k in ["Win rate", "Profit factor", "Trades", "Expectancy", "Average win", "Average loss"]:
        vals[k] = pg.inner_text(f'[data-stat="{k}"] .tile-value').strip()
    return vals

def pick(pg, acct):
    """Personal and Prop are two worlds: pick the world, then the account (Personal's overview chip is "All")."""
    set_world(pg, "prop" if acct in PROP else "personal")
    # Kite and Offline are a page each (#84 4b): their figures are in All insights
    if acct in ("Kite", "Offline"): insights(pg, acct); return
    if acct == "Personal" and not pg.locator('[aria-label="Account filter"]').count(): tab(pg, "Today"); return
    if acct == "Personal": acct = "All"
    if acct in PROP:  # Prop's page (#84 4c): an account's figures are in its All insights
        prop_account(pg, acct); pg.locator("[data-book-insights]").click(); pg.wait_for_timeout(500); return
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name=acct, exact=True).click()

def sweep(pg, trades, label):
    for acct in ["Kite", "Offline", "FundingPips"]:  # Today has no figures of its own: each book on its page (#84 4d)
        pick(pg, acct)
        # All insights reads the financial year, not the calendar one (#84 4b)
        # (no Today in All insights: one day is Today's page, not a sample)
        for period in ["Week", "Month", "3M"] + ([] if acct in ("Kite", "Offline") + PROP else ["YTD"]) + ["All"]:
            pg.locator('[aria-label="Period"]').get_by_role("button", name=period, exact=True).click()
            exp = expected(trades, period, acct)
            if exp["Trades"] == "0":   # nothing closed: one line, not a page of dashes (DB6)
                pg.wait_for_timeout(300)
                check(pg.locator("[data-empty-period]").count() == 1 and pg.locator(".hero-value").count() == 0, f"[{label}] {acct} · {period}: a quiet period is one line")
                continue
            got = read_dash(pg)
            for k in exp:
                check(got[k] == exp[k], f"[{label}] {acct} · {period} · {k}: app {got[k]!r} vs expected {exp[k]!r}")
    pick(pg, "Kite")
    pg.locator('[aria-label="Period"]').get_by_role("button", name="Month", exact=True).click()
    pg.wait_for_timeout(900)

def secondary(pg, trades, label):
    personal = personal_of(trades)
    kite = [t for t in personal if t["platform"] == "Kite"]  # Kite's All insights: its calendar, weeks and curve (#84 4b)
    # calendar cell for today (screen-reader text carries the full amount)
    day_net = sum(net(t) for t in kite if t["date"] == TODAY.isoformat())
    cal = pg.locator(".cal-day.today .sr-only").inner_text()
    check(amt(day_net, signed=True, full=False) in cal, f"[{label}] Kite's calendar today {amt(day_net, signed=True, full=False)} in {cal!r}")
    # week by week: this week
    wbw = pg.locator('section[aria-labelledby]').filter(has_text="Week by week").first.inner_text()
    wk_all = sum(net(t) for t in kite if t["date"] >= PSTART["Week"])
    check(amt(wk_all, signed=True) in wbw, f"[{label}] Kite's week-by-week this week {amt(wk_all, signed=True)}")
    # max drawdown under the equity curve: deepest fall of cumulative net from an earlier high (the start counts as 0)
    times = {t["id"]: t.get("entryTime") or "" for t in pg.evaluate("window.__nsf.data().trades")}  # order within a day
    when = lambda t: (t["date"], times.get(t["id"], t.get("entryTime", "")))
    eq, peak, dd = 0.0, 0.0, 0.0
    for t in sorted(kite, key=when):
        eq += net(t); peak = max(peak, eq); dd = max(dd, peak - eq)
    # the equity curve follows the period picked (Month here): its All time switch shows the whole history (DB2)
    pg.get_by_role("group", name="Equity curve range").get_by_role("button", name="All time").click(); pg.wait_for_timeout(300)
    line = pg.locator('[data-stat="Max drawdown"]')
    if dd > 0.5:
        check(line.count() == 1 and amt(-dd) in line.inner_text(), f"[{label}] Kite's max drawdown {amt(-dd)} in {line.inner_text() if line.count() else None!r}")
    else:
        check(line.count() == 0, f"[{label}] no drawdown line when equity never fell")
    pg.get_by_role("group", name="Equity curve range").get_by_role("button", name="This month").click(); pg.wait_for_timeout(200)

    # the weekly ceiling (your own money, this week): 2% of the capital on Monday (starting capital + P&L before it), on
    # Kite's page status, which is about all your ₹ money
    wk = sum(net(t) for t in personal if t["date"] >= PSTART["Week"])
    limit = (CAP + sum(net(t) for t in personal if t["date"] < PSTART["Week"])) * 0.02
    tab(pg, "Kite"); book_view(pg, "Dashboard")
    card = pg.locator("[data-book-status] [data-week-ceiling]").inner_text()
    check(f"{amt(limit)}" not in card, f"[{label}] capital hidden: the ceiling reads in R, never rupees beside its % (ST4)")
    pg.locator("[data-book-status] [data-strip-capital]").click(); pg.wait_for_timeout(150)
    card = pg.locator("[data-book-status] [data-week-ceiling]").inner_text()
    used = f"{round(max(0, -wk) / limit * 100)}% used"
    check(amt(limit) in card and used in card, f"[{label}] ceiling {amt(limit)}, {used!r} in {card!r}")
    if wk >= 0: check("0% used" in card, f"[{label}] a week in profit uses none of the ceiling ({card!r})")
    # nothing open here, so the week's room is the ceiling less the week's loss (a week in profit adds no room)
    room = pg.locator("[data-book-status] [data-strip-room]")
    if room.get_attribute("data-binds") == "week":
        check(amt(limit - max(0, -wk)) in room.inner_text(), f"[{label}] room {amt(limit - max(0, -wk))}: the ceiling less the week's loss ({room.inner_text()!r})")
    else:
        check(room.get_attribute("data-binds") == "day", f"[{label}] room: the day's limit binds ({room.inner_text()!r})")
    pg.locator("[data-book-status] [data-strip-capital]").click(); pg.wait_for_timeout(150)

    # the journal's header: Today's net, the strip, and the rail's risk per trade (always in sight: 1% of the capital at
    # the start of today, halved or quartered in drawdown mode); the capital itself (now) hidden until tapped
    go(pg, "Trades")
    today_net = sum(net(t) for t in personal if t["date"] == TODAY.isoformat())
    hdr = pg.inner_text("header")
    check(amt(today_net, signed=True) in hdr, f"[{label}] header Today net {amt(today_net, signed=True)} in {hdr!r}")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    side = pg.inner_text("nav.sidebar")
    cap_now = CAP + sum(net(t) for t in personal)
    cap_start = CAP + sum(net(t) for t in personal if (t.get("exitDate") or t["date"]) < TODAY.isoformat())
    m_net = sum(net(t) for t in personal if t["date"] >= PSTART["Month"])
    m_pct = m_net / (CAP + sum(net(t) for t in personal if t["date"] < PSTART["Month"])) * 100
    rpct = 1 if m_pct > -4 else 0.5 if m_pct > -7 else 0.25
    check(fmt_abs(cap_start * rpct / 100) in side and fmt_abs(cap_start / 100) in side, f"[{label}] risk per trade {fmt_abs(cap_start * rpct / 100)} ({rpct}% of capital at today's start) in the sidebar, with 1R")
    check(fmt_abs(cap_now) in pg.inner_text("[data-risk=strip]"), f"[{label}] the strip's capital {fmt_abs(cap_now)} once tapped")
    pg.locator("[data-risk=strip]").get_by_role("button", name=re.compile("Tap to hide")).click(); pg.wait_for_timeout(150)
    side = pg.inner_text("nav.sidebar")
    check(fmt_abs(cap_now) not in pg.inner_text("[data-risk=strip]") and "•••" in pg.inner_text("[data-risk=strip]") and fmt_abs(cap_start * rpct / 100) not in side, f"[{label}] hidden again, the rupee risk with it")
    # trades page totals: Personal in ₹; the Prop world in $ (never mixed)
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(300)
    txt = pg.inner_text("main")
    allnet = sum(net(t) for t in personal)
    check(f"{len(personal)} trades · {amt(allnet, signed=True)}" in txt, f"[{label}] trades page '{len(personal)} trades · {amt(allnet, signed=True)}'")
    set_world(pg, "prop"); pg.wait_for_timeout(300)
    props = [t for t in trades if t["platform"] in PROP]
    exp = f"{len(props)} trade{'s' if len(props) != 1 else ''} · {amt(sum(net(t) for t in props), signed=True, cur='$')}"
    check(exp in pg.inner_text("main"), f"[{label}] prop trades '{exp}'")
    check("₹" not in pg.inner_text("main"), f"[{label}] the Prop world shows no rupees")
    set_world(pg, "personal"); tab(pg, "Today")

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate(f"localStorage.setItem('nsf_trades', {json.dumps(json.dumps(SEED))}); localStorage.setItem('nsf_settings', {json.dumps(json.dumps({'totalCapital': CAP, 'inrCapital': CAP, 'weeklyCeilingPct': 2, 'propSizes': {'FundingPips': 100000, 'FundedNext': 50000}}))})")
    pg.reload(); pg.wait_for_timeout(600)
    sweep(pg, SEED, "before"); secondary(pg, SEED, "before")

    # add a trade through the quick-add form
    pg.keyboard.press("n"); pg.wait_for_timeout(200)
    qa = pg.locator(".qa")
    qa.get_by_role("button", name="Offline").click(); qa.get_by_role("button", name="Gold Mini").click(); qa.get_by_role("button", name="Long").click()
    pg.get_by_label("Entry", exact=True).fill("72000"); pg.get_by_label("Exit", exact=True).fill("72300")
    qa.get_by_role("button", name="Next", exact=True).click()
    pg.get_by_label("Lots / quantity").fill("2"); qa.get_by_role("button", name="Next", exact=True).click()
    check(pg.get_by_label("P&L (₹)").input_value() == "6000", "quick-add computed P&L 6000")
    qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(500)
    stored = [t for t in pg.evaluate("window.__nsf.data().trades") if t["source"] == "manual" and t["id"].startswith("m_")]
    check(len(stored) == 1, "added trade stored")
    after = SEED + [{**ADDED, "id": "added", "exitPrice": str(ADDED["exitPrice"]), "entry": str(ADDED["entry"]), "qty": str(ADDED["qty"]), "platform": "Offline"}]
    sweep(pg, after, "after add"); secondary(pg, after, "after add")

    # R mode: 1R = 1% of the selected account's capital, so the hero shows the month's % of capital, in R (Kite's All insights)
    pick(pg, "Kite"); pg.locator('[aria-label="Period"]').get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(600)
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="R", exact=True).click(); pg.wait_for_timeout(900)
    own = [t for t in personal_of(after) if t["platform"] == "Kite"]
    month = sum(net(t) for t in own if t["date"] >= PSTART["Month"])
    p_ = abs(month) / (CAP + sum(net(t) for t in personal_of(after) if t["date"] < PSTART["Month"])) * 100  # of all your ₹ capital on the 1st
    exp = ("−" if month < 0 else "+") + (jsfix(p_, 2) if p_ < 10 else jsfix(p_, 1)) + "R"
    check(pg.inner_text(".hero-value").strip() == exp, f"R mode hero {pg.inner_text('.hero-value')!r} vs {exp!r}")
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(300)
    check("₹" not in pg.inner_text(".hero") and "₹" not in pg.inner_text(".tiles"), "hidden mode hides hero and tiles")
    pg.get_by_role("group", name="Show amounts as").get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(300)

    # delete the added trade → everything returns to the seed numbers
    tab(pg, "Today"); go(pg, "Trades"); pg.wait_for_timeout(300)
    row = pg.locator("[data-trade-row]").filter(has_text="Gold Mini").first
    row.locator(".trade-toggle").click(); row.get_by_role("button", name="Delete").click(); pg.wait_for_timeout(300)
    sweep(pg, SEED, "after delete")
    b.close()
print(f"{checks} checks, {len(fails)} failed; page errors: {errs[:3]}")
sys.exit(1 if fails or errs else 0)
