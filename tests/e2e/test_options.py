"""The options calculator for futures setups, checked against an independent Black-76 in Python: premium levels from the
futures stop and target, lots for the risk, the future beside it, the strike table, checks against Kite, contract details,
plans that keep the futures levels and link to the Kite option fill, and the old options pieces gone."""
import datetime as dt, json, re
from math import erf, exp, log, sqrt
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, axe, check, finish, launch, ready, reset, fast_sync_js
from _seed import future_contract

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
EXPIRY = (dt.datetime.now(IST).date() + dt.timedelta(days=20)).isoformat()
CAP, LOT = 1_165_000, 100

# ── reference model, written separately from src/lib ──
N = lambda x: 0.5 * (1 + erf(x / sqrt(2)))
def b76(F, K, T, s, call=True):
    if T <= 0: return max(0.0, F - K) if call else max(0.0, K - F)
    sd = s * sqrt(T); d1 = (log(F / K) + sd * sd / 2) / sd; d2 = d1 - sd
    return F * N(d1) - K * N(d2) if call else K * N(-d2) - F * N(-d1)
def implied(price, F, K, T, call=True):
    lo, hi = 1e-4, 5.0
    for _ in range(100):
        mid = (lo + hi) / 2
        if b76(F, K, T, mid, call) > price: hi = mid
        else: lo = mid
    return (lo + hi) / 2
def years_left():
    exp_ = dt.datetime.fromisoformat(EXPIRY + "T23:30:00+05:30")
    return (exp_ - dt.datetime.now(IST)).total_seconds() / (365 * 86400)
def opt_charges(entry, exit_, units):  # Zerodha option rate card from 1 Apr 2026, one order each side
    buy, sell = entry * units, exit_ * units
    br, stt, ex = 40, sell * 0.0015, (buy + sell) * 0.0003553
    sebi = (buy + sell) * 1e-6
    return br + stt + ex + sebi + 0.18 * (br + ex + sebi) + buy * 0.00003
def lots_for(budget, risk_lot, entry, exit_):
    n = int(budget // risk_lot) if risk_lot > 0 else 0
    while n > 0 and n * risk_lot + opt_charges(entry, exit_, LOT * n) > budget: n -= 1
    return n
num = lambda s: float(re.sub(r"[^\d.\-−]", "", s).replace("−", "-"))

cloud = Cloud()
kite = {"fills": []}
def kite_handler(route, request):
    if request.headers.get("x-nsf-passcode") != PASS: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    return route.fulfill(json={"fills": kite["fills"], "positions": [], "charges": None, "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")})

def fill(pg, label, value, exact=True): pg.get_by_label(label, exact=exact).fill(str(value))
def setup(pg, strike="8500", premium="495", iv="40", delta="0.66"):
    fill(pg, "Future now", 8800); fill(pg, "Stop loss", 8700); fill(pg, "Target", 9100)
    pg.locator("#opt-strike").fill(strike); fill(pg, "Premium", premium)
    pg.locator('input[type="date"]').fill(EXPIRY)
    fill(pg, "IV % · optional", iv); fill(pg, "Delta · optional", delta)
    pg.wait_for_timeout(300)
def level(pg, k): return num(pg.locator(f'[data-level="{k}"] .nsf-stat-value').inner_text())

