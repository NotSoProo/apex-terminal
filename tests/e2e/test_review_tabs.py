"""Review (#84 4f): five tabs with their own addresses. Day: one queue across the books, the Bias card, what closed
today. Week: each book's week (net, trades, won, R) and the ₹ books' ceiling, then the weekly review, saved, its draft
kept while you type. Month: each book's close, then the monthly review. Insights: a book's All insights, by the
spec's questions, with a book picker. Playbook: the setups and the checklist. Plans retired: no Lock plan in the
tools, no Plans card, old plans readable in Data. Tools: /tools/options. Made-up figures only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, amt, axe, check, finish, launch, nsf, ready, reset, ist_today, review_tab

T = ist_today(); D = T.isoformat()
MON = T - dt.timedelta(days=T.weekday())
def tr(i, plat, pnl, day=D, **k):
    return {"id": i, "source": "manual", "platform": plat, "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": "Long", "entry": "72000", "stopLoss": "71900",
            "exitPrice": str(72000 + pnl / 10), "qty": "1", "multiplier": 10, "status": "Closed", "date": day, "exitDate": day, "segment": "COM", "entryTime": "10:00",
            "behaviourFlags": [], "combinedCharges": {"totalInr": 0}, **k}
LAST = (MON - dt.timedelta(days=3)).isoformat()  # last week's Friday
TRADES = [tr("k1", "Kite", 3000), tr("k2", "Kite", -1000, entryTime="11:00"), tr("o1", "Offline", 600, stockName="Gold Petal"),
          tr("k0", "Kite", -4000, day=LAST),
          {"id": "p1", "source": "manual", "platform": "fp1", "cur": "$", "status": "Closed", "direction": "Long", "market": "XAUUSD", "stockName": "XAUUSD", "entry": "2500",
           "stopLoss": "2490", "exitPrice": "2501", "qty": "1", "multiplier": 100, "pnl": 300, "commission": 0, "swap": 0, "date": D, "exitDate": D, "entryTime": "09:00", "exitTime": "10:00"},
          {"id": "plan1", "source": "plan", "status": "Cancelled", "cancelReason": "Hesitated", "platform": "Kite", "stockName": "Silver Mini", "market": "MCX Silver Mini",
           "direction": "Short", "entry": "90000", "stopLoss": "90500", "target": "89000", "qty": "1", "multiplier": 5, "plannedAt": 1764000000000, "date": D}]
LEDGER = {"c1": {"id": "c1", "type": "charge", "account": "Kite", "book": "trading", "kind": "other", "amount": 500, "date": LAST, "note": "made-up account charge"}}
SETTINGS = {"ledger": LEDGER, "totalCapital": 1000000, "weeklyCeilingPct": 2, "defaultRiskPct": 1, "reviewSince": "2000-01-01", "reviewReminder": True,
            "accounts": {"Kite": {"startCapital": 800000}, "Offline": {"startCapital": 200000, "share": 100},
                         "fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "status": "active", "start": "2026-01-01", "split": 80}}}

def seed(pg, at="review"):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s)); eval(n); }""", [TRADES, SETTINGS, NO_NUDGES])
    pg.goto(BASE + at); ready(pg); pg.wait_for_timeout(700)

