"""When Kite's own numbers disagree with the journal, the app asks for the tradebook instead of a typed exit: a position
Kite closed on a day the sync missed, and one Kite holds that the journal doesn't (a new short whose sell closed an old
long sold on a missed day). Two CSVs at once (one per segment) settle both, and the ask goes. Made-up trades only."""
import datetime as dt, re, time
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, tmp_path, go, tab, book_view

# Today in India, as the app counts it (CI runs on UTC); today's gold sell at 10:17, or a few minutes ago when the run is
# earlier in the morning: a fill later than the sync would be in the future, and this failed when CI ran before 10:17 IST
NOW = dt.datetime.now(dt.timezone(dt.timedelta(hours=5, minutes=30)))
D = NOW.date()
G2_AT = min("10:17", (NOW - dt.timedelta(minutes=5)).strftime("%H:%M")) if NOW.hour or NOW.minute >= 6 else "00:00"
day = lambda n: (D - dt.timedelta(days=n)).isoformat()
fmt_day = lambda iso: f"{int(iso[8:10])} {dt.date.fromisoformat(iso).strftime('%b')}"
CRUDE, GOLD, SILVER = "CRUDEOIL27DECFUT", "GOLDM27DECFUT", "SILVERM27DECFUT"
def fill(k, sym, side, qty, price, date, time_="11:00"):
    return {"key": f"kite:MCX:{k}", "source": "kite", "sym": sym, "side": side, "qty": qty, "price": price, "date": date, "time": time_,
            "ts": f"{date}T{time_}:00", "orderId": k, "exchange": "MCX", "segment": "COM", "via": "sync", "product": "NRML"}
def carry(sym, side, qty, price, date):
    k = f"carry:MCX:{sym}:{date}"
    return {"key": k, "source": "kite_carry", "sym": sym, "side": side, "qty": qty, "price": price, "date": date, "time": "00:00",
            "ts": f"{date}T00:00:00", "orderId": k, "exchange": "MCX", "segment": "COM"}
FILLS = [
    # crude: bought two days ago, carried in yesterday, closed on a day the sync missed
    fill("c1", CRUDE, "buy", 500, 7983, day(2), "20:15"), carry(CRUDE, "buy", 500, 7983, day(1)),
    # gold: a long sold on a missed day; today's new short synced and closed the old long instead
    fill("g1", GOLD, "buy", 50, 147315, day(30), "18:18"), carry(GOLD, "buy", 50, 147315, day(20)), carry(GOLD, "buy", 50, 147315, day(10)),
    fill("g2", GOLD, "sell", 50, 140849, D.isoformat(), G2_AT),
    # silver: open, and Kite agrees
    fill("s1", SILVER, "sell", 25, 187533, day(1), "19:00"),
]
LIVE = [{"sym": GOLD, "exchange": "MCX", "product": "NRML", "qty": -50, "avg": 140849, "last": 138205, "pnl": 132200, "overnight": 0},
        {"sym": SILVER, "exchange": "MCX", "product": "NRML", "qty": -25, "avg": 187533, "last": 182722, "pnl": 120275, "overnight": 0}]
H = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date"
def csv(name, rows):
    path = tmp_path(name); open(path, "w").write(H + "\n" + "\n".join(rows) + "\n"); return path

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([f, live, at, nudges]) => { localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_trades', '[]');
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000 }));
      localStorage.setItem('nsf_kite_live', JSON.stringify({ syncedAt: at, positions: live, missing: [] })); localStorage.setItem('nsf_world', JSON.stringify('personal')); eval(nudges); }""",
                [FILLS, LIVE, int(time.time() * 1000), NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(900)
    tab(pg, "Kite")  # Kite's page: its open positions and questions (#84 4b; Today has none of its own, 4d)
trades = lambda pg: pg.evaluate("window.__nsf.data().trades")

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    g = [t for t in trades(pg) if t["stockName"] == GOLD]
    check(len(g) == 1 and g[0]["status"] == "Closed" and g[0]["exitPrice"] == "140849", "the setup: today's new short closed the old long")
    main = re.sub(r"\s+", " ", pg.inner_text("main"))
    check(f"Kite missed trades since {fmt_day(day(10))}" in main, f"Needs you and the card ask, from the first day in doubt ({fmt_day(day(10))})")
    box = pg.locator("#open-positions")
    crude = box.locator(".list-row").filter(has_text=CRUDE)
    check(crude.get_by_text("Closed in Kite").count() == 1 and crude.locator("[data-upload-tradebook]").count() == 1, "crude: closed in Kite, upload the tradebook")
    check(crude.get_by_role("button", name="Close", exact=True).count() == 0, "…and no Close button to type a guess into")
    gold = box.locator(f"[data-kite-extra='{GOLD}']")
    check(gold.count() == 1 and gold.locator("[data-upload-tradebook]").count() == 1, "gold: Kite holds a short the journal doesn't; upload the tradebook")
    silver = box.locator(".list-row").filter(has_text=SILVER)
    check(silver.locator("[data-upload-tradebook]").count() == 0, "silver: Kite agrees, nothing asked")
    # the fallback: typing it, dated the day after Kite last showed it
    crude.locator("[data-type-exit]").click(); pg.wait_for_timeout(200)
    check(pg.get_by_label("Exit date").input_value() == D.isoformat(), "typed exit: the day after Kite last showed it")
    check(f"Kite last showed this on {fmt_day(day(1))}" in crude.inner_text(), "…and it says when that was")
    crude.get_by_role("button", name="Cancel").click(); pg.wait_for_timeout(150)
    # the ask on Import: what Kite missed, and which tradebook brings it in
    crude.locator("[data-upload-tradebook]").click(); pg.wait_for_timeout(500)
    ask = pg.locator("[data-missed-ask]")
    txt = re.sub(r"\s+", " ", ask.inner_text()) if ask.count() else ""
    check("isn't open in Kite any more" in txt and "that isn't here" in txt, f"Import lists what Kite missed ({txt[:120]})")
    check(f"Commodity · {fmt_day(day(10))} to {fmt_day(D.isoformat())}" in txt, "…and the tradebook to download: segment and dates")
    axe(pg, "import with the ask")
    # two files at once (one per segment in Console): the missed exits arrive, on their real days
    a = csv("missed_crude.csv", [f"{CRUDE},,{day(1)},MCX,COM,,sell,false,500,8024,c9,o9,{day(1)}T11:20:00,2027-12-17"])
    b2 = csv("missed_gold.csv", [f"{GOLD},,{day(9)},MCX,COM,,sell,false,50,138202,g9,o8,{day(9)}T15:50:00,2027-12-03"])
    pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", [a, b2]); pg.wait_for_timeout(500)
    check(pg.get_by_text("Found 2 new fills").count() > 0, "both files read at once")
    pg.get_by_role("button", name=re.compile("^Import")).last.click(); pg.wait_for_timeout(700)
    check(pg.locator("[data-missed-ask]").count() == 0, "the ask goes once the tradebook brings them in")
    ts = trades(pg)
    cr = [t for t in ts if t["stockName"] == CRUDE]
    check(len(cr) == 1 and cr[0]["status"] == "Closed" and cr[0]["exitDate"] == day(1) and cr[0]["qty"] == "500", "crude closed on its real day, 500 as held")
    gl = sorted([t for t in ts if t["stockName"] == GOLD], key=lambda t: t["date"])
    check(len(gl) == 2 and gl[0]["exitDate"] == day(9) and gl[0]["exitPrice"] == "138202" and gl[1]["status"] == "Open" and gl[1]["direction"] == "Short",
          "gold: the long closed on its day, the short open as in Kite")
    tab(pg, "Kite"); book_view(pg, "Dashboard"); pg.wait_for_timeout(500)
    check("Kite missed" not in pg.inner_text("main"), "nothing left to ask on Kite's page")
    pg.close()

    # phone: the same ask, one tap from the card
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    up = ph.locator("#open-positions [data-upload-tradebook]")
    check(up.count() == 2, f"[phone] both ask for the tradebook ({up.count()})")
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0, f"[phone] no sideways scroll ({w}px)")
    up.first.click(); ph.wait_for_timeout(500)
    check(ph.locator("[data-missed-ask]").count() == 1, "[phone] the tap opens Import with the ask")
    ph.close()
    b.close()
finish(errs)
