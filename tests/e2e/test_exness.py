"""Exness: your own money in $, in the Personal world. Its own chip, starting capital, deposits and risk per trade, results
in R (1% of its own capital on the day of each trade), never in your ₹ totals; MT5 reports go to it from Personal → Import.
Made-up trades only (the MT5 report is the synthetic fixture)."""
import datetime as dt, os, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, FIXTURES, axe, check, finish, launch, nsf, reset, unlock_start

D = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()
d = lambda days=0: (D + dt.timedelta(days=days)).isoformat()
REPORT = os.path.join(FIXTURES, "mt5_report.xlsx")
# Exness: +$20 then −$10 (1 lot of EURUSD = $10 a pip); Kite: one gold trade. ₹10L of your own.
X = lambda i, **k: {"id": f"x{i}", "source": "manual", "platform": "ExnessUSD", "cur": "$", "direction": "Long", "status": "Closed", "market": "EUR/USD",
                    "stockName": "EURUSD", "entry": "1.08", "stopLoss": "1.079", "exitPrice": "1.0802", "qty": "1", "multiplier": 100000, "commission": 0, "swap": 0,
                    "pnl": 20, "date": d(-3), "exitDate": d(-3), "entryTime": "11:00", "exitTime": "11:30", **k}
SEED = [X(1), X(2, exitPrice="1.0799", pnl=-10, date=d(-1), exitDate=d(-1)),
        {"id": "k1", "source": "manual", "platform": "Kite", "direction": "Long", "status": "Closed", "market": "MCX Gold Mini", "stockName": "GOLDM", "segment": "COM",
         "entry": "72000", "exitPrice": "72100", "qty": "1", "multiplier": 10, "pnl": 1000, "date": d(-2), "exitDate": d(-2), "entryTime": "10:00", "exitTime": "11:00"}]

def nav(pg, name, mobile=False):
    (pg.locator("nav.tabbar") if mobile else pg.locator("nav.sidebar")).get_by_role("button", name=re.compile("^" + re.escape(name))).first.click(); pg.wait_for_timeout(350)
