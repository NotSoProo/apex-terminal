"""Closing a hand-logged open trade from Open positions (the Nov 2026 money audit): a dollar-based pair earns yen,
converted at the exit, and pays the account's commission; a ₹ trade saved without its multiplier closes on its
contract's size. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, ready, reset, tab, insights

D = dt.date.today()
d = lambda n: (D + dt.timedelta(days=n)).isoformat()
OPEN_USD = {"id": "m_jpy", "source": "manual", "platform": "FundingPips", "cur": "$", "market": "USDJPY", "stockName": "USDJPY", "direction": "Long",
            "status": "Open", "entry": "150.000", "stopLoss": "149.500", "qty": "1", "multiplier": 666.67, "pnl": 0, "date": d(-1), "entryTime": "10:00", "exitPrice": "", "exitDate": ""}
OPEN_INR = {"id": "m_crude", "source": "manual", "platform": "Kite", "market": "MCX Crude Oil", "stockName": "CRUDEOIL", "segment": "COM", "direction": "Long",
            "status": "Open", "entry": "6000", "stopLoss": "5980", "qty": "1", "pnl": 0, "date": d(-1), "entryTime": "10:00", "exitPrice": "", "exitDate": ""}

def seed(pg, world):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, world]) => { localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, reviewSince: '2000-01-01',
        accounts: { FundingPips: { name: 'FundingPips', kind: 'prop', firm: 'FundingPips', program: 'fp-2step', phase: 'p1', size: 100000, commission: 6 } } }));
      localStorage.setItem('nsf_world', JSON.stringify(world)); }""", [[OPEN_USD, OPEN_INR], world])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)

def close(pg, tid, price):
    row = pg.locator(".list-row").filter(has_text=re.compile("USDJPY" if tid == "m_jpy" else "CRUDEOIL|Crude", re.I)).filter(has=pg.get_by_role("button", name="Close", exact=True)).first
    row.get_by_role("button", name="Close", exact=True).click(); pg.wait_for_timeout(200)
    pg.get_by_label("Exit price").fill(str(price))
    pg.get_by_role("button", name="Close trade").click(); pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1100}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg, "prop")
    close(pg, "m_jpy", "151.500")
    t = {x["id"]: x for x in nsf(pg, "trades")}["m_jpy"]
    check(t["status"] == "Closed" and abs(t["pnl"] - 990.1) < 0.01, f"USDJPY +1.5 on a lot: ¥150,000 at 151.50 = $990.10 ({t.get('pnl')})")
    check(t.get("commission") == -6, f"and the account's $6 a lot commission ({t.get('commission')})")
    # a cross, logged by hand: its $ per point is typed (no rate for GBP here), and a closed one's comes from its P&L
    pg.keyboard.press("n"); pg.wait_for_timeout(200)
    qa = pg.locator(".qa")
    qa.get_by_role("button", name="FundingPips").click(); qa.get_by_role("button", name="EURGBP").click(); qa.get_by_role("button", name="Short").click()
    pg.get_by_label("Entry", exact=True).fill("0.87000"); pg.get_by_label("Entry date").fill(d(-1)); pg.get_by_label("Entry time").fill("11:00")
    pg.get_by_label("Exit", exact=True).fill("0.86500"); pg.get_by_label("Exit date").fill(d(-1))
    qa.get_by_role("button", name="Next", exact=True).click(); pg.get_by_label("Lots / quantity").fill("1")
    check(pg.get_by_label("$ per point, per lot").input_value() == "" and "not dollars" in qa.inner_text(), "EURGBP: no $100,000 a point assumed; it asks")
    check(qa.get_by_role("button", name="Next", exact=True).is_disabled(), "and waits for it")
    pg.get_by_label("$ per point, per lot").fill("130000"); qa.get_by_role("button", name="Next", exact=True).click()
    check(pg.get_by_label("P&L ($)").input_value() == "650", f"50 pips at $13 a pip: $650 ({pg.get_by_label('P&L ($)').input_value()})")
    pg.get_by_label("P&L ($)").fill("640"); qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(400)
    x = [t for t in nsf(pg, "trades") if t.get("stockName") == "EURGBP"]
    check(len(x) == 1 and x[0]["multiplier"] == 128000, f"saved at the $ per point its P&L says: 640 ÷ 0.005 = 128,000 ({x[0].get('multiplier') if x else None})")
    seed(pg, "personal"); tab(pg, "Kite")  # open positions: Kite's page (#84 4b)
    close(pg, "m_crude", "6050")
    t = {x["id"]: x for x in nsf(pg, "trades")}["m_crude"]
    check(t["status"] == "Closed" and t["pnl"] == 5000, f"crude saved without its multiplier: 50 points × 100 = ₹5,000 ({t.get('pnl')})")

    # fear cost on Offline (half yours): the price beyond the stop, at your half; its ₹5,000-a-lot fee isn't leak
    pg.goto(BASE); reset(pg)
    LEAK = {"id": "o1", "source": "manual", "platform": "Offline", "market": "MCX Crude Oil", "stockName": "CRUDEOIL", "segment": "COM", "direction": "Long",
            "status": "Closed", "entry": "5800", "stopLoss": "5780", "exitPrice": "5740", "qty": "1", "multiplier": 100, "pnl": -6000,
            "date": d(0), "exitDate": d(0), "entryTime": "10:00", "exitTime": "11:00", "behaviourFlags": ["SL not followed"]}
    pg.evaluate("""(t) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, reviewSince: '2000-01-01' })); }""", [LEAK])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
    insights(pg, "Offline")  # Offline's analysis (#84 4b–4d)
    for sec in ["Discipline", "Overview"]:
        g = pg.get_by_role("group", name="Dashboard section")
        if "Ignoring stops" in pg.locator("main").inner_text(): break
        if g.count(): g.get_by_role("button", name=sec).click(); pg.wait_for_timeout(300)
    row = pg.locator(".list-row").filter(has_text="Ignoring stops")
    check(row.count() == 1 and "₹2.0K" in row.inner_text(), f"Offline: 40 points beyond the stop × 100 × your half = ₹2,000 ({row.inner_text() if row.count() else None!r})")
    b.close()
finish(errs)
