"""FundedNext funded accounts settle by cycle (#78): across a cycle's end the cockpit shows the account back at its size,
this cycle's profit and when it ends, and asks for the ₹ once the settlement is in (the prompt and the bell); "Payout
received" saves the rupees without moving the balance, and on a FundingPips account its $ leaves the account as before.
A cycle not in profit runs on. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
TODAY = dt.datetime.now(IST).date()
D0 = TODAY - dt.timedelta(days=25)          # the first funded trade: cycle 1 is D0 … D0+20 (21 days), settled since
day = lambda n: (D0 + dt.timedelta(days=n)).isoformat()
fmt = lambda d: f"{int(d[8:10])} {dt.date.fromisoformat(d).strftime('%b')}"

def T(i, acct, n, pnl):
    d = day(n)
    return {"id": i, "source": "manual", "platform": acct, "cur": "$", "market": "XAUUSD", "stockName": "XAUUSD", "direction": "Long", "status": "Closed",
            "entry": "2600", "exitPrice": "2601", "qty": "1", "multiplier": 100, "pnl": pnl, "commission": 0, "swap": 0,
            "date": d, "exitDate": d, "srvOpen": f"{d} 10:00:00", "srvClose": f"{d} 11:00:00"}

ACCTS = {
    "FN": {"name": "FN 100K", "kind": "prop", "cur": "$", "firm": "FundedNext", "program": "fn-2step", "phase": "funded", "size": 100000, "tz": "ny", "split": 80, "start": day(0), "status": "active"},
    "FNL": {"name": "FN Loss", "kind": "prop", "cur": "$", "firm": "FundedNext", "program": "fn-2step", "phase": "funded", "size": 100000, "tz": "ny", "split": 80, "start": day(0), "status": "active"},
    "FP": {"name": "FP 100K", "kind": "prop", "cur": "$", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "tz": "ny", "split": 80, "start": day(0), "status": "active"},
}
TRADES = [T("a", "FN", 0, 1500), T("b", "FN", 10, 700), T("c", "FN", 22, 300),   # cycle 1: +$2,200, settled; cycle 2: +$300
          T("l", "FNL", 0, -800),                                                  # cycle 1 down: runs on
          T("p", "FP", 0, 2000)]

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('prop')); }""", [TRADES, {"totalCapital": 1000000, "reviewSince": "2000-01-01", "accounts": ACCTS,
        # FundingPips: a payout an MT5 report brought in two days ago, waiting for its ₹
        "ledger": {"l_mt5_9_1": {"type": "payout", "account": "FP", "date": day(23), "amount": 0, "usd": 2000, "note": "From the MT5 report"}}}])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""
def chip(pg, name): pg.locator('[aria-label="Account filter"]').get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(500)
def ledger(pg): return list((nsf(pg, "settings").get("ledger") or {}).values())

