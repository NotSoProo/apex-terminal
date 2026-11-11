"""Pasting the firm's dashboard into Prop → Import, on a device in India (fixtures made up by make_mt5.py):
FundingPips' table (mt5_paste.txt): the preview, saving, the MT5 report upgrading the pasted trades in place, pasting again.
FundedNext's table (fn_paste.txt, days only) and trade details (fn_details.txt, then fn_phone.txt as the phone copies
them): the account picked by the firm, the details filling in the table's trades, the clock switch, the phone's Net PnL."""
import os, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, FIXTURES, axe, check, finish, launch, nsf, ready, reset

PASTE = open(os.path.join(FIXTURES, "mt5_paste.txt")).read()
FN_TABLE = open(os.path.join(FIXTURES, "fn_paste.txt")).read()
FN_DETAILS = open(os.path.join(FIXTURES, "fn_details.txt")).read()
FN_PHONE = open(os.path.join(FIXTURES, "fn_phone.txt")).read()
FN_PHONE_ROWS = open(os.path.join(FIXTURES, "fn_phone_rows.txt")).read()
REPORT = os.path.join(FIXTURES, "mt5_report.xlsx")
def card(pg, title): return pg.locator("section.nsf-card").filter(has=pg.get_by_role("heading", name=title, exact=True)).first
def trades(pg): return [t for t in nsf(pg, "trades") if t.get("source") != "plan"]