txt = lambda pg, sel: re.sub(r"\s+", " ", pg.inner_text(sel)) if pg.locator(sel).count() else ""
with sync_playwright() as p:
    b = launch(p); errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    # ── Day ──
    check(pg.locator("[data-review-tab='day']").count() == 1 and pg.url.endswith("/review"), "/review opens Day")
    q = pg.locator("[data-review-queue] [data-review-trade]")
    check(q.count() == 5, f"one queue across the books: 4 ₹ trades and the prop one ({q.count()})")
    check(pg.locator("[data-review-bar]").count() == 0 and pg.locator("[data-start-review]").count() == 1, "one Review button here: no review bar on Review (DB1)")
    check(pg.locator(".bias-card, [data-bias-card]").count() >= 1 or "Bias" in txt(pg, "main"), "the Bias card")
    check(pg.locator("[data-review-today] [data-review-trade]").count() == 4, "closed today: the four of today")
    # ── Week: each book's this week ──
    review_tab(pg, "Week")
    wid = pg.locator("[data-review-week]").get_attribute("data-review-week")
    check(pg.url.endswith("/review/week") or pg.url.endswith(f"/review/week/{wid}"), f"Week's address ({pg.url})")
    if T.weekday() == 0:  # on a Monday Review opens on last week; step to this one
        pg.get_by_role("button", name="Next week").click(); pg.wait_for_timeout(400)
    row = lambda b_: txt(pg, f"[data-review-book='{b_}']")
    # capital hidden: the ₹ rows read in R on each book's capital (₹2K on Kite's ₹8L, ₹600 on Offline's ₹2L), so the
    # ceiling's % beside them gives nothing away (ST4); shown: rupees, and each book's return
    check("+0.25R" in row("kite") and "+0.30R" in row("offline") and "₹" not in row("kite") + row("offline") and "return" not in row("kite"),
          f"capital hidden: the ₹ books in R, no return ({row('kite')!r} {row('offline')!r})")
    pg.evaluate("localStorage.setItem('nsf_cap_shown', 'true')"); pg.reload(); ready(pg); pg.wait_for_timeout(500)
    check("return +0.25%" in row("kite") and "return +0.30%" in row("offline"), f"each book's return on its own capital ({row('kite')!r} {row('offline')!r})")
    check("+₹2.0K" in row("kite") and "2 trades · 1 won" in row("kite"), f"Kite: +₹3K − ₹1K, two trades, one won ({row('kite')!r})")
    check("+₹600" in row("offline") and "+$300" in row("prop"), f"Offline +₹600, Prop +$300 in its own $ ({row('offline')!r} {row('prop')!r})")
    check("0% used" in txt(pg, "[data-review-ceiling]"), "a week in profit uses none of the ceiling")
    # last week: Kite −₹4K of a ceiling of 2% of ₹10L = ₹20K → 20%; the week's ₹500 account charge comes off Kite's net
    # as on Kite's own page (the ceiling counts trades, as on Today)
    pg.get_by_role("button", name="Previous week").click(); pg.wait_for_timeout(400)
    check(re.search(r"/review/week/\d{4}-W\d{2}$", pg.url) and "−₹4.5K" in row("kite") and "₹500 account charges" in row("kite") and "20% used" in txt(pg, "[data-review-ceiling]"),
          f"last week: its own address, −₹4K − ₹500 charges, 20% of the ceiling ({pg.url}, {row('kite')!r}, {txt(pg, '[data-review-ceiling]')!r})")
    check(pg.evaluate("document.activeElement?.hasAttribute('data-review-week')"), "stepping weeks keeps the focus on the week")
    # the weekly review: typed answers survive leaving the tab; Save keeps them with your reviews
    pg.get_by_label("One rule to enforce next week").fill("No trade before 10:00")
    review_tab(pg, "Day"); pg.go_back(); pg.wait_for_timeout(400)
    check(pg.get_by_label("One rule to enforce next week").input_value() == "No trade before 10:00", "the draft is kept while you look elsewhere")
    pg.locator("[data-review-save]").click(); pg.wait_for_timeout(400)
    revs = nsf(pg, "reviews")
    key = [k for k in revs if k.startswith("week_")]
    check(key and revs[key[0]].get("enforce") == "No trade before 10:00" and revs[key[0]].get("completedAt"), f"saved with your reviews ({key})")
    check("Saved" in pg.locator("[data-review-save]").inner_text(), "the button says it's saved")
    # the bell's "Last week's review" opens last week, whatever the day (after a fresh start, without last week's saved)
    seed(pg, "today"); pg.locator("[data-bell]").click(); pg.wait_for_timeout(300)
    lw = (MON - dt.timedelta(days=7)).isocalendar()
    item = pg.get_by_role("dialog").get_by_role("button", name=re.compile("Last week's review"))
    if item.count() == 0: item = pg.get_by_role("dialog").locator("button", has_text="Start").first
    item.first.click(); pg.wait_for_timeout(500)
    check(pg.url.endswith(f"/review/week/{lw[0]}-W{lw[1]:02d}"), f"the bell's Last week's review opens last week ({pg.url})")
    # ── Month ──
    review_tab(pg, "Month")
    check(pg.locator("[data-month-close] [data-close]").count() >= 4, "each book's close listed")
    check(pg.locator("[data-month-numbers]").count() == 1 and pg.locator("[data-month-words]").count() == 1, "then the monthly review: the numbers, then your words")
    # ── Playbook ──
    review_tab(pg, "Playbook")
    check(pg.url.endswith("/review/playbook") and pg.locator("[data-playbook] [data-setup]").count() == 4 and pg.locator("[data-playbook] [data-check]").count() == 7,
          "Playbook: four setups, seven checklist lines")
    # ── Insights: a book's All insights, by question, with a book picker ──
    review_tab(pg, "Insights")
    check(pg.url.endswith("/kite/insights") and pg.locator("[data-insights-head]").count() == 1, f"Insights opens Kite's All insights ({pg.url})")
    secs = pg.locator("[data-insights-section]").evaluate_all("els => els.map(e => e.dataset.insightsSection)")
    check(secs[:3] == ["edge", "setups", "rules"] and "costs" in secs, f"organised by the questions ({secs})")
    check(pg.locator("[data-insights-book]").evaluate_all("els => els.map(e => e.textContent)") == ["Kite", "Offline", "Prop", "FP 100K"], "the books to pick: Kite, Offline, Prop, each account in use")
    pg.locator("[data-insights-book='Offline']").click(); pg.wait_for_timeout(500)
    check(pg.url.endswith("/offline/insights") and "+₹600" in txt(pg, ".hero"), f"Offline's insights ({pg.url})")
    review_tab(pg, "Week"); review_tab(pg, "Insights")
    check(pg.url.endswith("/offline/insights"), "Review's Insights reopens the book you last looked at")
    axe(pg, "Insights")
    # ── Plans retired; the tools ──
    pg.goto(BASE + "tools/options"); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator("h1.page-title").count() and pg.get_by_role("group", name="Calculator").locator("[aria-pressed=true]").inner_text() == "Options", "/tools/options opens Options")
    check(pg.get_by_role("button", name=re.compile("Lock plan")).count() == 0, "no Lock plan")
    pg.get_by_role("group", name="Calculator").get_by_role("button", name="Position size").click(); pg.wait_for_timeout(300)
    check(pg.url.endswith("/tools/calculator") and pg.get_by_role("button", name=re.compile("Lock plan")).count() == 0, "the calculator: its address, no Lock plan")
    pg.goto(BASE + "data"); ready(pg); pg.wait_for_timeout(600)
    check("Silver Mini" in txt(pg, "[data-old-plans]") and "Hesitated" in txt(pg, "[data-old-plans]"), "old plans readable in Data")
    pg.goto(BASE + "kite"); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator("[data-old-plans], [data-plan]").count() == 0 and "Plans ·" not in txt(pg, "main"), "no Plans card on Kite's page")
    axe(pg, "Review")
    # ── a phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph, "review/week")
    w = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(w <= 0 and ph.locator("[data-review-books]").count() == 1, f"a phone: Week fits ({w}px)")
    b.close()
finish(errs)