with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1100}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── Across the cycle's end: settled, back at the size ──
    chip(pg, "FN 100K")
    cp = pg.locator(".cockpit")
    row = cp.locator('[data-row="payout"]')
    check(row.get_attribute("data-cycle-end") == day(34), f"cycle 2 runs {day(21)} – {day(34)} (14 days) ({row.get_attribute('data-cycle-end')})")
    t = txt(row)
    check("Profit this cycle" in t and "$300" in t and f"cycle ends {fmt(day(34))}" in t and "resets the account to $100" in t, f"this cycle's profit and its end ({t[:160]!r})")
    alert = cp.get_by_text(re.compile("Cycle settled on"))
    check(alert.count() == 1 and fmt(day(20)) in txt(cp) and "$2.2K" in txt(cp), f"the settlement: {fmt(day(20))}, $2,200 ({txt(cp)[:200]!r})")
    mx = txt(cp.locator('[data-row="max"]'))
    check("$10.3K" in mx and "$90" in mx, f"max loss: $10,300 of room from the reset balance to the $90K line ({mx[:100]!r})")
    axe(pg, "a FundedNext cockpit after a settlement")
    # the bell asks for the ₹
    pg.get_by_role("button", name=re.compile("^Notifications")).first.click(); pg.wait_for_timeout(300)
    bell = pg.get_by_role("dialog")
    check(bell.get_by_text(re.compile("FN 100K cycle settled: add the ₹")).count() == 1, "the bell: add the ₹ when it reaches your bank")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── Payout received: the rupees, never the balance ──
    cp.locator("[data-awaiting]").click(); pg.wait_for_timeout(200)
    form = cp.locator("[data-payout-form]")
    check(form.count() == 1 and "Your share ($, after the split)" in txt(form) and f"settled on {fmt(day(20))}" in txt(form), "the form: ₹ received, your share's $ optional, for that cycle")
    form.locator("[data-payout-save]").click(); pg.wait_for_timeout(200)
    check(form.get_by_role("alert").count() == 1, "₹ is needed")
    form.get_by_label("Received (₹)").fill("160000"); form.get_by_label(re.compile("Your share")).fill("1760")
    form.locator("[data-payout-save]").click(); pg.wait_for_timeout(400)
    got = [e for e in ledger(pg) if e.get("account") == "FN" and e.get("type") == "payout"]
    check(len(got) == 1 and got[0]["amount"] == 160000 and got[0]["usd"] == 1760 and got[0].get("received") is True and got[0].get("settles") == day(20), f"saved as received, for that cycle ({got})")
    check(cp.get_by_text(re.compile("Cycle settled on")).count() == 0, "asked once: the prompt goes")
    check("$300" in txt(cp.locator('[data-row="payout"]')), "the balance didn't move: still this cycle's $300")
    pg.get_by_role("button", name=re.compile("^Notifications")).first.click(); pg.wait_for_timeout(300)
    check(pg.get_by_role("dialog").get_by_text(re.compile("FN 100K cycle settled")).count() == 0, "nor the bell")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── A cycle not in profit runs on ──
    chip(pg, "FN Loss")
    lrow = pg.locator('.cockpit [data-row="payout"]')
    check(lrow.get_attribute("data-cycle-end") == day(41) and "extended" in txt(lrow), f"down at its end: 21 more days, to {day(41)} ({txt(lrow)[:140]!r})")
    check(pg.locator(".cockpit").get_by_text(re.compile("Cycle settled on")).count() == 0, "nothing settled")

    # ── FundingPips: the ₹ goes on the MT5 report's payout, never a second one ──
    chip(pg, "FP 100K")
    fp = pg.locator(".cockpit")
    check(fp.locator('[data-row="payout"]').get_attribute("data-cycle-end") is None, "no cycle on FundingPips")
    fp.locator("[data-payout-received]").click(); pg.wait_for_timeout(200)
    f2 = fp.locator("[data-payout-form]")
    check("Taken out of the account ($)" in txt(f2), "its $ is what left the account")
    f2.get_by_label("Received (₹)").fill("150000"); f2.get_by_label(re.compile("Taken out of the account")).fill("2000")
    f2.locator("[data-payout-save]").click(); pg.wait_for_timeout(400)
    raw = nsf(pg, "settings").get("ledger") or {}
    fpe = [(k, e) for k, e in raw.items() if e.get("account") == "FP" and e.get("type") == "payout"]
    check(len(fpe) == 1 and fpe[0][0] == "l_mt5_9_1" and fpe[0][1]["amount"] == 150000 and not fpe[0][1].get("received"), f"the rupees went on the report's payout ({fpe})")
    check(re.search(r"\$0\b|\$0\.0", txt(fp.locator('[data-row="payout"]'))) is not None, f"its profit left the account ({txt(fp.locator('[data-row=payout]'))[:80]!r})")

    # ── Phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph); chip(ph, "FN 100K")
    w = ph.evaluate("document.documentElement.scrollWidth")
    check(w <= 390, f"no sideways scroll on a phone ({w}px)")
    ph.close()

    pg.close(); b.close()
    finish(errs)
