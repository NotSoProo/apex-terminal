"""Kite's own book (#77): the strip (Capital · Room · At risk · Today, one line, phone and desktop, capital remembered on
the device), the top card's time-weighted return, charges breakdown and money in and out, the funds statement in the
month close (each line once, hand entries matched, lines not sorted asked, the MTF loan ledger left out), setting the
month's trading capital (the sheet, Use, the bell), Accounts' trading capital row, and Personal's prop-only money card.
Made-up lines in Console's real layout; no real amounts."""
import re
import datetime as dt
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, nsf, ready, reset, tmp_path

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
TODAY = dt.datetime.now(IST).date()
M0 = TODAY.replace(day=1)
LM_END = M0 - dt.timedelta(days=1)            # last month: the one to close
LM = LM_END.replace(day=1)
d = lambda n: (LM + dt.timedelta(days=n)).isoformat()   # a day in last month
LMK = LM.isoformat()[:7]

# Made up: ₹10L to start; a crude trade either side of a ₹50K deposit typed by hand
T = lambda i, day, exit_: {"id": i, "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX", "stockName": "CRUDEOIL26FUT",
                           "entry": "6000", "exitPrice": exit_, "qty": "1", "multiplier": 100, "date": day, "exitDate": day, "segment": "COM", "exactCharges": {"total": 0}}
TRADES = [T("a", d(2), "6100"), T("b", d(12), "6050")]
FILLS = [{"key": "f1", "source": "kite", "sym": "CRUDEOIL26FUT", "exchange": "MCX", "side": "buy", "qty": 100, "price": 6000, "date": d(2)}]
SETTINGS = {"totalCapital": 1000000, "ledger": {"h1": {"type": "deposit", "date": d(5), "amount": 50000, "account": "Kite"}}}

HEAD = "particulars,posting_date,cost_center,voucher_type,debit,credit,net_balance"
# Console's statement: one ledger for equity and commodity, margin blocked and given back, and the MTF loan ledger apart
STATEMENT = "\n".join([HEAD, "Opening Balance,,,,,,1000000.000000",
    f"Funds added using payment gateway from AAR000 with reference number 111,{d(4)},NSE-EQ - Z,Bank Receipts,0.000000,50000.000000,1050000.000000",  # the hand entry, a day off
    f"Being payment gateway charges debited for AAR000,{d(4)},NSE-EQ - Z,Journal Entry,11.800000,0.000000,1049988.200000",
    f"Net obligation for MCX Commodity F&O,{d(3)},MCX-F&O - Z,Book Voucher,0.000000,10000.000000,1059988.200000",
    f"Span margin blocked for MCX F&O,{d(3)},MCX-F&O - Z,Delivery Voucher,20000.000000,0.000000,1039988.200000",
    f"Span margin reversed for MCX F&O,{d(4)},MCX-F&O - Z,Delivery Voucher,0.000000,20000.000000,1059988.200000",
    f"AMC for Demat Account for 01-04-2026 to 30-06-2026,{d(8)},NSE-EQ - Z,Journal Entry,88.500000,0.000000,1059899.700000",
    f"Net obligation for MCX Commodity F&O,{d(13)},MCX-F&O - Z,Book Voucher,0.000000,5000.000000,1064899.700000",
    f"Funds added using payment gateway from AAR000 with reference number 222,{d(15)},NSE-EQ - Z,Bank Receipts,0.000000,25000.000000,1089899.700000",  # not typed: to sort
    f"Interest for MTF funded value on {d(16)},{d(16)},NSE-EQ - Z,Journal Entry,40.000000,0.000000,1089859.700000",
    f"Something Zerodha renamed,{d(17)},NSE-EQ - Z,Journal Entry,10.000000,0.000000,1089849.700000",
    "Closing Balance,,,,,,1089849.700000"])
MTF = "\n".join([HEAD, "Opening Balance,,,,,,0", f"Initial margin received for MTF,{d(6)},MTF-EQ - Z,Book Voucher,0,40000,40000", "Closing Balance,,,,,,40000"])

