"""Prop world end to end: the Personal | Prop switch, an MT5 report import (tests/fixtures/mt5_report.xlsx, made up by
make_mt5.py), matching a trade added by hand, the cockpit, payouts, re-imports, deletes, the prop calculator and
passing a phase."""
import os, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, FIXTURES, axe, check, finish, launch, nsf, ready, reset

REPORT = os.path.join(FIXTURES, "mt5_report.xlsx")
HTML = os.path.join(FIXTURES, "mt5_report.html")

def world(pg, name): pg.locator('[aria-label="World"]').get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(350)
def nav(pg, name): pg.locator("nav").get_by_role("button", name=re.compile("^" + re.escape(name))).first.click(); pg.wait_for_timeout(350)
def chip(pg, name): pg.locator('[aria-label="Account filter"]').get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(500)
def card(pg, title): return pg.locator("section.nsf-card").filter(has=pg.get_by_role("heading", name=title, exact=True)).first
def trades(pg): return [t for t in nsf(pg, "trades") if t.get("source") != "plan"]
def accounts(pg): return nsf(pg, "settings").get("accounts", {})
def money(s): return float(re.sub(r"[^\d.]", "", s))
def side(pg): return pg.inner_text("nav.sidebar [data-prop=side]")

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg); pg.reload(); ready(pg); pg.wait_for_timeout(400)

    # ── Two worlds ──
    check(pg.locator(".shell").get_attribute("data-world") == "personal", "starts in the Personal world")
    world(pg, "Prop")
    check("prop" in (pg.locator(".shell").get_attribute("class") or ""), "the Prop world has its own accent")
    check(pg.get_by_text("Your prop accounts").count() == 1, "an empty Prop world points to the MT5 import")
    check(pg.locator('[aria-label="Account filter"]').get_by_role("button", name="Kite", exact=True).count() == 0, "no Kite chip in the Prop world")

    # ── A trade added by hand on the phone, before the report ──
    pg.keyboard.press("n"); pg.wait_for_timeout(200)
    qa = pg.locator(".qa")
    check(qa.get_by_role("button", name="Kite", exact=True).count() == 0 and qa.get_by_role("button", name="FundingPips").count() == 1, "quick add offers the prop accounts only")
    qa.get_by_role("button", name="FundingPips").click(); qa.get_by_role("button", name="XAUUSD").click(); qa.get_by_role("button", name="Long").click()
    pg.get_by_label("Entry", exact=True).fill("2501"); pg.get_by_label("Entry date").fill("2026-09-02"); pg.get_by_label("Entry time").fill("12:31")
    pg.get_by_label("Exit", exact=True).fill("2519"); pg.get_by_label("Exit date").fill("2026-09-02")
    qa.get_by_role("button", name="Next", exact=True).click(); pg.get_by_label("Lots / quantity").fill("1"); qa.get_by_role("button", name="Next", exact=True).click()
    check(pg.get_by_label("P&L ($)").input_value() == "1800", "gold: 18 points × 100 × 1 lot")
    check(pg.get_by_label("Commission ($)").input_value() == "5", "commission $5 a lot")
    qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(400)
    manual = [t for t in trades(pg) if t.get("source") == "manual"]
    check(len(manual) == 1 and manual[0]["commission"] == -5 and manual[0]["cur"] == "$", "manual prop trade saved with its commission")
    mid = manual[0]["id"]
    nav(pg, "Trades")
    row = pg.locator("[data-trade-row]").first
    row.locator(".grade-group").get_by_role("button", name="Grade A", exact=True).click(); pg.wait_for_timeout(200)

    # ── Import the MT5 report ──
    nav(pg, "Import")
    check(pg.get_by_text("Kite daily sync").count() == 0, "the Prop world's import screen is MT5, not Kite")
    pg.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(REPORT); pg.wait_for_timeout(800)
    prev = card(pg, "Login 9900123")
    txt = prev.inner_text()
    check("FundingPips Corp" in txt and "evaluation/demo" in txt, "the report's firm and server shown")
    check(pg.get_by_label("Which account is this?").input_value() == "FundingPips", "goes to the FundingPips account (same firm, no login yet)")
    check(pg.get_by_label("Account name").input_value() == "FundingPips 100K", "named from the firm and the deposit")
    check(pg.get_by_label("Account size ($)").input_value() == "100000", "size from the initial deposit")
    check("from 9 positions" in txt and re.search(r"Trades\s*7", txt), "9 positions become 7 trades")
    check(re.search(r"New\s*6", txt) and "1 match yours" in txt, "6 new, 1 matches the trade added by hand")
    check("Adds up" in txt and "$104.7K" in txt, "the balance check against the report")
    check("1 payout found" in txt, "the payout found")
    axe(pg, "MT5 import preview")
    prev.get_by_role("button", name="Import", exact=True).click(); pg.wait_for_timeout(700)
    check(pg.get_by_role("status").filter(has_text="Imported: 6 new").count() >= 1, "import reported")
    ts = trades(pg)
    check(len(ts) == 7 and all(t["source"] == "mt5_import" for t in ts), "7 trades, all from the report")
    m = next((t for t in ts if t["id"] == mid), None)
    check(m and m["entry"] == 2500 and m["pnl"] == 2000 and m.get("grade") == "A", "the hand-added trade took the exact numbers and kept its grade")
    a = accounts(pg).get("FundingPips", {})
    check(a.get("login") == "9900123" and a.get("size") == 100000 and a.get("start") == "2026-09-01" and a.get("name") == "FundingPips 100K" and a.get("phase") == "p1",
          f"account linked: login, size, start, name, phase ({a})")
    pays = [e for e in nsf(pg, "settings").get("ledger", {}).values() if e.get("type") == "payout"]
    check(len(pays) == 1 and pays[0]["usd"] == 2000 and pays[0]["amount"] == 0, "payout waiting for the rupees")

    # ── Again: nothing doubles ──
    pg.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(HTML); pg.wait_for_timeout(800)
    txt = card(pg, "Login 9900123").inner_text()
    check(pg.get_by_label("Which account is this?").input_value() == "FundingPips" and "Linked to this login" in pg.inner_text("main"), "the HTML report of the same login goes to the linked account")
    check(re.search(r"New\s*0", txt) and "7 unchanged" in txt, "re-import: nothing new, nothing doubled")
    card(pg, "Login 9900123").get_by_role("button", name="Import", exact=True).click(); pg.wait_for_timeout(500)
    check(len(trades(pg)) == 7 and len([e for e in nsf(pg, "settings")["ledger"].values() if e.get("type") == "payout"]) == 1, "still 7 trades and one payout")

    # ── The cockpit ──
    nav(pg, "Dashboard")
    chip(pg, "FundingPips 100K")
    ck = pg.locator("#cockpit-FundingPips")
    c = ck.inner_text()
    check("Phase 1 · Student" in c and "#9900123" in c, "cockpit names the program, phase and login")
    sd = side(pg)
    check("FundingPips 100K · Prop money · all time" in sd and "This account" in sd and "4.7% made of 8%" in sd and "to max loss" in sd, f"sidebar: this account's money and where it stands (the target counts the $2K payout out) ({sd[:200]!r})")
    check("+$6.7K" not in sd, "no challenge P&L in the sidebar: it isn't money until it's paid out")
    check("Today · FundingPips 100K" in pg.inner_text(".topbar"), "the header's today follows the chip")
    tgt = ck.locator('[data-row="target"]').inner_text()
    check("Target · 8%" in tgt and "59%" in tgt and "$3.2K to go" in tgt, f"target progress: 4,722.51 of 8,000 ({tgt!r})")
    mx = ck.locator('[data-row="max"]').inner_text()
    check("$14.7K" in mx and "14 losses" in mx and "$90.0K" in mx, f"max loss: $14,722 above the $90K line = 14 losses at 1% ({mx!r})")
    td = ck.locator('[data-row="today"]').inner_text()
    check("$5.2K" in td and "5 losses" in td and "$2.5K left" in td and "IST" in td, f"today: 5% of the day's balance, your 2.5% stop ({td!r})")
    check(ck.locator('[data-row="days"]').inner_text().endswith("✓"), "minimum trading days done")
    check("Closest call" in c and "Worst day" in c, "closest call and worst day")
    if pg.locator("[data-empty-period]").count():   # nothing closed this month: one line (DB6); all time has the figures
        check("last on" in pg.locator("[data-empty-period]").inner_text(), "a quiet month says when the last trade was")
        pg.locator("[data-empty-period]").get_by_role("button", name="Show all time").click(); pg.wait_for_timeout(400)
    check(pg.locator(".hero-value").count() == 1 and "commission" in pg.inner_text(".hero"), "account P&L after commission & swap")
    pg.locator('[aria-label="Period"]').get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(200)
    axe(pg, "prop cockpit")

    # payout waiting for rupees: Needs you → Accounts
    need = pg.locator(".need-row").filter(has_text="Payout of $2,000")
    check(need.count() == 1, "Needs you asks for the payout's rupees")
    need.click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    inp = dlg.get_by_label(re.compile("Rupees received for the \\$2000 payout"))
    inp.fill("160000"); inp.locator("xpath=ancestor::form").get_by_role("button", name="Save", exact=True).click(); pg.wait_for_timeout(200)
    pays = [e for e in nsf(pg, "settings")["ledger"].values() if e.get("type") == "payout"]
    check(pays[0]["amount"] == 160000 and pays[0]["usd"] == 2000, "payout's ₹ saved")
    # your own limits: a 1.5% daily stop
    dlg.locator(".list-row").filter(has=pg.locator(".row-title").filter(has_text=re.compile("^FundingPips 100K$"))).get_by_role("button", name="Edit").click()
    dlg.get_by_label("Your daily stop (%)").fill("1.5"); dlg.get_by_role("button", name="Save account").click(); pg.wait_for_timeout(200)
    check(accounts(pg)["FundingPips"].get("myDaily") == 1.5, "own daily stop saved")
    # a decimal typed last, then the keyboard's Go key (or Save tapped while the box is still active)
    dlg.locator(".list-row").filter(has=pg.locator(".row-title").filter(has_text=re.compile("^FundingPips 100K$"))).get_by_role("button", name="Edit").click()
    dlg.get_by_label("Your risk per trade (%)").fill("1"); dlg.get_by_label("Commission per lot ($)").fill("3.5")
    dlg.get_by_label("Commission per lot ($)").press("Enter"); pg.wait_for_timeout(200)
    a = accounts(pg)["FundingPips"]
    check(a.get("commission") == 3.5 and a.get("risk") == 1 and dlg.locator('form[aria-label="Edit account"]').count() == 0, f"decimals save with the Go key ({a.get('commission')})")
    dlg.locator(".list-row").filter(has=pg.locator(".row-title").filter(has_text=re.compile("^FundingPips 100K$"))).get_by_role("button", name="Edit").click()
    dlg.get_by_label("Commission per lot ($)").fill(""); dlg.get_by_label("Your risk per trade (%)").fill("")
    dlg.get_by_label("Your risk per trade (%)").locator("xpath=ancestor::form").evaluate("f => f.requestSubmit()"); pg.wait_for_timeout(200)
    check(accounts(pg)["FundingPips"].get("commission") == "" and accounts(pg)["FundingPips"].get("risk") == "", "emptied back to the program's numbers")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    check("$1.5K left" in pg.locator('#cockpit-FundingPips [data-row="today"]').inner_text(), "cockpit uses your stop")

    # ── Journal: delete one, re-import, it stays deleted ──
    nav(pg, "Trades")
    check(pg.locator("[data-trade-row]").count() == 7 and "₹" not in pg.inner_text("main"), "7 prop trades, all in $")
    row = pg.locator("[data-trade-row]").filter(has_text="GBPUSD").first
    row.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
    check("From the MT5 report" in pg.locator(".trade.open").inner_text(), "the trade says where it came from")
    pg.locator(".trade.open").get_by_role("button", name="Delete").click(); pg.wait_for_timeout(300)
    nav(pg, "Import")
    pg.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(REPORT); pg.wait_for_timeout(800)
    check("1 trade you deleted stay deleted" in pg.inner_text("main") or "trade you deleted" in pg.inner_text("main"), "a deleted trade isn't brought back")
    card(pg, "Login 9900123").get_by_role("button", name="Import", exact=True).click(); pg.wait_for_timeout(400)
    check(len(trades(pg)) == 6, "still 6 after re-import")

    # ── Prop calculator ──
    nav(pg, "Calculator")
    check(pg.get_by_role("button", name="Options", exact=True).count() == 0, "no options tab in the Prop world")
    pg.get_by_role("group", name="Account", exact=True).get_by_role("button", name="FundingPips 100K").click()
    pg.get_by_role("group", name="Instrument").get_by_role("button", name="XAUUSD", exact=True).click()
    pg.get_by_role("group", name="Direction").get_by_role("button", name="Long", exact=True).click()
    pg.get_by_label("Entry", exact=True).fill("2500"); pg.get_by_label("Stop loss").fill("2490"); pg.wait_for_timeout(200)
    lots = pg.locator('[data-stat="Lots"]').inner_text()
    check(lots.startswith("0.99"), f"1% of $100K over (10 × 100 + $5 commission) per lot = 0.99 lots ({lots!r})")
    pg.get_by_role("group", name=re.compile("^Risk per trade")).get_by_role("button", name="2%", exact=True).click(); pg.wait_for_timeout(200)
    lots = pg.locator('[data-stat="Lots"]').inner_text()
    check(lots.startswith("1.49") and "capped by your daily stop" in pg.inner_text("main"), f"2% is capped by your 1.5% daily stop ({lots!r})")

    # ── Passing a phase ──
    nav(pg, "Dashboard")
    pg.locator("#cockpit-FundingPips").get_by_role("button", name=re.compile("^Passed")).click(); pg.wait_for_timeout(400)
    acc = accounts(pg)
    nxt = [k for k, v in acc.items() if v.get("phase") == "p2"]
    check(acc["FundingPips"].get("status") == "passed" and acc["FundingPips"].get("archived") and len(nxt) == 1 and acc[nxt[0]].get("run") == "FundingPips",
          "passed: archived, and Phase 2 opened in the same challenge")
    check(pg.locator('[aria-label="Account filter"] [aria-pressed="true"]').inner_text().startswith("FundingPips 100K P2"), "the Phase 2 account is selected")
    check(acc[nxt[0]].get("risk") == 1, f"Phase 2 starts with Phase 1's risk per trade ({acc[nxt[0]].get('risk')})")
    chip(pg, "All prop")
    runs = card(pg, "Challenges").inner_text()
    check("FundingPips 2-Step" in runs and "Phase 1 ✓" in runs and "Phase 2" in runs, f"the challenge with both phases ({runs[:120]!r})")
    sd = side(pg)
    check("Prop money · all time" in sd and "+₹1.60L" in sd and "+$6.5K" not in sd, f"sidebar on All prop: what reached you in ₹, not challenge P&L ({sd[:200]!r})")
    rows = [pg.locator(".prop-row").nth(i).get_attribute("data-account") for i in range(pg.locator(".prop-row").count())]
    check(nxt[0] in rows and "FundingPips" not in rows, f"active accounts only: Phase 2 listed, the passed Phase 1 isn't ({rows})")
    # ── The chips are your active accounts only ──
    chips = pg.locator('[aria-label="Account filter"]')
    labels = chips.get_by_role("button").all_inner_texts()
    check("FundingPips" not in labels and "FundingPips 100K" not in labels and "FundingPips 100K P2" in labels, f"no firm chip, no passed phase: active accounts only ({labels})")
    check(pg.locator(".cockpit-mini").filter(has_text="FundingPips 100K P2").count() == 1 and pg.locator(".cockpit-mini").filter(has_text=re.compile("^FundingPips 100K\\n")).count() == 0 and card(pg, "Challenges").count() == 1, "cockpits for live accounts only, and the challenge")
    # Hide mode hides account sizes too, on the Challenges card and the cockpits (U2)
    pg.get_by_role("button", name="Hide", exact=True).click(); pg.wait_for_timeout(200)
    shown = card(pg, "Challenges").inner_text() + "\n" + "\n".join(pg.locator(".cockpit-mini").all_inner_texts())
    sizes = re.findall(r"\$[\d,.]+[KM]?", shown)
    check(not sizes, f"hidden: no dollar amounts on the Challenges card or the cockpits {sizes[:4]}")
    pg.get_by_role("button", name="$", exact=True).click(); pg.wait_for_timeout(200)   # Prop's amounts switch reads $ (DB10)
    check(re.search(r"\$[\d,.]+K", card(pg, "Challenges").inner_text()) is not None, "back on $: the sizes show again")
    # An archived account reads as clearly as the rest: not dimmed below the contrast line (U4)
    pg.locator("nav.sidebar").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(300)
    pg.get_by_role("dialog").get_by_role("button", name="Accounts & capital").first.click(); pg.wait_for_timeout(400)
    arch = pg.locator(".list-row.is-archived")
    check(arch.count() >= 1 and arch.first.evaluate("e => getComputedStyle(e).opacity") == "1", f"the passed Phase 1 is listed as archived, at full opacity ({arch.count()})")
    axe(pg, "Accounts & capital with an archived account")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.locator(f'.prop-row[data-account="{nxt[0]}"]').click(); pg.wait_for_timeout(400)
    check(chips.locator('[aria-pressed="true"]').inner_text().startswith("FundingPips 100K P2"), "an account line in the sidebar opens the account")

    # ── Stays where you left it; Personal untouched ──
    pg.reload(); ready(pg); pg.wait_for_timeout(500)
    check(pg.locator(".shell").get_attribute("data-world") == "prop", "the world is remembered")
    world(pg, "Personal")
    top = pg.inner_text(".hero-value") if pg.locator(".hero-value").count() else pg.inner_text("[data-empty-period]")
    check("$" not in top, "Personal shows no prop money")

    # ── A FundingPips Zero account: the cushion, profitable days and the payout clock from the first trade ──
    z = b.new_page(viewport={"width": 1440, "height": 1000}); z.on("pageerror", lambda e: errs.append(str(e)))
    z.goto(BASE); reset(z)
    def zt(i, day, pnl): return {"id": f"z{i}", "source": "manual", "platform": "zero1", "status": "Closed", "cur": "$", "pnl": pnl, "date": day, "exitDate": day,
        "entryTime": "", "exitTime": "", "srvOpen": f"{day} 10:00:00", "srvClose": f"{day} 11:00:00", "qty": "1", "entry": "1", "exitPrice": "1", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD"}
    from datetime import date, timedelta
    d0 = date.today() - timedelta(days=6)
    zs = [zt(i, (d0 + timedelta(days=i)).isoformat(), 1500) for i in range(3)]
    z.evaluate("""([t]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_world', JSON.stringify('prop'));
      localStorage.setItem('nsf_settings', JSON.stringify({ accounts: { zero1: { name: "FP Zero 100K", kind: "prop", firm: "FundingPips", program: "fp-zero", phase: "funded", size: 100000, split: 95, status: "active", start: "2026-01-01", order: 20 } } })); }""", [zs])
    z.reload(); ready(z); z.wait_for_timeout(600)
    chip(z, "FP Zero 100K")
    row = z.locator('[data-row="payout"]').first
    txt = row.inner_text() if row.count() else ""
    check("safety cushion" in txt and "3 of 7 profitable days" in txt and "next payout from" in txt, f"Zero: the 3% cushion, 3 of 7 profitable days, the payout date ({txt[:240]!r})")
    check(z.get_by_text("Something broke on this screen").count() == 0, "the cockpit opens fine")
    z.screenshot(path=os.environ.get("NSF_SHOTS", "/tmp") + "/zero-cockpit.png") if os.environ.get("NSF_SHOTS") else None
    # FundingPips 2-Step: the payout plan picked at checkout sets the split
    nav(z, "Accounts & capital")
    dlg = z.get_by_role("dialog", name="Accounts & capital")
    check(dlg.get_by_role("button", name="Add a prop account").count() == 1, "Accounts & capital opens with Add a prop account")
    if dlg.get_by_role("button", name="Add a prop account").count():
        dlg.get_by_role("button", name="Add a prop account").click(); z.wait_for_timeout(200)
        dlg.get_by_label("Name").fill("FundingPips 50K")
        dlg.get_by_label("Program").select_option("fp-2step"); z.wait_for_timeout(100)
        plan = dlg.get_by_label("Payout plan")
        check(plan.count() == 1, "FundingPips 2-Step asks for the payout plan")
        if plan.count():
            plan.select_option("ondemand"); z.wait_for_timeout(100)
            check(dlg.get_by_label("Your profit split (%)").input_value() == "90", "On-Demand sets the 90% split")
    z.close()

    # ── Phone: the switch sits in the header ──
    m = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    m.on("pageerror", lambda e: errs.append(str(e)))
    m.goto(BASE); ready(m); m.wait_for_timeout(400)
    m.locator("header").get_by_role("button", name="Prop", exact=True).click(); m.wait_for_timeout(400)
    check(m.locator(".shell").get_attribute("data-world") == "prop", "phone: world switch in the header")
    w = m.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
    check(w, "phone: no sideways scroll in the Prop world")
    b.close()
finish(errs)
