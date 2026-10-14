"""Pasting the firm's dashboard table (tests/fixtures/mt5_paste.txt, made up by make_mt5.py) into Prop → Import, on a
device in India: the preview, saving, the MT5 report upgrading the pasted trades in place, and pasting again."""
import os, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, FIXTURES, axe, check, finish, launch, nsf, ready, reset

PASTE = open(os.path.join(FIXTURES, "mt5_paste.txt")).read()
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
        if mob: pg.locator("nav.tabbar").get_by_role("button", name="Import").click()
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
            pg.locator("[data-trade-row]").filter(has_text="NZDUSD").first.locator(".grade-group").get_by_role("button", name="Grade A").click(); pg.wait_for_timeout(200)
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
    b.close()
finish([])