with sync_playwright() as p:
    b = launch(p)
    for label, vp, mob in [("desktop", {"width": 1440, "height": 1000}, False), ("phone", {"width": 390, "height": 844}, True)]:
        ctx = b.new_context(viewport=vp, is_mobile=mob, has_touch=mob, timezone_id="Asia/Kolkata")
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(BASE); reset(pg)
        pg.evaluate("""localStorage.setItem('nsf_settings', JSON.stringify({ accounts: { FundingPips: { name: 'FP 100K', size: 100000, program: 'fp-2step', phase: 'p1', start: '2026-09-01' } } }));
                       localStorage.setItem('nsf_world', JSON.stringify('prop'))""")
        pg.reload(); ready(pg); pg.wait_for_timeout(400)
        if mob:   # no Import tab on a phone (PH2): the + sheet's "Import instead"
            pg.locator("nav.tabbar").get_by_role("button", name="Add a trade").click(); pg.wait_for_timeout(250)
            pg.locator("[data-qa-import]").get_by_role("button", name="Import instead").click()
        else: pg.locator("nav").get_by_role("button", name="Import").first.click()
        pg.wait_for_timeout(300)

        # ── Paste ──
        c = card(pg, "Paste from your firm's dashboard")
        if c.get_by_label("Account", exact=True).count(): c.get_by_label("Account", exact=True).select_option(label="FP 100K")
        c.get_by_label("Trade history").fill(PASTE); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check(re.search(r"Trades\s*7", txt) and "from 9 rows" in txt, f"[{label}] 9 rows become 7 trades")
        check(re.search(r"New\s*7", txt) and "+$6.7K" in txt, f"[{label}] all new, net +$6.7K after commission")
        check("original stops" in txt, f"[{label}] says the report will bring the placed stops")
        if not mob: axe(pg, "paste preview")
        if mob: check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: no sideways scroll with the preview")
        c.get_by_role("button", name=re.compile("^Save 7 trades")).click(); pg.wait_for_timeout(500)
        ts = trades(pg)
        check(len(ts) == 7 and all(t["source"] == "paste" and t["platform"] == "FundingPips" for t in ts), f"[{label}] 7 pasted trades on the account")
        late = next((t for t in ts if t["stockName"] == "XAUUSD" and t["direction"] == "Long" and t["date"] == "2026-09-11"), None)
        check(late and late["entryTime"] == "01:00" and late["srvClose"].startswith("2026-09-10"), f"[{label}] India time kept; the firm's day is the 10th")
        xs = next((t for t in ts if t["stockName"] == "XAUUSD" and t["direction"] == "Short"), None)
        check(xs and xs["exitPrice"] == 2535, f"[{label}] partial close: real average exit, not the last price")

        if not mob:
            # ── Grade one, then the MT5 report upgrades them in place ──
            nz = next(t for t in ts if t["stockName"] == "NZDUSD")
            pg.locator("nav").get_by_role("button", name=re.compile("^Trades")).first.click(); pg.wait_for_timeout(300)
            pg.locator("[data-trade-row]").filter(has_text="NZDUSD").first.locator(".grade-group").get_by_role("button", name="Grade A", exact=True).click(); pg.wait_for_timeout(200)
            row = pg.locator("[data-trade-row]").filter(has_text="NZDUSD").first
            row.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
            check("Pasted from the firm's dashboard" in pg.locator(".trade.open").inner_text(), "the trade says it was pasted")
            pg.locator("nav").get_by_role("button", name="Import").first.click(); pg.wait_for_timeout(300)
            pg.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(REPORT); pg.wait_for_timeout(800)
            prev = card(pg, "Login 9900123")
            check("7 match yours" in prev.inner_text() and re.search(r"New\s*0", prev.inner_text()), "the report recognises the 7 pasted trades")
            prev.get_by_role("button", name="Import", exact=True).click(); pg.wait_for_timeout(600)
            ts = trades(pg)
            nz2 = next((t for t in ts if t["id"] == nz["id"]), None)
            check(len(ts) == 7 and all(t["source"] == "mt5_import" for t in ts), "still 7 trades, all upgraded to the report's")
            check(nz2 and nz2.get("grade") == "A" and nz2["stopLoss"] == 0.599, "grade kept; the placed stop replaced the table's")
            # ── Paste again: nothing new ──
            c = card(pg, "Paste from your firm's dashboard")
            c.get_by_label("Trade history").fill(PASTE); pg.wait_for_timeout(300)
            txt = c.inner_text()
            check("7 from the report" in txt and c.get_by_role("button", name="Nothing new").is_disabled(), "pasting again: all already in from the report")
        ctx.close()
        if errs: finish(errs)

    # ── FundedNext: the table (days only), then two trades' details ──
    for label, vp, mob in [("desktop", {"width": 1440, "height": 1000}, False), ("phone", {"width": 390, "height": 844}, True)]:
        ctx = b.new_context(viewport=vp, is_mobile=mob, has_touch=mob, timezone_id="Asia/Kolkata")
        pg = ctx.new_page(); errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(BASE); reset(pg)
        pg.evaluate("""localStorage.setItem('nsf_settings', JSON.stringify({ accounts: {
                         FundingPips: { name: 'FP 100K', size: 100000, program: 'fp-2step', phase: 'p1', start: '2026-09-01' },
                         FundedNext: { name: 'FN 100K', size: 100000, program: 'fn-2step', phase: 'p1', start: '2026-09-01' } } }));
                       localStorage.setItem('nsf_world', JSON.stringify('prop')); localStorage.setItem('nsf_views', JSON.stringify({ personal: 'All', prop: 'FundingPips' }))""")
        pg.reload(); ready(pg); pg.wait_for_timeout(400)
        if mob:   # no Import tab on a phone (PH2): the + sheet's "Import instead"
            pg.locator("nav.tabbar").get_by_role("button", name="Add a trade").click(); pg.wait_for_timeout(250)
            pg.locator("[data-qa-import]").get_by_role("button", name="Import instead").click()
        else: pg.locator("nav").get_by_role("button", name="Import").first.click()
        pg.wait_for_timeout(300)
        c = card(pg, "Paste from your firm's dashboard")
        c.get_by_label("Trade history").fill(FN_TABLE); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check("Read as FundedNext's trade history, into FN 100K" in txt, f"[{label}] FundedNext's table read, and it goes to the FundedNext account")
        check(c.get_by_label("Account", exact=True).input_value() == "FundedNext", f"[{label}] account switched from FP 100K")
        check(re.search(r"Trades\s*9", txt) and "+$6.7K" in txt and "no times or stops" in txt, f"[{label}] 9 trades on their days, net +$6.7K")
        if mob: check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: no sideways scroll with FundedNext's table")
        c.get_by_role("button", name=re.compile("^Save 9 trades to FN 100K")).click(); pg.wait_for_timeout(500)
        ts = trades(pg)
        check(len(ts) == 9 and all(t["platform"] == "FundedNext" and t["entryTime"] == "" for t in ts), f"[{label}] 9 day-only trades on FN 100K")
        # the details of two of them
        c.get_by_label("Trade history").fill(FN_DETAILS); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check("Read as FundedNext's trade details (2 trades)" in txt and "The times on the page are" in txt, f"[{label}] details read, with the clock switch")
        tbl = lambda: c.locator("table").inner_text()
        check("14:30" in tbl() and "12:00" not in tbl(), f"[{label}] the gold trade closed 12:00 on the firm's clock = 14:30 India time")
        c.get_by_role("button", name="India time").click(); pg.wait_for_timeout(200)
        check("12:00" in tbl() and "14:30" not in tbl(), f"[{label}] the switch reads the page's times as India time")
        c.get_by_role("button", name="The firm's clock").click(); pg.wait_for_timeout(200)
        check(re.search(r"Already in\s*2", c.inner_text()) and "2 updated" in c.inner_text(), f"[{label}] both fill in trades from the table")
        c.get_by_role("button", name=re.compile("^Save 2 trades")).click(); pg.wait_for_timeout(500)
        ts = trades(pg)
        g = next((t for t in ts if t["stockName"] == "XAUUSD" and t["pnl"] == 2000), None)
        check(len(ts) == 9 and g and g["entryTime"] == "12:30" and g.get("tickets") == ["1001"], f"[{label}] still 9 trades; the gold trade got its times and ID")
        # the same details as the phone copies them (labels, then values), two more trades among them
        c.get_by_label("Trade history").fill(FN_PHONE); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check("Read as FundedNext's trade details from the phone (4 trades)" in txt and "The times on the page are" in txt, f"[{label}] the phone's details read, with the clock switch")
        check(re.search(r"Already in\s*4", txt) and "2 updated" in txt, f"[{label}] two already have their times, two get them ({txt[txt.find('Trades'):][:120]!r})")
        check(c.locator("[data-paste-net-off]").count() == 1 and "adds the commission back" in txt, f"[{label}] says the phone's Net PnL is off, and that the net here takes the commission off")
        cad_row = c.locator("tbody tr").filter(has_text="USDCAD").first.inner_text()
        check("8 Sept 12:30" in cad_row and "+$1.9K" in cad_row, f"[{label}] USDCAD closed 10:00 on the firm's clock = 12:30 India time, net after commission and swap ({cad_row!r})")
        if mob: check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "phone: no sideways scroll with the phone's details")
        if not mob: axe(pg, "phone details preview")
        c.get_by_role("button", name=re.compile("^Save 2 trades")).click(); pg.wait_for_timeout(500)
        ts = trades(pg)
        cad = next((t for t in ts if t["stockName"] == "USDCAD"), None)
        part = next((t for t in ts if t.get("tickets") == ["1007"]), None)
        check(len(ts) == 9 and cad and cad["entryTime"] == "16:30" and cad.get("tickets") == ["1006"] and abs(cad["pnl"] + cad["commission"] + cad["swap"] - 1933.51) < 0.005,
              f"[{label}] still 9; USDCAD got its times and ID, net after commission and swap")
        check(part and part["exitPrice"] == 2535 and part["entryTime"] == "18:30", f"[{label}] the partial close: real average exit, its times")
        # one of them copied with something extra among its amounts: left out, and the import says so
        c.get_by_label("Trade history").fill(FN_PHONE.replace("+2.00%\n", "+2.00%\n$5.00\n", 1)); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check("(3 trades)" in txt and c.locator("[data-paste-dropped]").count() == 1 and "1 of the 4 trades pasted couldn't be read in full" in txt, f"[{label}] a trade that can't be read in full is left out, and said so")
        # the computer's and the phone's together: both read, a clock switch for each
        c.get_by_label("Trade history").fill(FN_DETAILS + FN_PHONE); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check("from a computer and a phone (4 trades)" in txt and c.locator("[data-paste-dropped]").count() == 0 and "The computer's times are" in txt and "The phone's times are" in txt, f"[{label}] both layouts in one paste, the two trades in both counted once, each layout with its clock")
        check(re.search(r"New\s*0", txt) and re.search(r"Already in\s*4", txt) and c.get_by_role("button", name="Nothing new").is_disabled(), f"[{label}] all four already in: nothing doubles")
        # the same four copied row by row (as from a screenshot): read, and already in
        c.get_by_label("Trade history").fill(FN_PHONE_ROWS); pg.wait_for_timeout(300)
        txt = c.inner_text()
        check("from the phone (4 trades)" in txt and re.search(r"Already in\s*4", txt) and re.search(r"New\s*0", txt), f"[{label}] row by row: read, and nothing doubles")
        c.get_by_label("Trade history").fill(""); pg.wait_for_timeout(200)
        # In R: 1% of the account the trades go into (FN 100K), not of both 100K accounts added up
        pg.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('R'))"); pg.reload(); ready(pg); pg.wait_for_timeout(400)
        if mob:
            pg.locator("nav.tabbar").get_by_role("button", name="Add a trade").click(); pg.wait_for_timeout(250)
            pg.locator("[data-qa-import]").get_by_role("button", name="Import instead").click()
        else: pg.locator("nav").get_by_role("button", name="Import").first.click()
        pg.wait_for_timeout(300)
        c = card(pg, "Paste from your firm's dashboard")
        if c.get_by_label("Account", exact=True).count(): c.get_by_label("Account", exact=True).select_option(label="FN 100K")
        c.get_by_label("Trade history").fill(FN_PHONE); pg.wait_for_timeout(300)
        txt = c.inner_text(); cad_row = c.locator("tbody tr").filter(has_text="USDCAD").first.inner_text()
        check("+7.89R" in txt and "+1.93R" in cad_row, f"[{label}] R in the paste preview: of FN 100K (net +$7,893.51 = +7.89R, USDCAD +1.93R)")
        c.get_by_label("Trade history").fill(""); pg.wait_for_timeout(200)
        if not mob:   # the MT5 report's preview too: of the account it goes into (FP 100K, by the report's firm)
            pg.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(REPORT); pg.wait_for_timeout(800)
            prev = card(pg, "Login 9900123")
            check(prev.get_by_label("Which account is this?").input_value() == "FundingPips" and "+6.72R" in prev.inner_text(), "R in the report preview: of the account it goes into (+$6,722.51 on 100K = +6.72R)")
            prev.get_by_label("Account size ($)").fill("50000"); pg.wait_for_timeout(200)
            check("+13.4R" in prev.inner_text(), "R follows the size typed in, the one the import will save (+$6,722.51 on 50K = +13.4R)")
            pg.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('hidden'))"); pg.reload(); ready(pg); pg.wait_for_timeout(400)
            pg.locator("nav").get_by_role("button", name="Import").first.click(); pg.wait_for_timeout(300)
            pg.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(REPORT); pg.wait_for_timeout(800)
            prev = card(pg, "Login 9900123")
            body = prev.inner_text(); shown = [l for l in body.splitlines() if re.search(r"\$\d", l)]
            check("Adds up" in body and "payout" in body and "•••" in body and not shown, f"hidden: the report's balance, payouts and deposit hidden too ({shown[:3]!r})")
        if not mob:
            pg.locator("nav").get_by_role("button", name=re.compile("^Trades")).first.click(); pg.wait_for_timeout(300)
            row = pg.locator("[data-trade-row]").filter(has_text="GBPUSD").first
            row.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
            check("its day only" in pg.locator(".trade.open").inner_text(), "a table-only trade says it has its day only")
        ctx.close()
        if errs: finish(errs)
    b.close()
finish([])