def chip(pg, name): pg.locator('[aria-label="Account filter"]').get_by_role("button", name=name, exact=True).click(); pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t]) => { localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, defaultRiskPct: 2.5, reviewSince: '2099-01-01' })); }""", [SEED])
    pg.reload(); pg.wait_for_timeout(1000)

    # ── #84: Exness starts archived as a book. Its trades are kept but out of every view, chip and import ──
    chips = pg.locator('[aria-label="Account filter"]').get_by_role("button").all_inner_texts()
    check(chips == ["All", "Kite"], f"archived: no Exness chip, and Offline is under More ({chips})")
    check(len(nsf(pg, "trades")) == 3, "its trades are still in your data")
    pg.evaluate("() => localStorage.setItem('nsf_views', JSON.stringify({ personal: 'ExnessUSD', prop: 'Prop' }))"); pg.reload(); pg.wait_for_timeout(900)
    check(pg.locator('[aria-label="Account filter"]').get_by_role("button", name="All", exact=True).get_attribute("aria-pressed") == "true", "a view left on Exness opens Personal's All instead")
    nav(pg, "Trades")
    check("EURUSD" not in pg.inner_text("main"), "the journal doesn't list Exness trades")
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(200)
    nav(pg, "Import")
    check("MT5 history" not in pg.inner_text("main"), "no Exness MT5 import in Personal while it's archived")
    nav(pg, "Accounts & capital")
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    row = dlg.locator("#acct-ExnessUSD")
    check(row.count() == 1 and "Archived" in row.inner_text() and "Restore brings it back" in row.inner_text(), "Accounts keeps Exness's row, archived, as the switch")
    check(dlg.locator('[aria-label="Account"]').get_by_role("button", name="Exness", exact=True).count() == 0, "no Exness capital tab while archived")
    row.get_by_role("button", name="Restore").click(); pg.wait_for_timeout(300)
    check(nsf(pg, "settings")["accounts"]["ExnessUSD"]["archived"] is False, "Restore turns it back on")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(250)
    nav(pg, "Dashboard")

    # ── Restored: Personal has an Exness chip; the ₹ overview never shows it ──
    chips = pg.locator('[aria-label="Account filter"]').get_by_role("button").all_inner_texts()
    check(chips[:3] == ["All", "Kite", "Exness"], f"Personal chips: All · Kite · Exness ({chips})")
    nav(pg, "Trades")
    check("EURUSD" not in pg.inner_text("main") and "Gold Mini" in pg.inner_text("main"), "Personal → All lists your ₹ trades only")
    side0 = pg.inner_text("nav.sidebar")

    # ── Accounts & capital → Exness: $1,000 to start, then a $4,000 deposit, risk 1% ──
    chip(pg, "Exness")
    nav(pg, "Accounts & capital")
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    rupees0 = dlg.locator(".inset").first.inner_text()
    dlg.locator('[aria-label="Account"]').get_by_role("button", name="Exness", exact=True).click(); pg.wait_for_timeout(200)
    check(dlg.locator("[data-own-usd]").count() == 1, "the Exness tab says it's kept apart from your ₹")
    unlock_start(dlg); dlg.get_by_label("Exness starting capital ($)").fill("1000"); dlg.locator('[data-capital="ExnessUSD"]').get_by_role("button", name="Save").click(); pg.wait_for_timeout(250)
    check(nsf(pg, "settings")["accounts"]["ExnessUSD"]["startCapital"] == 1000 and nsf(pg, "settings")["totalCapital"] == 1000000, "its starting capital is saved apart; your ₹ total doesn't move")
    check(dlg.get_by_label("Exness risk per trade (%)").input_value() == "1", "Exness starts at 1% a trade (1R)")
    check("= $10.10 a trade (1R) · 1R today $10.10 (at the open)" in dlg.inner_text(), "…$10.10 on $1,010 of capital, at the open")
    axe(pg, "accounts · Exness")
    dlg.get_by_label("Type", exact=True).select_option("deposit")
    dlg.get_by_label("Date").fill(d(0)); dlg.get_by_label("Amount ($)").fill("4000")
    dlg.get_by_role("button", name="Add deposit").click(); pg.wait_for_timeout(250)
    led = list(nsf(pg, "settings")["ledger"].values())
    check(len(led) == 1 and led[0]["account"] == "ExnessUSD" and led[0]["amount"] == 4000, "the deposit is on Exness, in $")
    check("$5,010" in dlg.inner_text() and "+$4,000" in dlg.inner_text(), "Exness capital now, to the cent: $1,000 + $4,000 + $10 P&L")
    dlg.locator('[aria-label="Account"]').get_by_role("button", name="Kite", exact=True).click(); pg.wait_for_timeout(150)
    check(dlg.locator(".inset").first.inner_text() == rupees0, "your ₹ capital is the same as before the Exness money")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)

    # ── Its trades in R: 1% of its own capital on each day (the deposit came after them) ──
    nav(pg, "Trades")
    rows = pg.locator("[data-trade-row]")
    check(rows.count() == 2 and "GOLDM" not in pg.inner_text("main"), "the Exness chip lists its own trades")
    made = sorted(rows.nth(i).locator("[data-made]").get_attribute("data-made") for i in range(2))
    check(made == ["-0.98", "2.00"], f"+$20 on $1,000 = +2R; −$10 on $1,020 ≈ −0.98R ({made})")
    check("$" in rows.first.inner_text() and "₹" not in rows.first.inner_text(), "amounts in $")
    side = pg.inner_text("nav.sidebar")
    check("Risk per trade · Exness" in side and "1%" in side and "$10.1" not in side, f"sidebar, capital hidden: Exness's 1% ({side[:80]!r})")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    side = pg.inner_text("nav.sidebar")
    # today's $4,000 deposit counts from tomorrow (#84 3e): 1% of the $1,010 at the day's start
    check("$10.1" in side, f"sidebar: Exness's 1% of its capital at the day's start ({side[:80]!r})")
    check(side != side0, "the sidebar follows the Exness chip")

    # ── MT5 report from Personal → Import goes to Exness, and you stay in Personal ──
    nav(pg, "Import")
    card = pg.locator("section.nsf-card").filter(has_text="MT5 history · Exness")
    check(card.count() == 1, "Personal → Import has an MT5 card for Exness")
    before = len([t for t in nsf(pg, "trades") if t["platform"] == "ExnessUSD"])
    card.locator('input[type="file"][aria-label="Choose MT5 report"]').set_input_files(REPORT); pg.wait_for_timeout(900)
    prev = pg.locator("section.nsf-card").filter(has_text="Login ")
    check(prev.get_by_label("Which account is this?").input_value() == "ExnessUSD", "the report goes to Exness")
    check(prev.get_by_label("Program").count() == 0 and prev.get_by_label("Account size ($)").count() == 0, "no prop programs or sizes for your own account")
    check(prev.get_by_text("Deposits and withdrawals in this report don't come in").count() == 1, "it says deposits and withdrawals are yours to add")
    prev.get_by_role("button", name="Import", exact=True).click(); pg.wait_for_timeout(800)
    T = nsf(pg, "trades")
    added = [t for t in T if t["platform"] == "ExnessUSD" and t["source"] == "mt5_import"]
    check(len(added) > 0 and len([t for t in T if t["platform"] == "ExnessUSD"]) == before + len(added), f"its trades land on Exness ({len(added)})")
    check(pg.locator('[aria-label="World"]').get_by_role("button", name="Personal").get_attribute("aria-pressed") == "true", "and you stay in Personal")
    check(not any(e.get("type") == "payout" for e in nsf(pg, "settings").get("ledger", {}).values()), "no prop payouts recorded for your own account")
    check(not any(t["platform"] == "FundingPips" for t in T), "nothing went to a prop account")

    # ── The Prop world doesn't see it ──
    pg.locator('[aria-label="World"]').get_by_role("button", name="Prop", exact=True).click(); pg.wait_for_timeout(500)
    nav(pg, "Trades")
    check("EURUSD" not in pg.inner_text("main") or pg.locator("[data-trade-row]").count() == 0, "Prop never lists Exness trades")
    pg.close()

    # ── Phone: the chip and the strip ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    ph.goto(BASE); reset(ph)
    ph.evaluate("""([t]) => { localStorage.setItem('nsf_trades', JSON.stringify(t));
      localStorage.setItem('nsf_settings', JSON.stringify({ totalCapital: 1000000, accounts: { ExnessUSD: { startCapital: 1000, archived: false } }, reviewSince: '2099-01-01' })); }""", [SEED])
    ph.reload(); ph.wait_for_timeout(900)
    chip(ph, "Exness")
    strip = ph.locator("[data-risk=strip]").text_content()
    check(re.search(r"(At risk|Risk)\s*—", strip) and "$" not in re.split(r"At risk|Risk", strip)[1].split("\n")[0], f"[phone] Exness: nothing open at risk, capital hidden ({strip!r})")
    ph.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); ph.wait_for_timeout(150)
    strip = ph.locator("[data-risk=strip]").text_content()
    check("$1.0K" in strip and "₹" not in strip, f"[phone] Exness: its own $ capital on the strip ({strip!r})")
    for label in ["Dashboard", "Trades"]:
        nav(ph, label, True)
        ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        check(ow <= 0, f"[phone] no sideways scroll on {label} with Exness ({ow}px)")
    ph.close()
    b.close()
finish(errs)