def seed(pg, settings=SETTINGS, trades=TRADES):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, f, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_fills', JSON.stringify(f)); localStorage.setItem('nsf_world', JSON.stringify('personal')); eval(n); }""", [trades, settings, FILLS, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(600)

txt = lambda loc: loc.inner_text().strip() if loc.count() else ""

with sync_playwright() as p:
    b = launch(p); errs = []
    stmt, mtf = tmp_path("statement.csv"), tmp_path("mtf.csv")
    open(stmt, "w").write(STATEMENT); open(mtf, "w").write(MTF)

    # ── The strip, desktop ──
    pg = b.new_page(viewport={"width": 1440, "height": 1000})
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav = lambda name: pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + name)).first.click()
    strip = pg.locator("header [data-risk='strip']")
    check(strip.count() == 1, "desktop: the strip under the header")
    order = strip.evaluate("e => [...e.children].map(c => c.matches('[data-strip-capital]') ? 'Capital' : c.matches('[data-strip-room]') ? 'Room' : c.matches('[data-strip-risk]') ? 'At risk' : c.matches('[data-strip-day]') ? 'Today' : '?')")
    check(order == ["Capital", "Room", "At risk", "Today"], f"in Atul's order: Capital · Room · At risk · Today ({order})")
    check(pg.locator("nav.sidebar .cap-toggle").count() == 0, "the sidebar's own capital eye is gone: capital lives in the strip")
    cap = strip.locator("[data-strip-capital]")
    check("•••" in txt(cap) and cap.get_attribute("data-shown") == "no", f"capital hidden to start ({txt(cap)!r})")
    cap.click(); pg.wait_for_timeout(200)
    check(re.search(r"₹[\d.]+L", txt(cap)) is not None and cap.get_attribute("data-shown") == "yes", f"tap: shown ({txt(cap)!r})")
    pg.reload(); ready(pg); pg.wait_for_timeout(400)
    check(pg.locator("[data-strip-capital]").get_attribute("data-shown") == "yes", "remembered on this device after a reload")
    pg.locator("[data-strip-capital]").click(); pg.wait_for_timeout(200)
    check(pg.evaluate("JSON.parse(localStorage.getItem('nsf_cap_shown'))") is False, "hidden again, and that's remembered too")

    # ── The top card: TWR, charges, money in and out; no "Matches Kite" ──
    nav("Dashboard"); pg.wait_for_timeout(300)
    pg.get_by_role("group", name="Period").get_by_role("button", name="All").click(); pg.wait_for_timeout(400)
    hero = pg.locator(".hero")
    check(pg.locator("[data-hero-return]").count() == 0, "capital hidden: no % beside rupees (ST4)")
    check("Matches Kite" not in txt(hero) and pg.locator("[data-kite-check]").count() == 0, "no green Matches Kite on the card")
    pg.locator("[data-strip-capital]").click(); pg.wait_for_timeout(300)
    ret = pg.locator("[data-hero-return]")
    check(ret.count() == 1 and ret.get_attribute("data-hero-return") == "twr", "capital shown: the return, time-weighted")
    # +₹10K on ₹10L, then +₹5K on ₹10.6L (the ₹50K deposit in between): about 1.47%, never 15K/10.5L
    twr = float(re.sub(r"[^\d.]", "", txt(ret)))
    check(1.40 < twr < 1.55, f"TWR across the deposit ({txt(ret)})")
    flows = pg.locator("[data-hero-flows]")
    check(flows.count() == 1 and "Deposits" in txt(flows) and "Withdrawals" not in txt(flows), f"money in: one line ({txt(flows)!r})")
    flows.click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-flows-sheet] [data-flow=deposit]").count() == 1, "tap: the entries")
    axe(pg, "money in and out sheet"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pg.locator("[data-hero-charges]").click(); pg.wait_for_timeout(300)
    sh = pg.locator("[data-charges-sheet]")
    check(sh.count() == 1 and "trade charges" in txt(sh).lower() and "account charges" in txt(sh).lower(), "Charges & taxes ›: trade charges and account charges")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── The month close: the funds statement ──
    nav("Import"); pg.wait_for_timeout(400)
    st = pg.locator("[data-statement]")
    check(st.count() == 1 and "Funds → Statement" in txt(pg.locator("[data-statement-what]")), "the month close asks for the funds statement too")
    check("1 Apr" in txt(pg.locator("[data-statement-what]")), "the first one reaches back to the FY's start")
    pg.locator("[data-statement-files]").set_input_files([stmt, mtf]); pg.wait_for_timeout(700)
    res = txt(pg.locator("[data-statement-result]"))
    check("1 matched to your own entries" in res and "1 to sort" in res, f"the hand deposit matched, one line to sort ({res!r})")
    L = lambda: nsf(pg, "settings")["ledger"]
    led = L()
    deps = [e for e in led.values() if e["type"] == "deposit"]
    check(len(deps) == 2 and led["h1"].get("stmt"), "the hand deposit matched, not doubled")
    check(not any(e["type"] == "investment" for e in led.values()), "the MTF loan ledger: nothing from it")
    check(sum(1 for e in led.values() if e["type"] == "charge") == 3, "the gateway fee, the AMC and the MTF interest: charges")
    check(nsf(pg, "settings").get("kiteCash", {}).get(LMK, {}).get("KITE") == 1089849.7, "the month's closing balance kept (margin given back by then)")
    pg.locator("[data-statement-files]").set_input_files([stmt]); pg.wait_for_timeout(500)
    check("already here" in txt(pg.locator("[data-statement-result]")) and len(L()) == len(led), "uploaded again: nothing new")
    short = pg.locator("[data-statement-short]")
    check(short.count() == 1 and short.get_attribute("data-statement-short") == d(17), "its lines stop before the month's end: asked, not assumed")
    short.get_by_role("button", name=re.compile("^Yes")).click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-statement-through]").count() == 1 and nsf(pg, "settings")["kiteStatementThrough"] == LM_END.isoformat(), "✓ through the month's end")
    # what Kite held when the statement starts: offered once as the capital from that month's 1st
    off = pg.locator("[data-opening-offer]")
    first = nsf(pg, "settings")["kiteOpening"]["first"]
    # a Kite trade closed before the statement's first line that month: the statement may start after it, so from that line's day
    check(off.count() == 1 and off.get_attribute("data-opening-offer") == first and first > LM.isoformat() and "₹10.00L" in txt(off), f"the opening balance offered from its first line, {first} ({txt(off)[:80]!r})")
    off.locator("[data-opening-no]").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-opening-offer]").count() == 0 and nsf(pg, "settings")["kiteOpening"].get("declined") == first, "No: not asked again for this statement")
    # what NSF² won't guess
    ns = pg.locator("[data-not-sorted]")
    check(ns.get_attribute("data-not-sorted") == "1", "statement money is trading by default: only the renamed line to sort")
    check(all(e.get("book") == "trading" for e in L().values() if e["type"] == "deposit" and e.get("src") == "statement"), "the deposit nobody typed: trading")
    odd = pg.locator("[data-sort-line]").filter(has_text="renamed")
    odd.get_by_role("button", name="Trading charge").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-not-sorted]").count() == 0, "nothing left to sort")
    axe(pg, "month close with the funds statement")
    # that ₹25K was for investing: one tap in Accounts & capital
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(500)
    row = pg.get_by_role("dialog").locator(".list-row").filter(has_text="reference number 222")
    row.locator("[data-book-toggle]").click(); pg.wait_for_timeout(300)
    inv = [e for e in L().values() if e.get("book") == "investing"]
    check(len(inv) == 1 and inv[0]["amount"] == 25000 and row.locator("[data-book-toggle]").get_attribute("data-book-toggle") == "investing", "marked investing")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    nav("Import"); pg.wait_for_timeout(400)

    # ── Setting next month's trading capital at the end of the close ──
    panel = pg.locator("[data-statement] [data-capital-panel]")
    check(panel.count() == 1 and "Kite total" in txt(panel) and "money for investing" in txt(panel), f"the step at the end of the close ({txt(panel)[:90]!r})")
    check(pg.locator("[data-capital-diff]").count() == 1 and "NSF² has" in txt(panel), "with what NSF² has and the difference")
    keep, use = panel.locator("[data-capital-keep]"), panel.locator("[data-capital-use]")
    check(panel.get_attribute("data-capital-lead") == "kite" and "v-primary" in (use.get_attribute("class") or "") and "v-primary" not in (keep.get_attribute("class") or ""),
          f"the first time (no capital set before, never checked against Kite): Kite's figure leads ({txt(use)!r} / {txt(keep)!r})")
    z = int(panel.get_attribute("data-capital-panel"))
    check(z == round(1089849.7 - 25000 + 40), f"Kite's cash less investing money (its MTF interest paid from it): {z}")
    pg.locator("[data-capital-use]").click(); pg.wait_for_timeout(400)
    sets = [e for e in L().values() if e["type"] == "capital-set"]
    check(len(sets) == 1 and sets[0]["date"] == M0.isoformat() and sets[0]["amount"] == z, f"set from the 1st ({sets})")
    check(pg.locator("[data-capital-set]").count() == 1, "✓ set")

    # ── Accounts & capital: the trading capital row ──
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(500)
    row = pg.locator("[data-trading-capital]")
    check(row.get_attribute("data-trading-capital") == M0.isoformat(), "Accounts: trading capital, set from the 1st")
    row.locator("[data-recalculate]").click(); pg.wait_for_timeout(400)
    dlg = pg.get_by_role("dialog", name=re.compile("Recalculate"))
    check(dlg.count() == 1 and dlg.locator("[data-capital-panel]").count() == 1, "Recalculate from Kite: the same sheet")
    axe(pg, "the capital sheet")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── The bell: this month's capital set, so it's not asked ──
    pg.locator("header").get_by_role("button", name=re.compile("Notifications")).click(); pg.wait_for_timeout(300)
    check("trading capital" not in txt(pg.get_by_role("dialog")), "capital set this month: the bell doesn't ask")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pg.close()

    # ── A fresh month: the bell asks, the sheet sets it ──
    pg = b.new_page(viewport={"width": 1440, "height": 1000})
    pg.on("pageerror", lambda e: errs.append(str(e)))
    live = {"syncedAt": int(dt.datetime.now().timestamp() * 1000), "margins": {"cash": 1080000}, "positions": [], "holdings": []}
    seed(pg, settings={**SETTINGS, "ledger": {**SETTINGS["ledger"], "c0": {"type": "capital-set", "account": "Kite", "date": LM.isoformat(), "amount": 1000000}}})
    pg.evaluate("l => localStorage.setItem('nsf_kite_live', JSON.stringify(l))", live); pg.reload(); ready(pg); pg.wait_for_timeout(500)
    pg.locator("header").get_by_role("button", name=re.compile("Notifications")).click(); pg.wait_for_timeout(300)
    ask = pg.get_by_role("dialog").get_by_text(re.compile("Set .*'s trading capital"))
    check(ask.count() == 1, "set last month: from the 1st the bell asks for this month's")
    pg.get_by_role("dialog").locator("button", has_text="Set").first.click(); pg.wait_for_timeout(400)
    sheet = pg.get_by_role("dialog", name=re.compile("Trading capital for"))
    check(sheet.count() == 1 and "Kite sync" in txt(sheet), "the sheet works from the sync alone")
    sp = sheet.locator("[data-capital-panel]")
    check(sp.get_attribute("data-capital-lead") == "nsf" and "v-primary" in (sheet.locator("[data-capital-keep]").get_attribute("class") or "")
          and "Use Kite's" in txt(sheet.locator("[data-capital-use]")) and "Since the" in txt(sp), f"a capital set last month: NSF²'s figure leads, Kite's the check ({txt(sp)[:100]!r})")
    sheet.locator("[data-capital-other]").click(); sheet.get_by_label("Trading capital").fill("900000"); sheet.get_by_role("button", name="Set", exact=True).click(); pg.wait_for_timeout(400)
    sets = [e for e in nsf(pg, "settings")["ledger"].values() if e["type"] == "capital-set"]
    sets = [e for e in sets if e["date"] == M0.isoformat()]
    check(len(sets) == 1 and sets[0]["amount"] == 900000, "Other…: your own figure, from the 1st")
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(500)
    pg.locator("[data-recalculate]").click(); pg.wait_for_timeout(400)
    rp = pg.get_by_role("dialog", name=re.compile("Recalculate")).locator("[data-capital-panel]")
    check(rp.get_attribute("data-capital-lead") == "kite" and "v-primary" in (rp.locator("[data-capital-use]").get_attribute("class") or ""),
          f"Recalculate (asked because it's off from Kite): Kite's figure leads ({rp.get_attribute('data-capital-lead')!r})")
    pg.close()

    # ── Personal's money card: the prop line only ──
    pg = b.new_page(viewport={"width": 1440, "height": 1000})
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg, settings={**SETTINGS, "accounts": {"FP1": {"name": "FP 100K", "kind": "prop", "cur": "$", "size": 100000, "split": 80, "firm": "FundingPips", "phase": "funded"}},
                       "ledger": {**SETTINGS["ledger"], "p1": {"type": "payout", "date": d(9), "amount": 80000, "account": "FP1"}}})
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Dashboard")).first.click(); pg.wait_for_timeout(300)
    pg.get_by_role("group", name="Period").get_by_role("button", name="All").click(); pg.wait_for_timeout(400)
    mc = pg.locator("section", has=pg.get_by_role("heading", name="Prop money"))
    check(mc.count() >= 1 and "Trading · your own accounts" not in txt(pg.locator("main")), "Personal: the money card is the prop line only")
    pg.close()

    # ── Phone: one line at 390px, never wrapping or scrolling sideways ──
    for w in (390, 360):
        ph = b.new_page(viewport={"width": w, "height": 844}, is_mobile=True, has_touch=True)
        ph.on("pageerror", lambda e: errs.append(str(e)))
        seed(ph, trades=TRADES + [{**TRADES[0], "id": "td", "date": TODAY.isoformat(), "exitDate": TODAY.isoformat(), "exitPrice": "6123"},
                                  {"id": "o", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Open", "market": "MCX", "stockName": "SILVER26FUT", "entry": "90000", "stopLoss": "89456", "qty": "1", "multiplier": 30, "date": TODAY.isoformat()},
                                  {"id": "o2", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Open", "market": "MCX", "stockName": "GOLD26FUT", "entry": "90000", "qty": "1", "multiplier": 1, "date": TODAY.isoformat()}])
        ph.locator("[data-strip-capital]").click(); ph.wait_for_timeout(200)
        s = ph.locator("[data-risk='strip']")
        mids = s.evaluate("e => [...e.children].map(c => { const r = c.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })")
        over = s.evaluate("e => e.scrollWidth - e.clientWidth")
        check(max(mids) - min(mids) <= 3 and over <= 0, f"[{w}px] one line, nothing cut off ({mids}, {over}px over)")
        check(ph.evaluate("document.documentElement.scrollWidth - window.innerWidth") <= 0, f"[{w}px] no sideways scroll")
        if w == 390: axe(ph, "[phone] the strip")
        ph.locator("[data-strip-day]").click(); ph.wait_for_timeout(400)
        check(ph.get_by_role("group", name="Period").get_by_role("button", name="Today").get_attribute("aria-pressed") == "true", f"[{w}px] Today opens today")
        ph.close()

    b.close()
    finish(errs)
