"""Closing a hand-logged open trade from Open positions (the Nov 2026 money audit): a dollar-based pair earns yen,
converted at the exit, and pays the account's commission; a ₹ trade saved without its multiplier closes on its
contract's size. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, ready, reset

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
    seed(pg, "personal")
    close(pg, "m_crude", "6050")
    t = {x["id"]: x for x in nsf(pg, "trades")}["m_crude"]
    check(t["status"] == "Closed" and t["pnl"] == 5000, f"crude saved without its multiplier: 50 points × 100 = ₹5,000 ({t.get('pnl')})")
    b.close()
finish(errs)
