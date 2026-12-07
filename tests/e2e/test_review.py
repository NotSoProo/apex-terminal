"""Review fixes: currency-aware prices, the daily review in Needs you, weekly ceiling with open positions."""
import datetime as dt, re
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
SINCE = d(mon - dt.timedelta(days=7))   # the daily review counts from here (old history before it never nags)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([trades, since]) => {
      localStorage.setItem('nsf_trades', JSON.stringify(trades));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, weeklyCeilingPct: 2, reviewSince: since }));
      localStorage.setItem('nsf_period', JSON.stringify('all'));
      localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: Date.now(), positions: [{ sym: 'OPENFUT', exchange: 'NFO', product: 'NRML', qty: 500, avg: 1000, last: 976, pnl: -12000, overnight: 0 }], missing: [] }));
    }""", [seed, SINCE])
    pg.reload(); pg.wait_for_timeout(1200)

    # ── Needs you: the daily review, from where it counts ──
    needs = pg.locator(".nsf-card").filter(has_text="Needs you").inner_text()
    print(needs.replace("\n", " | "))
    # each world has its own to-do list: the Personal one counts only your own accounts' trades. None of these is fully
    # reviewed (grade, setup, draw on liquidity, flags answered), graded or not. The review bar is its one place on
    # screen; Needs you leaves it out (DB1)
    due = sum(1 for t in seed if t["exitDate"] >= SINCE and t["platform"] in ("Kite", "Offline"))
    reviewbar = pg.locator("[data-review-bar]").inner_text()
    check(f"Review {due} trades" in reviewbar and "Review" not in needs.split("Needs you", 1)[1], f"the review bar counts the daily review ({due}), not all {len(seed)}; Needs you doesn't repeat it")
    # Review opens review mode on exactly those trades, one per screen (JR3, BI1)
    pg.locator("[data-review-bar]").get_by_role("button", name="Review").click(); pg.wait_for_timeout(700)
    rm = pg.locator("[data-review-mode]")
    check(rm.count() == 1 and rm.locator("[data-review-pos]").inner_text() == f"1 of {due}", f"Review opens exactly those trades ({rm.locator('[data-review-pos]').inner_text() if rm.count() else None})")
    ids = set()
    for _ in range(due): ids.add(rm.locator("[data-review-card]").get_attribute("data-review-card")); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(100)
    old_ids = {t["id"] for t in old}
    check(not (ids & old_ids) and len(ids) == due, f"none of the older backlog ({sorted(ids)})")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Trades")).click(); pg.wait_for_timeout(400)
    nr = pg.locator("[data-needs-review]").inner_text()
    check(f"· {due} since" in nr, f"the journal's Needs review counts the whole backlog, and the daily review's share of it ({nr!r})")
    check("OLD0" in pg.inner_text("main"), "the journal shows the full backlog")

    # ── Prices: rupees rounded, premiums 2 dp, forex full precision ──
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
    # with your capital hidden the ceiling reads in R (ST4); shown, in rupees
    check("₹20.0K" not in pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text(), "capital hidden: no rupee limit beside the %")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(200)
    card = pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text()
    print(card.replace("\n", " | "))
    week_inr = [t for t in seed if t["exitDate"] >= d(mon) and t["platform"] in ("Kite", "Offline")]
    check("Open positions −₹12.0K" in card, "open-position P&L shown")
    check("With what's open:" in card and "% used" in card, "'with what's open' line present (#84 3e: open gains add no room)")
    # push the open loss past the ceiling
    pg.evaluate("localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: Date.now(), positions: [{ sym: 'OPENFUT', exchange: 'NFO', product: 'NRML', qty: 500, avg: 1000, last: 940, pnl: -30000, overnight: 0 }], missing: [] }))")
    pg.reload(); pg.wait_for_timeout(1000)
    card2 = pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text()
    print(card2.replace("\n", " | "))
    check("ceiling hit, over by" in card2, "big open loss reads as 'ceiling hit' before you close it")
    # a sync from yesterday must not count
    pg.evaluate("localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: Date.now() - 86400000 * 2, positions: [{ sym: 'OPENFUT', pnl: -30000, qty: 1, avg: 1, last: 1 }], missing: [] }))")
    pg.reload(); pg.wait_for_timeout(1000)
    check("With what's open" not in pg.locator(".nsf-card").filter(has_text="Weekly loss ceiling").inner_text(), "stale sync ignored")
    b.close()
finish(errs)