with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1440, "height": 1000})
    ctx.route("**/api/data*", cloud.handler()); ctx.route("**/api/kite/sync", kite_handler)
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    # an old position-size state left on "options" must fall back to futures
    pg.evaluate(f"""() => {{ localStorage.setItem('nsf_settings', JSON.stringify({{ totalCapital: {CAP}, inrCapital: {CAP} }}));
      localStorage.setItem('nsf_calc_tradetype', JSON.stringify('options'));
      localStorage.setItem('nsf_calc_state', JSON.stringify({{ market: 'Nifty Options', multiplier: 65, entry: '120', sl: '90' }})); {fast_sync_js()} }}""")
    pg.reload(); ready(pg)
    pg.locator("nav.sidebar").get_by_role("button", name="Calculator").click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="Position size", exact=True).click(); pg.wait_for_timeout(200)
    it = pg.get_by_role("group", name="Instrument type")
    check(it.get_by_role("button", name="Options").count() == 0, "position size no longer has an options type")
    check(it.get_by_role("button", name="Futures").get_attribute("aria-pressed") == "true" and pg.get_by_label("Market").input_value() != "Nifty Options", "an old options choice falls back to futures")
    pg.get_by_role("button", name="Options", exact=True).click(); pg.wait_for_timeout(300)
    check("Underlying spot" not in pg.inner_text("main") and "Debit spread" not in pg.inner_text("main"), "no spot input, no debit spreads")
    check(pg.get_by_text("Your futures setup, as an option").count() == 1, "empty state asks for the setup")

    # ── levels and size against the Python model ──
    setup(pg)
    T0 = years_left(); sig = implied(495, 8800, 8500, T0); t1 = T0 - 1 / 365
    sl_p, tg_p = b76(8700, 8500, t1, sig), b76(9100, 8500, t1, sig)
    check(abs(level(pg, "Entry") - 495) < 1e-9, "entry premium = the premium typed")
    check(abs(level(pg, "Stop loss") - sl_p) <= 0.15, f"stop premium {level(pg, 'Stop loss')} vs model {sl_p:.2f}")
    check(abs(level(pg, "Target") - tg_p) <= 0.15, f"target premium {level(pg, 'Target')} vs model {tg_p:.2f}")
    lots = lots_for(CAP * 0.01, (495 - sl_p) * LOT, 495, sl_p)
    shown = int(pg.locator('[data-stat="Lots"]').inner_text())
    check(shown == lots, f"lots for 1% risk: app {shown}, model {lots}")
    main = pg.inner_text("main")
    check("Buy CRUDEOIL 8500 CE" in main and "you buy a call (CE)" in main, "a long buys the call, named as Kite does")
    iv_txt = f"IV {sig * 100:.1f}%"  # 495 is ~40% IV; the exact figure moves with the hours left to expiry
    check(iv_txt in main, f"IV implied by the premium ({iv_txt})")
    check("future 8,700" in main and "future 9,100 in 1 day" in main, "each premium shows its futures level")
    check(not pg.get_by_text("Kite's delta").count(), "matching delta: no warning")
    vs = pg.locator("section").filter(has=pg.get_by_role("heading", name="Option vs future")).inner_text()
    check("Add the futures margin per lot in Contract details" in vs, "future capital asks for the margin")
    # strike table
    rows = pg.locator("[data-strike]")
    check(rows.count() == 7 and pg.locator("tr.chosen[data-strike='8500']").count() == 1, "seven strikes around the chosen one")
    s8600 = b76(8800, 8600, T0, sig)
    cell = pg.locator("[data-strike='8600'] td").first.inner_text()
    check(abs(num(cell) - s8600) <= 0.06, f"8600 premium at the same IV: {cell} vs {s8600:.2f}")
    axe(pg, "options")

    # ── checks against Kite, IV after the move, speed ──
    fill(pg, "Delta · optional", "0.40"); pg.wait_for_timeout(250)
    check(pg.get_by_text(re.compile("Kite's delta 0.40")).count() == 1, "a delta that doesn't fit is called out")
    fill(pg, "Delta · optional", "66"); pg.wait_for_timeout(250)
    check(pg.get_by_text(re.compile("Kite's delta")).count() == 0, "Kite-style 66 reads as 0.66")
    before = level(pg, "Target")
    fill(pg, "IV after the move (%) · optional", "30"); pg.wait_for_timeout(250)
    check(level(pg, "Target") < before and f"{iv_txt} → 30.0%" in pg.inner_text("main"), "an IV drop at the target lowers the target premium")
    fill(pg, "IV after the move (%) · optional", "")
    pg.get_by_role("group", name="Target expected in").get_by_role("button", name="5 days").click(); pg.wait_for_timeout(250)
    check(level(pg, "Target") < before, "a slower move is worth less")
    pg.get_by_role("group", name="Target expected in").get_by_role("button", name="1 day").click(); pg.wait_for_timeout(250)

    # ── contract details are kept per instrument ──
    pg.locator("summary").filter(has_text="Contract details").click()
    m = pg.get_by_label("Futures margin per lot (₹) · optional"); m.fill("250000"); m.blur(); pg.wait_for_timeout(300)
    check(pg.evaluate("window.__nsf.data().settings.optionPresets.CRUDEOIL.margin") == 250000, "margin saved for crude")
    vs = pg.locator("section").filter(has=pg.get_by_role("heading", name="Option vs future")).inner_text()
    check("₹2.50L" in vs, "future capital from the saved margin")

    # ── pick another strike from the table ──
    pg.locator("[data-strike='8550'] th button").click(); pg.wait_for_timeout(300)
    check(pg.locator("#opt-strike").input_value() == "8550" and pg.get_by_text("The premium for this strike is an estimate").count() == 1, "picking a strike fills an estimate and says so")
    check("Buy CRUDEOIL 8550 CE" in pg.inner_text("main"), "the option follows the strike")
    pg.locator("#opt-strike").fill("8500"); fill(pg, "Premium", "495"); pg.wait_for_timeout(250)

    # ── log as a trade: quick add opens with the option ──
    pg.get_by_role("button", name="Log as a trade instead").click(); pg.wait_for_timeout(300)
    check(pg.get_by_label("Entry", exact=True).input_value() == "495" and "CRUDEOIL 8500 CE" in pg.locator(".qa").inner_text(), "quick add opens with the option and its premium")
    # it's an option, so it's saved and charged as one (the kind was set for you: back to where it shows)
    qa = pg.locator(".qa")
    for _ in range(2): qa.get_by_role("button", name="Back", exact=True).click(); pg.wait_for_timeout(150)
    opt_btn = qa.get_by_role("button", name="Options", exact=True)
    check(opt_btn.count() == 1 and opt_btn.get_attribute("aria-pressed") == "true", "logged from the options calculator: marked as an option")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── lock a plan: option levels + the futures levels; the Kite option fill links to it ──
    pg.locator("section").filter(has=pg.get_by_role("heading", name="Lock a plan")).get_by_role("button", name="3", exact=True).click()
    pg.get_by_role("button", name=re.compile("^Lock plan")).first.click(); pg.wait_for_timeout(300)
    plans = [t for t in pg.evaluate("window.__nsf.data().trades") if t.get("source") == "plan"]
    pl = plans[0] if plans else {}
    check(len(plans) == 1 and pl.get("stockName") == "CRUDEOIL 8500 CE" and pl.get("isOption") and pl.get("multiplier") == LOT and pl.get("direction") == "Long", "plan saved as the option")
    check(pl.get("entry") == "495" and abs(float(pl.get("stopLoss", 0)) - sl_p) <= 0.15 and pl.get("confidence") == 3, "plan carries the premium levels")
    check(pl.get("under", {}).get("sl") == 8700 and pl.get("under", {}).get("target") == 9100 and pl.get("under", {}).get("dir") == "Long", "and the futures levels they came from")
    pg.locator("nav.sidebar").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(600)
    check("Future long: entry 8,800 · SL 8,700 · T 9,100 in 1d" in pg.inner_text("main"), "plan card shows the futures levels")
    sym = future_contract("CRUDEOIL", 1, kind="8500CE")
    at = dt.datetime.now(IST) + dt.timedelta(minutes=2); day, hm = at.date().isoformat(), at.strftime("%H:%M")
    kite["fills"] = [
        {"key": "kite:MCX:801", "source": "kite", "sym": sym, "side": "buy", "qty": 100, "price": 496, "date": day, "time": hm, "ts": f"{day}T{hm}:00", "orderId": "o801", "exchange": "MCX", "segment": "COM"},
        {"key": "kite:MCX:802", "source": "kite", "sym": sym, "side": "sell", "qty": 100, "price": 600, "date": day, "time": hm, "ts": f"{day}T{hm}:40", "orderId": "o802", "exchange": "MCX", "segment": "COM"},
    ]
    pg.locator("nav.sidebar").get_by_role("button", name="Settings").click(); pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(600)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    pg.locator("nav.sidebar").get_by_role("button", name="Import").click(); pg.get_by_role("button", name="Sync Kite now").click(); pg.wait_for_timeout(1500)
    kt = [t for t in pg.evaluate("window.__nsf.data().trades") if t.get("source") == "kite_import"]
    pl = [t for t in pg.evaluate("window.__nsf.data().trades") if t.get("source") == "plan"][0]
    check(len(kt) == 1 and kt[0].get("planId") == pl["id"] and pl["status"] == "Filled", f"the Kite option fill ({sym}) linked itself to the plan")
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Trades")).click(); pg.wait_for_timeout(300)
    row = pg.locator("[data-trade-row]").filter(has_text=sym).first
    row.locator(".trade-toggle").click(); pg.wait_for_timeout(250)
    body = row.inner_text()
    check("Planned before entry" in body and "Future long: entry 8,800" in body and "495 → 496" in body, "trade card: plan vs fill, with the futures levels")

    # ── phone: fits the screen, summary dock ──
    ph = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True).new_page()
    ph.on("pageerror", lambda e: errs.append("phone: " + str(e)))
    ph.goto(BASE); ready(ph)
    ph.evaluate(f"localStorage.setItem('nsf_settings', JSON.stringify({{ totalCapital: {CAP} }}))"); ph.reload(); ready(ph)
    ph.locator("nav.tabbar").get_by_role("button", name="Calc").click(); ph.get_by_role("button", name="Options", exact=True).click(); ph.wait_for_timeout(200)
    setup(ph)
    check(ph.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0, "no sideways scroll on a phone")
    check(ph.get_by_role("region", name="Option summary").count() == 1, "phone dock with the lots and levels")
    b.close()
finish(errs)
