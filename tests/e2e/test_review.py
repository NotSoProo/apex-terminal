"""Review fixes: currency-aware prices, Needs-you limited to the review window, weekly ceiling with open positions."""
import datetime as dt
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, reset

T = dt.date.today()
mon = T - dt.timedelta(days=T.weekday())
d = lambda x: x.isoformat()
def tr(i, **k):
    base = dict(id=f"t{i}", date=d(mon), exitDate=d(mon), status="Closed", platform="Kite", market="Stock Futures", stockName=f"SYM{i}",
                direction="Long", entry="100", exitPrice="101", qty="10", multiplier=1, pnl=10, segment="FO", source="manual", setupTag="", checklist={})
    base.update(k); return base
old = [tr(i, date="2026-05-04", exitDate="2026-05-05", stockName=f"OLD{i}") for i in range(10)]
recent = [tr(100, stockName="RECENT1"), tr(101, stockName="RECENT2", grade="B")]   # one graded, both without stops
prices = [
    tr(200, stockName="DIXONFUT", entry="13094.88", exitPrice="13120.4", qty="500", pnl=12760),
    tr(201, stockName="NIFTYCE", entry="6.7834", exitPrice="7.1", qty="65", pnl=20.6, isOption=True, market="Nifty Options"),
    tr(202, stockName="EURUSD", platform="FundingPips", market="EUR/USD", entry="1.08345", exitPrice="1.08512", qty="1", multiplier=100000, pnl=167, segment=""),
    tr(203, stockName="USDJPY", platform="FundingPips", market="USD/JPY", entry="150.123", exitPrice="149.871", qty="1", multiplier=1000, direction="Short", pnl=168, segment=""),
]
loss = [tr(300, stockName="LOSER", entry="100", exitPrice="95", qty="1000", pnl=-5000, grade="C", stopLoss="96")]
for t in old + recent + prices + loss:
    if t["id"] not in ("t101", "t300"): t.setdefault("grade", "")
seed = old + recent + prices + loss

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([trades]) => {
      localStorage.setItem('nsf_trades', JSON.stringify(trades));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, weeklyCeilingPct: 2 }));
      localStorage.setItem('nsf_period', JSON.stringify('all'));
      localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: Date.now(), positions: [{ sym: 'OPENFUT', exchange: 'NFO', product: 'NRML', qty: 500, avg: 1000, last: 976, pnl: -12000, overnight: 0 }], missing: [] }));
    }""", [seed])
    pg.reload(); pg.wait_for_timeout(1200)

    # ── Needs you: only this week + last week ──
    needs = pg.locator(".nsf-card").filter(has_text="Needs you").inner_text()
    print(needs.replace("\n", " | "))
    # each world has its own to-do list: the Personal one counts only your own accounts' trades
    ungraded_recent = sum(1 for t in seed if not t.get("grade") and t["exitDate"] >= d(mon - dt.timedelta(days=7)) and t["platform"] in ("Kite", "Offline"))
    check(f"Grade {ungraded_recent} recent trade" in needs, f"Needs you counts only the review window ({ungraded_recent}), not all {sum(1 for t in seed if not t.get('grade'))}")
    pg.locator(".need-row").filter(has_text="Grade").click(); pg.wait_for_timeout(700)
    main = pg.inner_text("main")
    check(f"{ungraded_recent} trade" in main and "OLD" not in main, "Review opens exactly those trades")
    chip = pg.get_by_role("button", name="Remove filter: closed since", exact=False)
    check(chip.count() == 1, "window shown as a removable 'Since' chip")
    chip.click(); pg.wait_for_timeout(400)
    check("OLD0" in pg.inner_text("main"), "removing the chip shows the full backlog")

    # ── Prices: rupees rounded, premiums 2 dp, forex full precision ──
    pg.get_by_role("button", name="Clear").first.click(); pg.wait_for_timeout(300)
    main = pg.inner_text("main")
    check("13,095 → 13,120" in main, "INR futures price rounded (13,094.88 → 13,095)")
    check("6.78 → 7.1" in main, "option premium keeps 2 decimals")
    check("EURUSD" not in main, "prop trades stay in the Prop world")
    pg.locator('[aria-label="World"]').get_by_role("button", name="Prop", exact=True).click(); pg.wait_for_timeout(400)
    main = pg.inner_text("main")
    check("1.08345 → 1.08512" in main, "EUR/USD keeps 5 decimals")
    check("150.123 → 149.871" in main, "USD/JPY keeps 3 decimals")
    pg.locator('[aria-label="World"]').get_by_role("button", name="Personal", exact=True).click(); pg.wait_for_timeout(300)

    # ── Weekly ceiling: limit 20K, realised −5K + this week's small wins, open −12K ──
    pg.locator("nav").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(900)
    card = pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text()
    print(card.replace("\n", " | "))
    week_inr = [t for t in seed if t["exitDate"] >= d(mon) and t["platform"] in ("Kite", "Offline")]
    check("Open positions −₹12.0K" in card, "open-position P&L shown")
    check("If closed now:" in card and "% used" in card, "'if closed now' line present")
    # push the open loss past the ceiling
    pg.evaluate("localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: Date.now(), positions: [{ sym: 'OPENFUT', exchange: 'NFO', product: 'NRML', qty: 500, avg: 1000, last: 940, pnl: -30000, overnight: 0 }], missing: [] }))")
    pg.reload(); pg.wait_for_timeout(1000)
    card2 = pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text()
    print(card2.replace("\n", " | "))
    check("ceiling hit, over by" in card2, "big open loss reads as 'ceiling hit' before you close it")
    # a sync from yesterday must not count
    pg.evaluate("localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: Date.now() - 86400000 * 2, positions: [{ sym: 'OPENFUT', pnl: -30000, qty: 1, avg: 1, last: 1 }], missing: [] }))")
    pg.reload(); pg.wait_for_timeout(1000)
    check("If closed now" not in pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text(), "stale sync ignored")
    b.close()
finish(errs)
