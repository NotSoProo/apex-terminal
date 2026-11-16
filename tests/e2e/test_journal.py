"""The journal's review loop: the daily review bar, the bell, A+, flags asked as questions, orders combined into one
trade (and split again), the Trades date range, early exits measured against what price did next, and the
draw-on-liquidity breakdown. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, reset

D = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()   # the app's day is India's
d = lambda days=0: (D + dt.timedelta(days=days)).isoformat()
SINCE = d(-3)

def tr(i, **k):
    base = dict(id=f"t{i}", date=d(-2), exitDate=d(-2), status="Closed", platform="Offline", market="MCX Gold Mini", stockName="GOLDM",
                direction="Long", entry="72000", exitPrice="71850", qty="1", multiplier=10, pnl=-1500, source="manual", checklist={},
                entryTime="10:00", exitTime="10:40")
    base.update(k); return base

SILVER = [tr(10 + j, date=d(-1), exitDate=d(-1), market="MCX Silver Mini", stockName="SILVERM", direction="Short", entry=str(91000 - 40 * j),
             exitPrice="90500", multiplier=5, pnl=(91000 - 40 * j - 90500) * 5, entryTime=f"10:0{j * 2 + 1}", exitTime="11:15") for j in range(4)]
SEED = [
    tr(1, stopLoss="71700"),                                                                    # a loser cut at 0.5R of its stop
    *SILVER,                                                                                    # one trade, split by lot limits
    tr(20, date=d(), exitDate=d(), platform="Kite", market="Nifty 50", stockName="NIFTY", entry="24000", stopLoss="23950", target="24200",
       exitPrice="24040", qty="65", multiplier=1, pnl=2600, entryTime="09:30", exitTime="09:50"),   # a winner closed at 0.8R of 4R
    tr(21, date=d(), exitDate=d(), platform="Kite", market="Nifty 50", stockName="NIFTY", entry="24050", exitPrice="24010", qty="65",
       multiplier=1, pnl=-2600, entryTime="10:05", exitTime="10:20"),
    tr(22, date=d(), exitDate=d(), platform="Kite", market="Nifty 50", stockName="BANKNIFTY", entry="52000", exitPrice="52100", qty="30",
       multiplier=1, pnl=3000, entryTime="10:30", exitTime="10:50"),                             # 10 min after booking a loss
    tr(30, date=d(-20), exitDate=d(-20), stockName="OLDGOLD"),                                 # before the daily review started
    tr(40, date=d(-1), exitDate=d(-1), platform="FundingPips", market="EUR/USD", stockName="EURUSD", entry="1.08", exitPrice="1.081", qty="1",
       multiplier=100000, pnl=100, entryTime="12:00", exitTime="12:30"),                         # the other world
    {**tr(50, date=d(), exitDate=d(), stockName="PASTPNL", pnl=-5000), "direction": "", "entry": "", "exitPrice": ""},  # a P&L only
    tr(60, date=d(), exitDate="", status="Open", exitPrice="", pnl=0, stockName="CRUDEM", market="MCX Crude Oil", entry="6000",
       stopLoss="5950", target="6100", multiplier=100),                                         # open, with a plan
]
PERSONAL_DUE = 8   # GOLDM, 4 × SILVERM, NIFTY × 2, BANKNIFTY

def bar(pg):
    loc = pg.locator("[data-review-bar]")
    return loc.inner_text().replace("\n", " | ") if loc.count() else ""
def row(pg, name): return pg.locator("[data-trade-row]").filter(has_text=name)
def by_id(pg): return {t["id"]: t for t in nsf(pg, "trades")}
def nav(pg, label, mobile=False):
    (pg.locator("nav.tabbar") if mobile else pg.locator("nav.sidebar")).get_by_role("button", name=label).click(); pg.wait_for_timeout(350)
def seed(pg, settings=None):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([trades, settings]) => {
      localStorage.setItem('nsf_trades', JSON.stringify(trades));
      localStorage.setItem('nsf_settings', JSON.stringify(settings));
      localStorage.setItem('nsf_period', JSON.stringify('all'));
    }""", [SEED, settings or {"reviewV2From": "2099-01-01", "totalCapital": 1000000, "reviewSince": SINCE, "accounts": {"Offline": {"lotFee": "", "share": 100}}}])  # all yours here (the 50% split: test_share.py)
    pg.reload(); pg.wait_for_timeout(1000)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── The daily review: on every screen, with leftovers by day and the other world ──
    t = bar(pg); print(t)
    check(f"Review {PERSONAL_DUE} trades" in t, f"bar counts the {PERSONAL_DUE} personal trades closed since the review started")
    check("today 3" in t and "yesterday 4" in t, "bar splits them by day (today 3 · yesterday 4 · …)")
    check("1 in Prop" in t, "bar mentions the prop trade waiting")
    check(pg.locator("nav.sidebar").get_by_role("button", name="Trades").inner_text().strip() == "Trades", "the menu doesn't repeat the count the bar shows (DB1)")
    bell = pg.locator("[data-bell]")
    # The bar is the review's one place on screen: the bell counts what isn't there (DB1)
    n_bell = int(bell.get_attribute("data-bell"))
    bell.click(); pg.wait_for_timeout(250)
    dlg = pg.get_by_role("dialog", name="Notifications")
    txt = dlg.inner_text()
    rows_n = dlg.locator(".need-row").count()
    check(n_bell >= 1 and n_bell == rows_n, f"the bell counts what it lists ({n_bell} vs {rows_n} rows: {txt[:200]!r})")
    check("no stop" in txt and f"Review {PERSONAL_DUE} trades" not in txt and "prop trade to review" not in txt, "notifications list the stops, leaving the review to the bar")
    axe(pg, "notifications")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    nav(pg, "Calculator")
    check(f"Review {PERSONAL_DUE} trades" in bar(pg), "the bar follows you to other screens")

    # flags come from the app's own check (Settings → Your data → re-check), as after any import
    nav(pg, "Settings")
    pg.get_by_role("dialog", name="Settings").get_by_role("button", name="Re-check behaviour flags").click(); pg.wait_for_timeout(500)
    pg.get_by_role("dialog", name="Settings").get_by_role("button", name="Close").click(); pg.wait_for_timeout(200)
    T = by_id(pg)
    check(T["t1"]["behaviourFlags"] == ["Cut before stop"], f"a loser closed at half its stop is flagged 'Cut before stop' ({T['t1']['behaviourFlags']})")
    ot = {k: [f for f in (T[k].get("behaviourFlags") or []) if f.startswith("Overtrading")] for k in ("t10", "t11", "t12", "t13", "t40")}
    check(ot == {"t10": [], "t11": [], "t12": [], "t13": ["Overtrading (4th of 4 trades)"], "t40": []},
          f"four Offline entries that day, limit 3: only the 4th is overtrading; the prop trade counts in its own world ({ot})")
    # the limit per world in Settings: raising Personal to 4 clears it at once, without a reload
    nav(pg, "Settings")
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Personal: Kite & Offline").fill("4"); dlg.get_by_label("Prop: all prop accounts").fill("1")
    dlg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(500)
    T = by_id(pg)
    st = pg.evaluate("JSON.parse(localStorage.getItem('nsf_settings'))")
    check(st.get("maxTradesDay") == 4 and st.get("propMaxTradesDay") == 1 and not any((T["t13"].get("behaviourFlags") or [])), f"limit 4 saved and the 4th Offline trade is clear at once ({T['t13'].get('behaviourFlags')})")
    nav(pg, "Settings")
    dlg = pg.get_by_role("dialog", name="Settings")
    check(dlg.get_by_label("Personal: Kite & Offline").input_value() == "4" and dlg.get_by_label("Prop: all prop accounts").input_value() == "1", "Settings shows both limits")
    dlg.get_by_label("Personal: Kite & Offline").fill("3"); dlg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(500)
    T = by_id(pg)
    check((T["t13"].get("behaviourFlags") or [""])[0].startswith("Overtrading"), "back to 3: flagged again")
    check(T["t20"]["behaviourFlags"] == ["Closed early"] and T["t22"]["behaviourFlags"] == ["Revenge trade"], f"closed early and revenge flagged ({T['t20']['behaviourFlags']}, {T['t22']['behaviourFlags']})")

    # Review opens review mode: those trades, one per screen, oldest first (JR3, BI1)
    pg.locator("[data-review-bar]").get_by_role("button", name="Review").click(); pg.wait_for_timeout(500)
    rm = pg.locator("[data-review-mode]")
    check(rm.count() == 1 and rm.locator("[data-review-pos]").inner_text() == f"1 of {PERSONAL_DUE}", "Review opens review mode on exactly those trades")
    seen = []
    for _ in range(PERSONAL_DUE):
        seen.append(rm.locator("[data-review-card]").get_attribute("data-review-card")); pg.keyboard.press("ArrowRight"); pg.wait_for_timeout(120)
    check(sorted(seen) == ["t1", "t10", "t11", "t12", "t13", "t20", "t21", "t22"] and seen[0] == "t1", f"older history and P&L-only entries stay out of it, oldest first ({seen})")
    check(rm.locator("[data-review-finished]").count() == 1, "…and it ends on a finish screen")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    nav(pg, "Trades")
    check(row(pg, "Gold Mini").locator(".badge", has_text="Cut before stop?").count() == 1, "an unanswered flag shows as a question (amber, with '?')")

    # ── One trade split by lot limits: combine it from the suggestion ──
    sug = pg.locator("[data-suggest=groups]")
    check("Silver Mini Short × 4" in sug.inner_text(), "the four silver orders minutes apart are suggested as one trade")
    sug.get_by_role("button", name="Combine").click(); pg.wait_for_timeout(500)
    rows = row(pg, "Silver Mini")
    check(rows.count() == 1 and "4 orders" in rows.inner_text(), "they show as one trade with '4 orders'")
    meta = rows.locator(".row-meta").inner_text()
    check("4 @ 90,940 → 90,500" in meta, f"entry is the size-weighted average of the four ({meta})")
    T = by_id(pg)
    gid = T["t10"].get("groupId")
    check(gid and all(T[f"t1{j}"].get("groupId") == gid for j in range(4)) and T["t10"].get("groupPrimary"), "orders share a group; the first keeps the review")
    check(all(not T[f"t1{j}"].get("behaviourFlags") for j in range(4)), "one trade isn't overtrading: the flags are gone")
    check(f"Review {PERSONAL_DUE - 3} trades" in bar(pg), "the daily review counts it once")
    rows.locator(".trade-toggle").click(); pg.wait_for_timeout(300)
    rows.locator("[data-more]").click(); pg.wait_for_timeout(200)   # the orders are details: under More (JR2)
    parts = rows.locator("[data-parts]")
    check(parts.get_attribute("data-parts") == "4", "the combined trade lists its orders")
    details = rows.inner_text()
    check("+₹8.8K" in details.replace("\n", " ") or "₹8,800" in details, "P&L is the sum of the orders (gross ₹8.8K)")
    rows.get_by_role("button", name="Split back into 4 trades").click(); pg.wait_for_timeout(500)
    check(row(pg, "Silver Mini").count() == 4 and not any(t.get("groupId") for t in nsf(pg, "trades")), "split puts the four orders back")
    check(pg.locator("[data-suggest=groups]").count() == 1, "…and suggests them again")

    # combine by picking, and a pick that can't be one trade: in Filters (JR5)
    pg.locator("[data-filters]").click(); pg.wait_for_timeout(200)
    pg.get_by_role("button", name="Combine trades").click(); pg.wait_for_timeout(200)
    row(pg, "Gold Mini").locator(".trade-toggle").click()
    row(pg, "Silver Mini").first.locator(".trade-toggle").click(); pg.wait_for_timeout(150)
    check(pg.get_by_role("button", name=re.compile(r"Combine 2 into one trade")).is_disabled(), "gold and silver can't be one trade")
    check("Only the same account, instrument and direction" in pg.inner_text("main"), "…and it says why")
    row(pg, "Gold Mini").locator(".trade-toggle").click()
    for i in range(1, 4): row(pg, "Silver Mini").nth(i).locator(".trade-toggle").click()
    pg.wait_for_timeout(150)
    pg.get_by_role("button", name="Combine 4 into one trade").click(); pg.wait_for_timeout(500)
    pg.locator("[data-filters]").click(); pg.wait_for_timeout(150)
    check(row(pg, "Silver Mini").count() == 1, "picking the four orders combines them too")

    # ── A+ ──
    row(pg, "Silver Mini").get_by_role("group", name="Quick grade Silver Mini").get_by_role("button", name="Grade A+").click(); pg.wait_for_timeout(200)
    T = by_id(pg)
    check(T["t10"].get("grade") == "A+" and "Grade A+" in row(pg, "Silver Mini").inner_text(), "A+ grades the combined trade (kept on its first order)")

    # ── Flags as questions; the early exit asks what price did next. Needs review on: the list is the review ──
    pg.locator("[data-needs-review]").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-review-bar]").count() == 0 and pg.locator("[data-review-start]").count() == 1, "Needs review on: the bar steps aside, one by one is offered")
    g = row(pg, "Gold Mini")
    g.locator(".trade-toggle").click(); pg.wait_for_timeout(300)
    status = g.locator("[data-review]")
    check(status.get_attribute("data-review") == "todo" and "grade · setup · draw on liquidity · 1 flag to answer" in status.inner_text(), f"the review says what's left ({status.inner_text()})")
    q = g.locator('[data-flag="Cut before stop"]')
    check("You closed a loser before it reached your stop" in q.inner_text(), "the flag says what the app saw and asks")
    q.get_by_role("button", name="Yes, it was").click(); pg.wait_for_timeout(200)
    q.get_by_role("button", name="Hit my target").click(); pg.wait_for_timeout(200)
    T = by_id(pg)
    check(T["t1"].get("flagAnswers", {}).get("Cut before stop", {}).get("a") == "yes" and T["t1"].get("afterExit") == "target", "answer and what price did next saved")
    axe(pg, "trade review with a flag question")
    g.get_by_role("group", name="Setup").get_by_role("button", name="NSS", exact=True).click()
    g.get_by_role("group", name="Clear draw on liquidity?").get_by_role("button", name="Yes").click()
    g.get_by_role("button", name="A", exact=True).click(); pg.wait_for_timeout(250)
    check(g.locator("[data-review]").get_attribute("data-review") == "done", "grade, setup, liquidity and the flag answered: reviewed")
    check(row(pg, "Gold Mini").count() == 1, "the trade you just finished stays open in the list")
    g.locator(".trade-toggle").click(); pg.wait_for_timeout(250)
    check(row(pg, "Gold Mini").count() == 0, "closed, it leaves the review list")
    pg.locator("[data-needs-review]").click(); pg.wait_for_timeout(300)
    check(f"Review {PERSONAL_DUE - 4} trades" in bar(pg), "the bar counts down")

    row(pg, "Nifty").filter(has_text="Closed early?").locator(".trade-toggle").click(); pg.wait_for_timeout(250)
    n = pg.locator("[data-trade-row]").filter(has=pg.locator('[data-flag="Closed early"]'))   # answered, its badge goes
    qn = n.locator('[data-flag="Closed early"]')
    title = qn.locator(".flag-q-title").inner_text()
    check(title.startswith("Closed early (+0.") and title.endswith("R)"), f"the flag shows what the trade made in your R ({title})")
    qn.get_by_role("button", name="No, I had a reason").click(); pg.wait_for_timeout(200)
    qn.get_by_label("The reason").fill("RBI news in 10 minutes"); qn.get_by_label("The reason").blur(); pg.wait_for_timeout(300)
    check("(optional)" in qn.inner_text(), "with a reason, what price did next is optional")
    T = by_id(pg)
    check(T["t20"]["flagAnswers"]["Closed early"] == {"a": "no", "why": "RBI news in 10 minutes"}, "'No, I had a reason' keeps the reason")
    n.locator(".trade-toggle").click(); pg.wait_for_timeout(200)

    # ── Dates: today, a custom range, quick ranges ──
    if pg.get_by_role("button", name="Clear", exact=True).count(): pg.get_by_role("button", name="Clear", exact=True).first.click(); pg.wait_for_timeout(250)
    if pg.locator("[data-filters-panel]").count() == 0: pg.locator("[data-filters]").click(); pg.wait_for_timeout(150)
    pg.get_by_role("group", name="Dates").get_by_role("button", name="Today").click(); pg.wait_for_timeout(250)
    names = [r.split("\n")[0] for r in pg.locator("[data-trade-row] .row-title").all_inner_texts()]
    check(sorted(names) == ["Bank Nifty", "Nifty", "Nifty", "PASTPNL"], f"Today shows today's closed trades ({names})")
    pg.get_by_role("group", name="Dates").get_by_role("button", name="Custom").click(); pg.wait_for_timeout(200)
    rb = pg.get_by_role("group", name="Custom date range")
    rb.get_by_label("From", exact=True).fill(d(-2)); rb.get_by_label("To", exact=True).fill(d(-2)); pg.wait_for_timeout(250)
    names = pg.locator("[data-trade-row] .row-title").all_inner_texts()
    check(names == ["Gold Mini"], f"a custom From–To range shows only those days ({names})")
    pg.locator(".range-quick").get_by_role("button", name="Yesterday").click(); pg.wait_for_timeout(250)
    names = pg.locator("[data-trade-row] .row-title").all_inner_texts()
    check(names == ["Silver Mini"], f"'Yesterday' shows yesterday's (one combined trade) ({names})")
    pg.locator(".range-quick").get_by_role("button", name="Last 30 days").click(); pg.wait_for_timeout(250)
    check("OLDGOLD" in pg.inner_text("main"), "'Last 30 days' reaches back a month")
    pg.get_by_role("group", name="Dates").get_by_role("button", name="All").click(); pg.wait_for_timeout(200)

    # ── Dashboard: early exits against what price did next, the review's breakdown, hold to plan ──
    nav(pg, "Dashboard")
    hold = pg.locator("[data-hold-plan]").inner_text()
    check("Hold to plan" in hold and "your target 1×" in hold and "cost you 0.8R" in hold, f"open positions say: hold to plan, with your own evidence ({hold})")
    check("target 6,100" in pg.locator("#open-positions").inner_text(), "the open trade shows its target next to its stop")
    pg.get_by_role("button", name="Discipline", exact=True).click(); pg.wait_for_timeout(300)
    card = pg.locator(".nsf-card").filter(has=pg.locator("[data-early-exits]"))
    ct = card.inner_text().replace("\n", " ")
    print(ct)
    check(card.locator("[data-early-exits]").get_attribute("data-early-exits") == "2", "two early exits this period (a cut loser, a winner closed short)")
    # GOLDM: out at half its ₹3K stop, price went on to its target; no target recorded → holding counts as twice the risk:
    # ₹6K − (−₹1.5K) = ₹7.5K left behind = 0.75R of 1% of ₹10L
    check("−0.8R" in ct and "0.8R more (₹7.5K)" in ct, "holding to plan would have made 0.8R (₹7.5K) more")
    check("no target recorded" in ct, "it says when a missing target was counted as 2R")
    axe(pg, "discipline with early exits")
    pg.get_by_role("button", name="Breakdown", exact=True).click(); pg.wait_for_timeout(300)
    gc = pg.locator("[data-grade-card]")
    check(gc.locator("[data-grade-row='A+']").count() == 1 and gc.locator("[data-grade-row='A']").count() == 1 and pg.locator("[data-review-says]").count() == 0,
          f"by grade, in place of the old card ({gc.inner_text()[:120] if gc.count() else ''!r})")
    pg.get_by_role("button", name="Overview", exact=True).click(); pg.wait_for_timeout(200)

    # ── Skip: the trades leave the review, counted as skipped; the prop ones still wait ──
    left = PERSONAL_DUE - 4
    pg.locator("[data-review-bar]").get_by_role("button", name="Skip").click(); pg.wait_for_timeout(200)
    check("won't be asked again" in bar(pg), "Skip asks first and says what it does")
    pg.locator("[data-review-bar]").get_by_role("button", name=f"Skip {left}").click(); pg.wait_for_timeout(300)
    t = bar(pg)
    check("1 prop trade to review" in t and "Review " not in t.split("|")[0], f"the personal review is cleared; the prop one remains ({t})")
    T = by_id(pg)
    check(sum(1 for x in T.values() if x.get("reviewSkipped")) == left, f"{left} trades marked skipped (not deleted, not reviewed)")
    pg.get_by_role("button", name="Undo").click(); pg.wait_for_timeout(300)
    check(f"Review {left} trades" in bar(pg), "Undo brings them back")
    pg.locator("[data-review-bar]").get_by_role("button", name="Skip").click()
    pg.locator("[data-review-bar]").get_by_role("button", name=f"Skip {left}").click(); pg.wait_for_timeout(300)
    pg.locator("nav.sidebar").get_by_role("button", name="Weekly review").click(); pg.wait_for_timeout(300)
    wk = pg.get_by_role("dialog")
    found = wk.locator("[data-skipped]").count() > 0
    if not found:
        other = [b_ for b_ in ("Last week", "This week") if wk.get_by_role("button", name=b_).get_attribute("aria-pressed") == "false"]
        if other: wk.get_by_role("button", name=other[0]).click(); pg.wait_for_timeout(200); found = wk.locator("[data-skipped]").count() > 0
    check(found, "the weekly review counts skipped trades")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)

    # ── Turn it off: no bar, no review on the bell; back on counts from today ──
    pg.locator("nav.sidebar").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(200)
    pg.get_by_role("group", name="Daily review reminder").first.get_by_role("button", name="Off").click()
    pg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-review-bar]").count() == 0, "turned off, the bar is gone")
    check(nsf(pg, "settings").get("reviewReminder") is False, "the switch is saved")
    pg.locator("[data-bell]").click(); pg.wait_for_timeout(200)
    check("to review" not in pg.get_by_role("dialog").inner_text(), "…and the bell stops asking")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    pg.locator("nav.sidebar").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(200)
    pg.get_by_role("group", name="Daily review reminder").first.get_by_role("button", name="On").click()
    pg.get_by_role("button", name="Save settings").click(); pg.wait_for_timeout(300)
    check(nsf(pg, "settings").get("reviewSince") == d(), "back on, it counts from today")
    check(pg.locator("[data-review-bar]").count() == 0, "…so yesterday's prop trade isn't asked again, and today's were skipped")
    pg.close()

    # ── Phone: the bar fits, the bell opens notifications, the journal doesn't scroll sideways ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    check(f"Review {PERSONAL_DUE} trades" in bar(ph), "[phone] the bar shows")
    ph.locator("[data-bell]").click(); ph.wait_for_timeout(200)
    check(ph.get_by_role("dialog", name="Notifications").count() == 1, "[phone] the bell opens notifications")
    ph.keyboard.press("Escape"); ph.wait_for_timeout(150)
    ph.locator("[data-review-bar]").get_by_role("button", name="Review").click(); ph.wait_for_timeout(400)
    check(ph.locator("[data-review-mode]").count() == 1, "[phone] Review opens review mode")
    ph.keyboard.press("Escape"); ph.wait_for_timeout(200)
    nav(ph, "Trades", True)
    ph.locator("[data-suggest=groups]").get_by_role("button", name="Combine").click(); ph.wait_for_timeout(400)
    row(ph, "Silver Mini").locator(".trade-toggle").click(); ph.wait_for_timeout(300)
    row(ph, "Gold Mini").locator(".trade-toggle").click(); ph.wait_for_timeout(300)
    ph.locator("[data-filters]").click(); ph.wait_for_timeout(200)
    ph.get_by_role("group", name="Dates").get_by_role("button", name="Custom").click(); ph.wait_for_timeout(200)
    small = ph.evaluate("[...document.querySelectorAll('.link-btn')].filter(e => e.offsetParent).map(e => [e.textContent.trim().slice(0, 30), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 24)")
    check(not small and ph.locator(".nsf-hint .link-btn").filter(has_text="Dashboard").count() == 1, f"[phone] text links are at least 24 px tall, the Dashboard one too {small}")
    hint = ph.evaluate("(() => { const h = [...document.querySelectorAll('.nsf-hint')].find(x => x.querySelector('.link-btn')); return [Math.round(h.getBoundingClientRect().height), parseFloat(getComputedStyle(h).lineHeight)]; })()")
    check(hint[0] <= hint[1] + 1, f"[phone] and they don't make their line taller {hint}")
    ow = ph.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(ow <= 0, f"[phone] no sideways scroll with the bar, a combined trade and the date range open ({ow}px)")
    ph.close()

    # ── A long journal: rows away from the screen skip drawing until you scroll near them; what's worked out over the
    # whole history is remembered between redraws and visits, and redone when a trade changes ──
    MANY = [tr(100 + i, date=d(-i), exitDate=d(-i), stockName=f"LONG{i:02d}", exitPrice="72500" if i % 2 else "71500", pnl=5000 if i % 2 else -5000) for i in range(70)]
    pg = b.new_page(viewport={"width": 1366, "height": 900})
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("""(trades) => { localStorage.setItem('nsf_trades', JSON.stringify(trades)); localStorage.setItem('nsf_period', JSON.stringify('all'));
      localStorage.setItem('nsf_settings', JSON.stringify({ reviewV2From: '2099-01-01', totalCapital: 1000000, reviewSince: '2099-01-01', accounts: { Offline: { lotFee: '', share: 100 } } })); }""", MANY)
    pg.reload(); pg.wait_for_timeout(900)
    nav(pg, "Trades")
    rows = pg.locator("[data-trade-row]")
    check(rows.count() == 60, f"60 rows at a time ({rows.count()})")
    look = """(i) => { const r = document.querySelectorAll('[data-trade-row]')[i]; return { cv: getComputedStyle(r).contentVisibility,
      drawn: r.querySelector('.row-title').checkVisibility({ contentVisibilityAuto: true }), h: Math.round(r.getBoundingClientRect().height) }; }"""
    top, far = pg.evaluate(look, 0), pg.evaluate(look, 55)
    check(top["cv"] == "auto" and top["drawn"], f"a row on screen is drawn ({top})")
    check(far["cv"] == "auto" and not far["drawn"] and 60 <= far["h"] <= 90, f"a row far below isn't drawn yet, but holds its place ({far})")
    rows.nth(55).scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    far2 = pg.evaluate(look, 55)
    check(far2["drawn"] and pg.locator("[data-trade-row]").nth(55).locator(".row-title").inner_text() == "LONG55", f"scrolled to: drawn ({far2})")
    pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(200)
    rows.nth(1).locator(".trade-toggle").click(); pg.wait_for_timeout(300)
    check(pg.evaluate("getComputedStyle(document.querySelector('.trade.open')).contentVisibility") == "visible", "the open row is always drawn in full (its editors can reach outside it)")
    rows.nth(1).locator(".trade-toggle").click(); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelectorAll('[data-trade-row] .trade-toggle')[3].focus()")
    check(pg.evaluate("getComputedStyle(document.querySelectorAll('[data-trade-row]')[3]).contentVisibility") == "visible", "a row holding focus is drawn in full (its focus ring isn't clipped)")
    # Remembered work, redone when it should be
    count = lambda: pg.locator("[aria-live=polite]").filter(has_text="trades").first.inner_text().split(" ")[0]
    check(count() == "70", f"70 trades listed ({count()})")
    pg.get_by_role("button", name="Search trades").click(); pg.wait_for_timeout(150)   # search is an icon until you need it (JR5)
    pg.get_by_label("Search by symbol").fill("LONG1"); pg.wait_for_timeout(300)
    check(count() == "10" and rows.count() == 10, f"search: LONG1, LONG10–19 → 10 ({count()})")
    nav(pg, "Dashboard"); nav(pg, "Trades")
    check(count() == "70" and rows.count() == 60, f"back from the dashboard: the full list again ({count()})")
    ungraded = pg.locator(".grade-group").count()
    pg.locator(".grade-group").first.get_by_role("button", name="Grade B", exact=True).click(); pg.wait_for_timeout(300)
    check(pg.locator(".grade-group").count() == ungraded - 1 and rows.first.get_by_text("Grade B").count() == 1, "a quick grade shows at once")
    nav(pg, "Dashboard"); nav(pg, "Trades")
    check(rows.first.get_by_text("Grade B").count() == 1, "and is still there after a visit to the dashboard")
    pg.locator("[data-filters]").click(); pg.wait_for_timeout(150)
    pg.get_by_role("combobox", name="Filter by result").select_option("Win"); pg.wait_for_timeout(300)
    check(count() == "35", f"wins only: 35 ({count()})")
    pg.close()

    # On a phone, "Next to review" lands on its row even when the rows passed on the way were never drawn
    DONE = {"grade": "B", "setupTag": "NSS", "liquidity": "Yes"}
    LONG = [tr(200 + i, date=d(-i), exitDate=d(-i), stockName=f"NEXT{i:02d}", **(DONE if i < 45 else {})) for i in range(60)]
    pp = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pp.on("pageerror", lambda e: errs.append(str(e)))
    pp.goto(BASE); reset(pp)
    pp.evaluate("""(trades) => { localStorage.setItem('nsf_trades', JSON.stringify(trades)); localStorage.setItem('nsf_period', JSON.stringify('all')); localStorage.setItem('nsf_page', JSON.stringify('trades'));
      localStorage.setItem('nsf_settings', JSON.stringify({ reviewV2From: '2099-01-01', totalCapital: 1000000, reviewSince: '2000-01-01', accounts: { Offline: { lotFee: '', share: 100 } } })); }""", LONG)
    pp.reload(); pp.locator("[data-trade-row]").first.wait_for(timeout=15000); pp.wait_for_timeout(600)
    pp.locator("[data-trade-row]").first.locator(".trade-toggle").click(); pp.wait_for_timeout(400)
    pp.locator("[data-next-review]").click(); pp.wait_for_timeout(2200)
    at = pp.evaluate("""() => { const el = document.querySelector('[data-trade-id="t245"]'); const a = el.getBoundingClientRect().top;
      const bar = document.querySelector('.topbar').getBoundingClientRect().bottom; return [Math.round(a), Math.round(bar + 8), el.classList.contains('open')]; }""")
    check(at[2] and abs(at[0] - at[1]) <= 4, f"[phone] Next to review opened the 46th row and lined it up just under the top bar {at}")
    # #52 in a long list, as on an iPhone (no scroll anchoring): with a reviewed trade open (More showing) and scrolled to
    # its bottom, the next trade tapped starts just under the top bar, even once the closed one goes undrawn
    pp.add_style_tag(content="* { overflow-anchor: none !important; }")
    for a_id, b_id in (("t210", "t211"), ("t220", "t222")):
        pp.evaluate(f"document.querySelector('[data-trade-id=\"{a_id}\"] .trade-toggle').click()"); pp.wait_for_timeout(400)
        pp.evaluate(f"window.scrollTo(0, document.querySelector('[data-trade-id=\"{a_id}\"]').getBoundingClientRect().bottom + scrollY - 700)"); pp.wait_for_timeout(300)
        pp.evaluate(f"document.querySelector('[data-trade-id=\"{b_id}\"] .trade-toggle').click()"); pp.wait_for_timeout(700)
        gap = pp.evaluate(f"Math.round(document.querySelector('[data-trade-id=\"{b_id}\"]').getBoundingClientRect().top - document.querySelector('.topbar').getBoundingClientRect().bottom)")
        check(4 <= gap <= 12, f"[phone] #52 in a long list: {b_id} tapped below open {a_id} starts {gap}px under the top bar")
    pp.close()
    b.close()
finish(errs)
