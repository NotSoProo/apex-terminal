"""The tradebook as the final word: closing last month with Kite in Review → Month's tradebook row (#84 6; the deleted
real fills offered back, a phantom found and removed, a typed exit replaced by the real one, month-end positions against
Kite's next open, then "matches Kite"), and the one question where Kite's record fits two stories. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, tmp_path, go, tab, book_view

T = dt.date.today()
def month_shift(d, k):
    m = d.month - 1 + k
    return dt.date(d.year + m // 12, m % 12 + 1, 1)
LM = month_shift(T, -1)                     # last month: the one to close
PM = month_shift(T, -2)                     # the month before: the question
END = month_shift(T, 0) - dt.timedelta(days=1)
LMK, LMN, LMS = LM.strftime("%Y-%m"), LM.strftime("%B"), LM.strftime("%b")
d = lambda m, day: m.replace(day=day).isoformat()
CRUDE, CRUDE2, GOLD, SILVER, OPT, CR3 = "CRUDEOIL27DECFUT", "CRUDEOIL27NOVFUT", "GOLDM27DECFUT", "SILVERM27DECFUT", "NIFTY27DEC26000PE", "COPPER27DECFUT"
def fill(k, sym, side, qty, price, date, time_="11:00", ex="MCX", **x):
    return {"key": f"kite:{ex}:{k}", "source": "kite", "sym": sym, "side": side, "qty": qty, "price": price, "date": date, "time": time_,
            "ts": f"{date}T{time_}:00", "orderId": k, "exchange": ex, "segment": "COM" if ex == "MCX" else "FO", "via": "sync", **x}
def carry(sym, side, qty, price, date, ex="MCX"):
    k = f"carry:{ex}:{sym}:{date}"
    return {"key": k, "source": "kite_carry", "sym": sym, "side": side, "qty": qty, "price": price, "date": date, "time": "00:00",
            "ts": f"{date}T00:00:00", "orderId": k, "exchange": ex, "segment": "COM" if ex == "MCX" else "FO"}
TYPED = {**fill("x", CRUDE2, "sell", 500, 5900, d(LM, 12), "15:30"), "key": f"settle:MCX:{CRUDE2}:{d(LM, 12)}:500", "via": "settlement"}
SILVER_KEYS = ["kite:MCX:s1", "kite:MCX:s2"]
FILLS = [
    fill("c1", CRUDE, "buy", 1000, 5800, d(LM, 5)), fill("c2", CRUDE, "sell", 1000, 5900, d(LM, 7)),
    fill("c3", CRUDE2, "buy", 500, 5800, d(LM, 10)), TYPED,                                       # closed by hand, guessed at 5,900
    fill("g1", GOLD, "buy", 50, 140000, d(LM, 15)), fill("g2", GOLD, "sell", 50, 141000, d(LM, 16)),  # a phantom: Kite has no such trade
    fill("s1", SILVER, "sell", 25, 187000, d(LM, 20)), fill("s2", SILVER, "buy", 25, 186000, d(LM, 21)),  # real, but deleted
    fill("o1", OPT, "buy", 455, 835, END.isoformat(), "14:00", ex="NFO"),                          # held over the month's end
    *[carry(OPT, "buy", 455, 835, (END + dt.timedelta(days=i)).isoformat(), "NFO") for i in range(1, 6)],
    # the month before: a full close typed, then Kite carried 500 at another price, with nothing between
    fill("q1", CR3, "buy", 1000, 800, d(PM, 3)), {**fill("y", CR3, "sell", 1000, 820, d(PM, 4), "15:30"), "key": f"settle:MCX:{CR3}:{d(PM, 4)}:1000", "via": "settlement"},
    carry(CR3, "buy", 500, 805, d(PM, 6)), *[carry(CR3, "buy", 500, 805, (END + dt.timedelta(days=i)).isoformat()) for i in range(1, 6)],  # still held
]
H = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date"
row = lambda sym, date, ex, seg, side, q, p, tid, exp: f"{sym},,{date},{ex},{seg},,{side},false,{q},{p},{tid},o{tid},{date}T11:00:00,{exp}"
def csv(name, rows):
    path = tmp_path(name); open(path, "w").write(H + "\n" + "\n".join(rows) + "\n"); return path

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([f, ig, nudges]) => { localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_trades', '[]'); localStorage.setItem('nsf_ignored', JSON.stringify(ig));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000 })); localStorage.setItem('nsf_world', JSON.stringify('personal')); eval(nudges); }""", [FILLS, SILVER_KEYS, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(900)
    tab(pg, "Kite")  # Kite's page: its open positions and questions (#84 4b; Today has none of its own, 4d)
data = lambda pg, k: pg.evaluate(f"window.__nsf.data().{k}")
main = lambda pg: re.sub(r"\s+", " ", pg.inner_text("main"))

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    pg.locator("header").get_by_role("button", name=re.compile("^Notifications")).click(); pg.wait_for_timeout(300)
    m = re.sub(r"\s+", " ", pg.get_by_role("dialog", name="Notifications").inner_text())
    check(re.search(rf"Close {LMN}: \d of \d books done", m) is not None, f"the bell: close {LMN} (#84 6: every book's close)")
    check("1 question about Kite trades" in m, "the bell: the one question")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(250)
    check(pg.locator("[data-kite-check]").count() == 0, "#77: the card doesn't say it; a month not yet checked is in the bell")
    # the question, answered: a new position opened on a missed day
    q = pg.locator("[data-kite-questions]")
    check("Kite still held 500" in q.inner_text() and "typed 1,000 closed" in q.inner_text(), "the question says what Kite held and what was typed")
    q.get_by_role("button", name="A new one I opened").click(); pg.wait_for_timeout(500)
    check(pg.locator("[data-kite-questions]").count() == 0, "answered: the question goes")
    cr3 = sorted([t for t in data(pg, "trades") if t["stockName"] == CR3], key=lambda t: t["date"])
    check([(t["status"], t["qty"], bool(t.get("carriedIn"))) for t in cr3] == [("Closed", "1000", False), ("Open", "500", True)], f"…and the journal follows it ({[(t['status'], t['qty']) for t in cr3]})")
    # typed exits are marked on the Trades page until a tradebook covers them
    go(pg, "Trades"); pg.wait_for_timeout(500)
    pg.get_by_role("button", name=re.compile("^All$")).first.click() if pg.get_by_role("button", name=re.compile("^All$")).count() else None
    check(pg.get_by_text("Typed exit", exact=True).count() >= 1, "a typed exit is marked as typed")
    # close the month from the bell (#77: not from the card), in Review → Month (#84 6): the tradebook row, opened
    pg.locator("header").get_by_role("button", name=re.compile("^Notifications")).click(); pg.wait_for_timeout(300)
    pg.get_by_role("dialog").locator(".need-row").filter(has_text=f"Close {LMN}").first.click(); pg.wait_for_timeout(600)
    check(pg.locator(f"[data-review-month='{LMK}']").count() == 1 and pg.locator("[data-close='kite-tradebook']").get_attribute("data-done") == "no", "the bell opens Review → Month on its close")
    pg.locator("[data-close='kite-tradebook'] button.bk-row").click(); pg.wait_for_timeout(400)
    card = pg.locator(f"[data-close-panel='kite-tradebook']")
    check(card.locator(f"[data-tradebook-close='{LMK}']").count() == 1, "…its tradebook row opens the check")
    what = card.locator("[data-month-what]").inner_text()
    check("Commodity" in what and "F&O" in what and "1 " in what, f"…saying which tradebooks, for which days ({what})")
    axe(pg, "month close")
    exp = "2027-12-17"
    com = csv("com.csv", [row(CRUDE, d(LM, 5), "MCX", "COM", "buy", 1000, 5800, "c1", exp), row(CRUDE, d(LM, 7), "MCX", "COM", "sell", 1000, 5900, "c2", exp),
                          row(CRUDE2, d(LM, 10), "MCX", "COM", "buy", 500, 5800, "c3", "2027-11-19"), row(CRUDE2, d(LM, 12), "MCX", "COM", "sell", 500, 5850, "c4", "2027-11-19"),
                          row(SILVER, d(LM, 20), "MCX", "COM", "sell", 25, 187000, "s1", exp), row(SILVER, d(LM, 21), "MCX", "COM", "buy", 25, 186000, "s2", exp)])
    fo = csv("fo.csv", [row(OPT, END.isoformat(), "NFO", "FO", "buy", 455, 835, "o1", "2027-12-30")])
    card.locator("[data-month-files]").set_input_files([com, fo]); pg.wait_for_timeout(900)
    # neither file's trades reach the month's first and last day: each is asked, never assumed
    check(card.locator("[data-month-partial]").count() == 2 and "Still needed" in card.inner_text(), "files that don't reach the month's ends are asked about")
    for _ in range(2):
        card.locator("[data-month-partial]").first.get_by_role("button", name=re.compile("^Yes, all of")).click(); pg.wait_for_timeout(300)
    check("Still needed" not in card.inner_text(), "confirmed: the month is covered")
    res = card.locator("[data-month-result]")
    check(res.get_attribute("data-month-result") == "issues", "two things to fix")
    check(card.locator("[data-month-issue='deleted']").count() == 1 and "2 real fills you deleted" in card.inner_text(), "the deleted real fills, found")
    check(card.locator("[data-month-issue='extra']").count() == 1 and "2 fills here aren't in Kite's tradebook" in card.inner_text(), "the phantom, found")
    card.locator("[data-month-issue='deleted']").get_by_role("button", name="Restore").click(); pg.wait_for_timeout(500)
    card.locator("[data-month-issue='extra']").get_by_role("button", name=re.compile("^Remove")).click(); pg.wait_for_timeout(700)
    check(card.locator("[data-month-result]").get_attribute("data-month-result") == "ok", "then it matches Kite")
    check("1 typed exit replaced by the real ones" in card.inner_text(), "…with the typed exit replaced")
    pg.wait_for_timeout(300)
    st = data(pg, "settings").get("kiteMonths", {}).get(LMK, {})
    check(st.get("ok") is True, f"{LMN} saved as verified")
    # an unfinished re-check (one file of two, not yet confirmed) doesn't take the month back
    card.locator("[data-month-files]").set_input_files([com]); pg.wait_for_timeout(700)
    check(data(pg, "settings").get("kiteMonths", {}).get(LMK, {}).get("ok") is True, "re-dropping one file leaves the month verified")
    c2 = [t for t in data(pg, "trades") if t["stockName"] == CRUDE2]
    check(len(c2) == 1 and c2[0]["exitPrice"] == "5850" and c2[0]["exitDate"] == d(LM, 12), "the real exit, not the typed guess")
    ig = data(pg, "ignored")
    check(all(k not in ig for k in SILVER_KEYS) and "kite:MCX:g1" in ig, "restored and removed (both undoable)")
    check(pg.locator("[data-close='kite-tradebook']").get_attribute("data-done") == "yes", "the row reads done")
    tab(pg, "Kite"); book_view(pg, "Dashboard"); pg.wait_for_timeout(500)
    check(pg.locator("[data-kite-check]").count() == 0 and "Matches Kite" not in main(pg), "#77: no green Matches Kite on the card")
    check(f"Close {LMN}" not in main(pg), "nothing left to close on Kite's page")
    pg.close()

    # phone: the card fits
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    ph.evaluate("window.scrollTo(0, 0)")
    ph.locator("header").get_by_role("button", name=re.compile("^Notifications")).click(); ph.wait_for_timeout(300)
    ph.get_by_role("dialog").locator(".need-row").filter(has_text=f"Close {LMN}").first.click(); ph.wait_for_timeout(600)
    ph.locator("[data-close='kite-tradebook'] button.bk-row").click(); ph.wait_for_timeout(400)
    check(ph.locator(f"[data-close-panel='kite-tradebook'] [data-tradebook-close='{LMK}']").count() == 1, "[phone] the bell opens the month's close")
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0, f"[phone] no sideways scroll ({w}px)")
    ph.close()
    b.close()
finish(errs)
