"""End-to-end checks against the built app (vite preview on :4173)."""
import os, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, FIXTURES, axe, check, finish, launch, read_tradebook, round_trips, reset
CSV = os.path.join(FIXTURES, "mcx_tradebook.csv")
EXPECTED = sorted(round(t["pnl"]) for t in round_trips(read_tradebook(CSV)))
errors = []

def navto(pg, label):
    # On a phone Import has no tab (PH2): it's in the + sheet ("Import instead") and in Settings → Your data
    if label == "Import" and pg.locator("nav.tabbar").count():
        pg.locator("nav.tabbar").get_by_role("button", name="Add a trade").click(); pg.wait_for_timeout(250)
        pg.locator("[data-qa-import]").get_by_role("button", name="Import instead").click(); pg.wait_for_timeout(250)
        return
    pg.evaluate("l => { const b = [...document.querySelectorAll('nav button')].find(b => b.textContent.trim().startsWith(l) || (l==='Calculator' && b.textContent.trim()==='Calc')); b.click(); }", label)
    pg.wait_for_timeout(250)

with sync_playwright() as p:
    b = launch(p)
    for mobile in (False, True):
        tag = "phone" if mobile else "desk"
        ctx = b.new_context(viewport={"width": 390, "height": 844} if mobile else {"width": 1366, "height": 860}, is_mobile=mobile, has_touch=mobile)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_TUNNEL" not in m.text and "Failed to load resource" not in m.text else None)
        pg.goto(BASE); reset(pg)
        pg.evaluate("localStorage.setItem('nsf_settings', JSON.stringify({ reviewV2From: '2099-01-01' }))")  # the old review (the new one: test_review_v2)
        pg.reload(); pg.wait_for_timeout(500)
        check(pg.get_by_text("Welcome to NSF²").count() == 1, f"[{tag}] empty state shows welcome")
        if not mobile: axe(pg, "empty dashboard")

        # ── Import Kite CSV ──
        navto(pg, "Import")
        pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", CSV); pg.wait_for_timeout(300)
        check(pg.get_by_text("new fill").count() > 0, f"[{tag}] CSV parsed, preview shown")
        pg.get_by_role("button", name="Import all").click(); pg.wait_for_timeout(300)
        trades = pg.evaluate("window.__nsf.data().trades")
        check(len(trades) >= 3, f"[{tag}] imported {len(trades)} positions")
        pnls = sorted(round(t["pnl"]) for t in trades if t["status"] == "Closed")
        print("   pnls", pnls)
        check(pnls == EXPECTED, f"[{tag}] every position's P&L matches the tradebook {EXPECTED}")
        if not mobile: axe(pg, "import")
        # re-import is a no-op
        pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", CSV); pg.wait_for_timeout(300)
        check(pg.get_by_text("already in the app").count() > 0, f"[{tag}] re-upload dedupes")

        # ── Trades: grade, stop, delete + reimport stays deleted, undo ──
        navto(pg, "Trades")
        rows = pg.locator("[data-trade-row]")
        n0 = rows.count(); check(n0 >= 3, f"[{tag}] trades list shows {n0} rows")
        rows.first.get_by_role("button", name="Grade A", exact=True).click(); pg.wait_for_timeout(150)
        check(pg.evaluate("window.__nsf.data().trades.some(t => t.grade === 'A')"), f"[{tag}] quick grade saved")
        rows.first.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
        check(rows.first.locator(".trade-toggle").get_attribute("aria-expanded") == "true", f"[{tag}] row expands with aria-expanded")
        if not mobile: axe(pg, "trades expanded")
        rows.first.get_by_role("button", name="Risked 0.5% of capital").click(); pg.wait_for_timeout(150)
        check(pg.evaluate("window.__nsf.data().trades.some(t => +t.stopLoss > 0)"), f"[{tag}] quick stop saved")
        check("0.50% of capital" in rows.first.locator("[data-finish-stop]").inner_text(), f"[{tag}] the 0.5% button risks 0.5% of the capital, not 0.5% of the price")
        name = rows.first.locator(".row-title").inner_text()
        rows.first.get_by_role("button", name="Delete").click(); pg.wait_for_timeout(200)
        check(rows.count() == n0 - 1, f"[{tag}] delete removes row")
        navto(pg, "Import"); pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", CSV); pg.wait_for_timeout(300)
        navto(pg, "Trades")
        check(pg.locator("[data-trade-row]").count() == n0 - 1, f"[{tag}] deleted Kite trade stays deleted after re-upload")
        # restoring lives with the rest of your data, in Settings (LG6); Import points there
        navto(pg, "Import")
        check(pg.locator("[data-data-pointer]").count() == 1 and pg.get_by_role("button", name="Restore 1 deleted Kite trade").count() == 0, f"[{tag}] Import only imports, and says where the rest went")
        pg.locator("[data-data-pointer]").get_by_role("button").click(); pg.wait_for_timeout(300)
        rb = pg.get_by_role("dialog", name="Settings").get_by_role("button", name="Restore 1 deleted Kite trade")
        check(rb.count() == 1, f"[{tag}] restore button offered")
        rb.click(); pg.wait_for_timeout(200)
        pg.get_by_role("dialog", name="Settings").get_by_role("button", name="Close").click(); pg.wait_for_timeout(250); navto(pg, "Trades")
        check(pg.locator("[data-trade-row]").count() == n0, f"[{tag}] restore brings it back")

        # ── Quick add (closed manual Offline trade) ──
        if mobile: pg.get_by_role("button", name="Add a trade").click()
        else: pg.keyboard.press("n")
        pg.wait_for_timeout(200)
        check(pg.locator(".qa").count() == 1, f"[{tag}] quick add opens")
        if not mobile: axe(pg, "quick add")
        qa = pg.locator(".qa")
        qa.get_by_role("button", name="Offline").click()
        qa.get_by_role("button", name="Gold Mini").click()
        qa.get_by_role("button", name="Short").click()
        pg.get_by_label("Entry", exact=True).fill("72000")
        pg.get_by_label("Exit", exact=True).fill("71800")
        qa.get_by_role("button", name="Next", exact=True).click()
        pg.get_by_label("Lots / quantity").fill("2")
        qa.get_by_role("button", name="Next", exact=True).click()
        check(pg.get_by_label("P&L (₹)").input_value() == "4000", f"[{tag}] auto P&L = 4000")
        qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(250)
        t = pg.evaluate("window.__nsf.data().trades.find(t => t.source === 'manual')")
        check(t and t["platform"] == "Offline" and t["pnl"] == 4000 and t["entryTime"] == "00:00", f"[{tag}] manual trade saved correctly")
        # account filter: Offline shows it
        pg.get_by_role("button", name="Offline", exact=True).click(); pg.wait_for_timeout(150)
        check(pg.locator("[data-trade-row]").count() == 1, f"[{tag}] Offline filter shows exactly the Offline trade")
        # edit it: fix the exit; the review work on it stays
        row = pg.locator("[data-trade-row]").first
        row.locator(".grade-group").get_by_role("button", name="Grade A", exact=True).click(); pg.wait_for_timeout(150)
        row.locator(".trade-toggle").click(); pg.wait_for_timeout(150)
        row.get_by_role("button", name="Edit").click(); pg.wait_for_timeout(200)
        check(pg.get_by_role("dialog", name="Edit trade").count() == 1 and pg.get_by_label("Exit", exact=True).input_value() == "71800", f"[{tag}] edit opens with the saved values")
        pg.get_by_label("Exit", exact=True).fill("71700")
        qa = pg.locator(".qa")
        qa.get_by_role("button", name="Next", exact=True).click(); qa.get_by_role("button", name="Next", exact=True).click()
        check(pg.get_by_label("P&L (₹)").input_value() == "6000", f"[{tag}] P&L re-worked from the new exit")
        qa.get_by_role("button", name="Save changes").click(); pg.wait_for_timeout(250)
        ms = pg.evaluate("window.__nsf.data().trades.filter(t => t.source === 'manual')")
        check(len(ms) == 1 and ms[0]["id"] == t["id"] and ms[0]["pnl"] == 6000 and ms[0]["exitPrice"] == "71700" and ms[0].get("grade") == "A",
              f"[{tag}] edit updates the same trade and keeps its grade")
        pg.locator('[aria-label="Account filter"]').get_by_role("button", name="All", exact=True).click()

        # ── Dashboard tabs + display modes ──
        navto(pg, "Dashboard")
        for tab in ["Discipline", "Breakdown", "Overview"]:
            pg.get_by_role("button", name=tab, exact=True).click(); pg.wait_for_timeout(150)
        pg.locator('[aria-label="Account filter"]').get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(150)
        if not mobile: axe(pg, "dashboard")
        if mobile:
            for _ in range(2): pg.locator("header .nsf-icon-btn").first.click()   # ₹ → R → Hide
        else:
            pg.get_by_role("button", name="Hide", exact=True).click()
        pg.wait_for_timeout(150)
        body = pg.inner_text("main")
        check("₹" not in body.replace("₹ R %", ""), f"[{tag}] hidden mode leaks no rupee amounts on dashboard")
        navto(pg, "Trades"); body = pg.inner_text("main")
        leaks = re.findall(r"[−+-]?₹[\d,.]+[KLCr]*", body)
        check(not leaks, f"[{tag}] hidden mode leaks no rupee amounts on trades {leaks[:3]}")
        if mobile: pg.locator("header .nsf-icon-btn").first.click()
        else: pg.get_by_role("button", name="₹", exact=True).click()

        # ── Calculator ──
        navto(pg, "Calculator")
        pg.get_by_role("button", name="Position size").click()
        pg.get_by_label("Entry", exact=True).fill("72000"); pg.get_by_label("Stop loss").fill("71700")
        pg.wait_for_timeout(150)
        txt = pg.inner_text("main")
        # capital 12,000,000 default × 1% = 120000 / (300×10) = 40 lots
        check("40lots" in txt.replace(" ", "").replace("\n", ""), f"[{tag}] calculator sizes 40 lots")
        pg.get_by_label("Stop loss").fill("72100"); pg.wait_for_timeout(100)
        check(pg.get_by_text("Stop is on the wrong side").count() == 1, f"[{tag}] wrong-side stop caught")
        pg.get_by_role("button", name="Options", exact=True).first.click(); pg.wait_for_timeout(150)
        check(pg.get_by_text("Your futures setup, as an option").count() >= 1, f"[{tag}] options calculator renders")
        if not mobile: axe(pg, "options calc")

        # ── Modals: settings, weekly; Esc closes ──
        if mobile: pg.get_by_role("button", name="Settings").click()
        else: pg.locator("nav").get_by_role("button", name="Settings").click()
        pg.wait_for_timeout(150)
        check(pg.get_by_role("dialog").count() == 1, f"[{tag}] settings dialog opens")
        if not mobile: axe(pg, "settings")
        pg.get_by_label("Weekly loss ceiling (%) · optional").fill("2")
        pg.get_by_role("dialog").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(200)
        check(pg.get_by_role("dialog", name="Accounts & capital").count() == 1, f"[{tag}] settings lead to accounts & capital")
        check(pg.evaluate("JSON.parse(localStorage.getItem('nsf_settings')).weeklyCeilingPct") == 2, f"[{tag}] settings saved on the way")
        if not mobile: axe(pg, "accounts")
        pg.get_by_label("Starting capital (₹)").fill("1500000")
        pg.get_by_role("dialog").get_by_role("button", name="Save", exact=True).click(); pg.wait_for_timeout(150)
        check(pg.evaluate("JSON.parse(localStorage.getItem('nsf_settings')).totalCapital") == 1500000, f"[{tag}] starting capital saved")
        pg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(150)
        if mobile:  # on a phone the reviews open from the bell
            pg.get_by_role("button", name="Notifications", exact=False).first.click(); pg.wait_for_timeout(150)
            check(pg.get_by_role("dialog", name="Notifications").count() == 1, f"[{tag}] the bell opens notifications")
            pg.get_by_role("dialog").get_by_role("button", name="Weekly review").click()
        else:
            pg.get_by_role("button", name="Weekly review").first.click()
        pg.wait_for_timeout(150)
        check(pg.get_by_role("dialog").count() == 1, f"[{tag}] weekly review opens")
        if not mobile: axe(pg, "weekly review")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
        check(pg.get_by_role("dialog").count() == 0, f"[{tag}] Esc closes dialog")
        # #add deep link
        pg.goto(BASE + "#add"); pg.wait_for_timeout(300)
        check(pg.locator(".qa").count() == 1, f"[{tag}] #add opens quick add")
        # an option logged by hand: marked as one, so its charges are an option's (MCX's here)
        qa = pg.locator(".qa")
        qa.get_by_role("button", name="Offline").click()
        qa.get_by_role("button", name="Options", exact=True).click()
        check("Prices are the premiums" in qa.inner_text(), f"[{tag}] options: prices are premiums")
        qa.get_by_role("button", name="Crude Oil").click()
        qa.get_by_role("button", name="Long").click()
        pg.get_by_label("Entry", exact=True).fill("200"); pg.get_by_label("Exit", exact=True).fill("250")
        qa.get_by_role("button", name="Next", exact=True).click()
        pg.get_by_label("Lots / quantity").fill("1")
        qa.get_by_role("button", name="Next", exact=True).click()
        qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(250)
        opt = pg.evaluate("window.__nsf.data().trades.find(t => t.source === 'manual' && t.entry == '200')")
        check(opt and opt["isOption"] is True and opt["segment"] == "COM", f"[{tag}] saved as an MCX option ({opt and (opt.get('isOption'), opt.get('segment'))})")
        pg.goto(BASE + "#add"); pg.wait_for_timeout(300)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
        check(pg.locator(".qa").count() == 0, f"[{tag}] Esc closes quick add")
        # horizontal overflow on phone
        if mobile:
            for label in ["Dashboard", "Trades", "Calculator", "Review", "Import"]:
                navto(pg, label)
                ow = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
                check(ow <= 0, f"[phone] no horizontal scroll on {label} ({ow}px)")
        ctx.close()
    b.close()
finish(errors)
