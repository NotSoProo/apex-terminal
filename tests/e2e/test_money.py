"""Accounts & capital, prop money, trade plans, exact Kite charges and chart links, end to end.
Cloud sync and Kite are mocked (see _nsf.Cloud); a TradingView snapshot is served as a tiny PNG."""
import base64, datetime as dt, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, book_view, insights, check, finish, launch, ready, reset, fast_sync_js, open_offline, open_trade, unlock_start, go, set_world, tab, prop_account
from _seed import future_contract

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
NOW = dt.datetime.now(IST)
TODAY = NOW.date()
iso = lambda d: d.isoformat()
WEEK = TODAY - dt.timedelta(days=TODAY.weekday())
PREV = (TODAY.replace(day=1) - dt.timedelta(days=1))
PREV10, PREV15 = PREV.replace(day=10), PREV.replace(day=15)
GOLD = future_contract("GOLDM", 2)
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")

def T(id_, platform, pnl, day, **k):
    # no prices → no charges, so the arithmetic below stays exact
    return {"id": id_, "source": "manual", "platform": platform, "market": "Stock Futures", "stockName": id_.upper(), "direction": "Long",
            "entry": "", "exitPrice": "", "qty": "1", "multiplier": 1, "pnl": pnl, "status": "Closed", "date": iso(day), "exitDate": iso(day),
            "entryTime": "10:00", "segment": "FO", "grade": "A", **k}
SEED = [T("win", "Kite", 20000, PREV10), T("loss", "Offline", -5000, TODAY), T("prop", "FundingPips", 1300, TODAY)]
# Offline on Zerodha's rate card here (no prices → no charges); its flat ₹5,000 a lot is checked in test_calc
SETTINGS = {"totalCapital": 1_000_000, "inrCapital": 1_000_000, "weeklyCeilingPct": 2, "propSizes": {"FundingPips": 100000, "FundedNext": 50000}, "accounts": {"Offline": {"lotFee": "", "share": 100}}}   # Offline all yours here (its 50% split: test_share.py)

cloud = Cloud()
kite = {"fills": [], "charges": None}
def kite_handler(route, request):
    if request.headers.get("x-nsf-passcode") != PASS: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    return route.fulfill(json={"fills": kite["fills"], "positions": [], "charges": kite["charges"], "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")})

def data(pg): return pg.evaluate("window.__nsf.data()")
def trades(pg): return data(pg)["trades"]
def plans(pg): return [t for t in trades(pg) if t.get("source") == "plan"]
def nav(pg, name): go(pg, name)
def world(pg, name): set_world(pg, name.lower())
def chip(pg, name):
    # your ₹ books together are Today; Kite and Offline a page each (#84 4b)
    if name == "Personal": world(pg, "Personal"); tab(pg, "Today"); pg.wait_for_timeout(500); return
    if name == "Kite": world(pg, "Personal"); tab(pg, "Kite"); pg.wait_for_timeout(500); return
    if name == "Offline": open_offline(pg); pg.wait_for_timeout(300); return  # under More since #84
    prop_account(pg, name); pg.wait_for_timeout(200)  # Prop's page opens an account (#84 4c)
def card(pg, title): return pg.locator("section.nsf-card").filter(has=pg.get_by_role("heading", name=title, exact=True)).first

with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1440, "height": 1000})
    ctx.route("**/api/data*", cloud.handler()); ctx.route("**/api/kite/sync", kite_handler)
    ctx.route("https://s3.tradingview.com/**", lambda route, request: route.fulfill(status=200, body=PNG, headers={"content-type": "image/png"}))
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "Content Security Policy" in m.text and errs.append(m.text))
    pg.goto(BASE); reset(pg)
    pg.evaluate(f"localStorage.setItem('nsf_trades', {json.dumps(json.dumps(SEED))}); localStorage.setItem('nsf_settings', {json.dumps(json.dumps(SETTINGS))});" + fast_sync_js())
    pg.reload(); ready(pg); pg.wait_for_timeout(500)

    # ── Capital: starting capital + money in/out + P&L ──
    side = lambda: pg.inner_text("nav.sidebar")
    go(pg, "Trades")  # the strip and the rail's summary: the journal's (Today has its own tiles, #84 4d)
    check("₹10.15L" not in side() and "₹10.2K" not in side() and "1%" in side(), "capital hidden: risk per trade in sight as 1%, no rupees beside it")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(150)
    check("₹10.2K" in side(), "risk per trade: 1% of ₹10.20L, the capital at today's start (today's −₹5K counts from tomorrow)")
    check("₹10.15L" in pg.inner_text("[data-risk=strip]"), "capital now = 10L + 20K − 5K (prop P&L isn't yours)")
    nav(pg, "Accounts & capital")
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    def add_entry(kind, amount, day, account=None, usd=None, label="Amount (₹)"):
        dlg.get_by_label("Type", exact=True).select_option(kind)
        if account: dlg.get_by_label("Account", exact=True).select_option(label=account)
        dlg.get_by_label("Date").fill(iso(day))
        dlg.get_by_label(label).fill(str(amount))
        if usd: dlg.get_by_label("Taken out of the account ($) · optional").fill(str(usd))
        dlg.get_by_role("button", name=re.compile("^Add (deposit|withdrawal|prop payout|prop fee)$")).click(); pg.wait_for_timeout(200)
    types = lambda: dlg.get_by_label("Type", exact=True).locator("option").all_inner_texts()
    check(types() == ["Deposit", "Withdrawal"] and dlg.get_by_role("radio").count() + dlg.locator('[aria-label="Account"] button').count() >= 2,
          "Personal: deposits and withdrawals only, one tab per account (Kite, Offline)")
    add_entry("deposit", 200000, WEEK)
    add_entry("withdrawal", 50000, PREV15)
    check(len(data(pg)["settings"].get("ledger", {})) == 2 and all(e["account"] == "Kite" for e in data(pg)["settings"]["ledger"].values()), "two ledger entries saved, on Kite (its tab)")
    check("₹11.65L" in dlg.inner_text(), "capital now in the dialog: 10.15L + 2L − 50K")
    dlg.get_by_role("button", name="Add deposit").count()  # form back to empty
    dlg.get_by_label("Type", exact=True).select_option("deposit"); dlg.get_by_label("Amount (₹)").fill("0"); dlg.get_by_role("button", name="Add deposit").click()
    check(dlg.get_by_role("alert").filter(has_text="Enter the amount").count() == 1, "an empty amount is refused")
    # prop accounts live in the Prop world: FundingPips is now a $50K account; add a custom prop account
    check(dlg.locator(".row-title").filter(has_text=re.compile("^FundingPips$")).count() == 0, "the Personal world's Accounts screen lists only your own accounts")
    # Done saves what's typed (ST1), so a refused amount keeps the dialog open until it's fixed or cleared
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    check(dlg.is_visible() and dlg.get_by_role("alert").filter(has_text="Enter the amount").count() == 1, "Done with the refused amount still typed: kept open, saying why")
    dlg.get_by_label("Amount (₹)").fill("")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    world(pg, "Prop"); nav(pg, "Accounts & capital")
    check(dlg.get_by_label(re.compile("starting capital")).count() == 0 and "Deposit" not in dlg.inner_text() and types() == ["Prop payout", "Prop fee"],
          "Prop: no personal capital, deposits or withdrawals; only payouts and fees")
    # the challenge fee goes in with the account; the payout in Payouts and fees
    row = dlg.locator(".list-row").filter(has=pg.locator(".row-title").filter(has_text=re.compile("^FundingPips$")))
    row.get_by_role("button", name="Edit").click(); dlg.get_by_label("Account size ($)").fill("50000"); dlg.get_by_label(re.compile("^Challenge fee")).fill("9000")
    dlg.get_by_role("button", name="Save account").click(); pg.wait_for_timeout(200)
    fee = data(pg)["settings"]["ledger"].get("l_fee_FundingPips")
    check(fee and fee["type"] == "fee" and fee["amount"] == 9000 and fee["account"] == "FundingPips" and "fee ₹9.0K" in row.inner_text(), f"challenge fee saved with the account ({fee})")
    add_entry("payout", 40000, TODAY, account="FundingPips", usd=500, label="Received (₹)")
    check(len(data(pg)["settings"].get("ledger", {})) == 4 and "prop money" in dlg.inner_text().lower() and "Payouts received ₹40.0K · fees paid ₹9.0K" in dlg.inner_text(),
          "the Prop world's Accounts screen: prop money (payouts less fees)")
    row.get_by_role("button", name="Edit").click()
    check(dlg.get_by_label(re.compile("^Challenge fee")).input_value() == "9000", "the fee shows when editing again")
    dlg.get_by_role("button", name="Cancel").click()
    dlg.get_by_role("button", name="Add a prop account").click()
    dlg.get_by_label("Name").fill("FundedNXT 200K")
    check(dlg.get_by_label("Firm", exact=True).input_value() == "FundedNext" and "Stellar 2-Step" in dlg.get_by_label("Program").inner_text(),
          "a new account named FundedNXT… is set to FundedNext, not left on FundingPips")
    dlg.get_by_label("Name").fill("Tradeify 50K"); dlg.get_by_label("Firm", exact=True).select_option(label="Another firm"); dlg.get_by_label("Account size ($)").fill("50000")
    dlg.get_by_role("button", name="Add account").click(); pg.wait_for_timeout(200)
    accts = data(pg)["settings"]["accounts"]
    custom = [k for k, v in accts.items() if v.get("name") == "Tradeify 50K"]
    check(accts["FundingPips"]["size"] == 50000 and len(custom) == 1 and accts[custom[0]]["kind"] == "prop", "account size edited and a prop account added")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(500)
    # Prop's page (#84 4c): its money, all time, and its accounts
    book_view(pg, "Dashboard")
    pg.get_by_role("group", name="Period").get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(300)
    sd = pg.inner_text("[data-book-money]") + "\n" + pg.inner_text(".bk-accts")
    check("+₹31.0K" in sd and "Tradeify 50K" in sd, f"Prop's page: ₹31K payouts less fees, then the active accounts ({sd[:240]!r})")
    pg.get_by_role("group", name="Period").get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(300)
    world(pg, "Personal"); go(pg, "Trades")
    check("₹11.65L" in pg.locator("[data-risk=strip] [data-strip-capital]").inner_text(), "the strip's capital follows deposits and withdrawals")
    # weekly ceiling: 2% of the capital at Monday's start = (10L + 20K − 50K) × 2% = 19.4K; the ₹2L deposit made this
    # Monday counts from next Monday (#84 3d: money put in mid-week never widens this week's ceiling). Kite's page status
    chip(pg, "Kite"); book_view(pg, "Dashboard")
    check("₹19.4K" in pg.inner_text("[data-book-status] [data-week-ceiling]"), "weekly ceiling measured on Monday's capital, this week's deposit not in it")
    # the prop money (#77): payout 40K − fee 9K = +31K, on Prop's page (#84 4c)
    world(pg, "Prop"); book_view(pg, "Dashboard")
    pg.locator('[aria-label="Period"]').get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(700)
    money = pg.inner_text("[data-book-money]")
    check("+₹31.0K" in money and "+₹40.0K" in money and "−₹9.0K" in money and "Trading" not in money, f"Prop's money: payouts − fees only ({money[:120]!r})")
    check("Pending in funded" in money and "≈ ₹64.0K" in money, f"unpaid prop profit: your share, pending ({money[-80:]!r})")
    # Prop account view: dollars, % of its own size
    world(pg, "Prop"); chip(pg, "FundingPips")
    hero = pg.inner_text(".bk-dash")
    check("+$1.3K" in pg.inner_text("[data-book-net]") and "2.60% of account size" in hero, f"prop P&L in $ and % of the $50K account ({hero!r})")
    check(pg.locator("[data-week-ceiling]").count() == 0, "no weekly ceiling on a prop account")
    chip(pg, "Personal")
    check("−₹5.0K" in pg.inner_text("[data-today-offline]"), f"Today's ₹ books leave the prop P&L out ({pg.inner_text('[data-today-offline]')!r})")

    # ── A trade on the new prop account (quick add in the Prop world offers only prop accounts) ──
    pg.keyboard.press("n"); pg.wait_for_timeout(200)
    qa = pg.locator(".qa")
    check(qa.get_by_role("button", name="Tradeify 50K").count() == 0 and qa.get_by_role("button", name="Kite", exact=True).count() == 1, "quick add in the Personal world offers only your own accounts")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    world(pg, "Prop"); pg.keyboard.press("n"); pg.wait_for_timeout(200)
    qa = pg.locator(".qa")
    check(qa.get_by_role("button", name="Kite", exact=True).count() == 0 and qa.get_by_role("button", name="Tradeify 50K").count() == 1, "quick add in the Prop world offers the prop accounts")
    qa.get_by_role("button", name="Tradeify 50K").click(); qa.get_by_role("button", name="XAUUSD").click(); qa.get_by_role("button", name="Long").click()
    pg.get_by_label("Entry", exact=True).fill("2650"); pg.get_by_label("Exit", exact=True).fill("2660")
    qa.get_by_role("button", name="Next", exact=True).click(); pg.get_by_label("Lots / quantity").fill("1"); qa.get_by_role("button", name="Next", exact=True).click()
    check(pg.get_by_label("P&L ($)").input_value() == "1000", "quick add works out the prop P&L in $")
    check(pg.get_by_label("Commission ($)").input_value() == "5", "and the commission: $5 a lot on gold")
    qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(400)
    tr = [t for t in trades(pg) if t.get("platform") == custom[0]]
    check(len(tr) == 1 and tr[0].get("cur") == "$" and tr[0].get("commission") == -5, "trade on the custom account carries its currency and commission")
    chip(pg, "All prop")
    pg.get_by_role("group", name="Period").get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(300)
    check("+$2.2K" in pg.inner_text("[data-book-net]"), "All prop adds both prop accounts in $, after commission (1,300 + 995)")
    pg.get_by_role("group", name="Period").get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(300)
    # archive it: gone from the pickers, its trade stays
    nav(pg, "Accounts & capital")
    dlg.locator(".list-row").filter(has_text="Tradeify 50K").get_by_role("button", name="Archive").click(); dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)
    pg.keyboard.press("n"); pg.wait_for_timeout(200)
    check(pg.locator(".qa").get_by_role("button", name="Tradeify 50K").count() == 0, "archived account left out of quick add")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    check(any(t.get("platform") == custom[0] for t in trades(pg)), "archived account's trade kept")

    # ── Plans: lock in the calculator, edit, the Kite fill links itself ──
    world(pg, "Personal")
    nav(pg, "Calculator")
    pg.get_by_role("group", name="Account", exact=True).get_by_role("button", name="Kite", exact=True).click()
    pg.get_by_label("Market").select_option("MCX Gold Mini")
    pg.get_by_label("Entry", exact=True).fill("72000"); pg.get_by_label("Stop loss", exact=True).fill("71800"); pg.get_by_label("Target · optional, sets reward : risk").fill("72800")
    pg.wait_for_timeout(200)
    pg.get_by_role("group", name="Confidence").get_by_role("button", name="4", exact=True).click()
    pg.get_by_role("button", name=re.compile("^Lock plan")).first.click(); pg.wait_for_timeout(300)
    pl = plans(pg)
    check(len(pl) == 1 and pl[0]["status"] == "Planned" and pl[0]["confidence"] == 4 and pl[0]["stopLoss"] == "71800", "plan locked with its numbers and confidence")
    chip(pg, "Kite")  # a plan is on its book's page (#84 4b)
    pc = card(pg, "Plans · 1 open").inner_text()
    check("Conf 4/5" in pc and "Gold Mini" in pc, "plan shows on the dashboard")
    card(pg, "Plans · 1 open").get_by_role("button", name=re.compile("^Edit plan")).click(); pg.wait_for_timeout(200)
    ed = pg.get_by_role("dialog")
    ed.get_by_label("Stop loss").fill("71850"); ed.get_by_role("button", name="Save plan").click(); pg.wait_for_timeout(300)
    pl = plans(pg)[0]
    check(len(pl["history"]) == 2 and pl["history"][1]["stopLoss"] == "71850", "an edit adds to the plan's history")
    # Kite fills arrive two minutes after the plan, with Zerodha's own charges
    at = dt.datetime.now(IST) + dt.timedelta(minutes=2)
    day, hm = at.date().isoformat(), at.strftime("%H:%M")
    oc = lambda total: {"total": total, "brokerage": 20, "stt": total - 45, "exchange": 15, "sebi": 0.2, "gst": 6.3, "stamp": 3.5}
    kite["fills"] = [
        {"key": "kite:MCX:701", "source": "kite", "sym": GOLD, "side": "buy", "qty": 20, "price": 72010, "date": day, "time": hm, "ts": f"{day}T{hm}:00", "orderId": "o701", "exchange": "MCX", "segment": "COM"},
        {"key": "kite:MCX:702", "source": "kite", "sym": GOLD, "side": "sell", "qty": 20, "price": 72500, "date": day, "time": hm, "ts": f"{day}T{hm}:30", "orderId": "o702", "exchange": "MCX", "segment": "COM"},
    ]
    kite["charges"] = {"o701": oc(60), "o702": oc(80)}
    nav(pg, "Settings"); pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(600)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    nav(pg, "Import"); pg.get_by_role("button", name="Sync Kite now").click(); pg.wait_for_timeout(1500)
    kt = [t for t in trades(pg) if t.get("source") == "kite_import"]
    pl = plans(pg)[0]
    check(len(kt) == 1 and kt[0].get("planId") == pl["id"] and pl["status"] == "Filled", "the Kite position linked itself to the plan")
    check(kt[0].get("stopLoss") == "71850" and kt[0].get("target") == "72800", "the trade picked up the plan's stop and target")
    check(abs(kt[0].get("exactCharges", {}).get("total", 0) - 140) < 0.01, "Zerodha's exact charges on the position")
    nav(pg, "Trades")
    row = pg.locator("[data-trade-row]").filter(has_text=GOLD).first
    open_trade(row)   # plan and charges: under More (JR2)
    body = row.inner_text()
    check("Planned before entry" in body and "Conf 4/5" in body, "trade card: planned before the entry, with its confidence")
    check("72,000 → 72,010" in body and "worse by ₹200" in body, "entry slippage against the plan")
    check("(exact)" in body, "charges marked exact")
    # unlink → never linked again by itself; link again by hand
    row.get_by_role("button", name="Unlink plan").click(); pg.wait_for_timeout(300)
    kt = [t for t in trades(pg) if t.get("source") == "kite_import"][0]
    check(not kt.get("planId") and kt.get("noPlan") and plans(pg)[0]["status"] == "Planned", "unlinked: the plan is open again")
    row.get_by_label("Link this trade to an open plan").select_option(index=1); pg.wait_for_timeout(300)
    check([t for t in trades(pg) if t.get("source") == "kite_import"][0].get("planId") == plans(pg)[0]["id"], "linked again by hand")
    # stop moved after the entry: kept with its time
    stop = row.get_by_label(re.compile("^Stop loss")); stop.fill("71700"); stop.blur(); pg.wait_for_timeout(300)
    kt = [t for t in trades(pg) if t.get("source") == "kite_import"][0]
    check(kt["stopLoss"] == "71700" and kt.get("edits", [{}])[-1].get("f") == "stopLoss", "a moved stop is logged with its time")
    check("Stop moved wider" in row.inner_text(), "trade card says the stop moved wider")
    # chart link: pasted into the key lesson, a TradingView snapshot becomes the trade's chart and shows its picture
    # (CSP allows it); anything but https stays text and is never shown as a link
    paste = """(el, text) => { const dt = new DataTransfer(); dt.setData('text/plain', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }"""
    lesson = row.get_by_label("Key lesson")
    lesson.evaluate(paste, "javascript:alert(1)"); pg.wait_for_timeout(200)
    check(row.locator(".chart-link").count() == 0, "a non-https link isn't shown")
    lesson.evaluate(paste, "https://www.tradingview.com/x/AbCdEf12/"); pg.wait_for_timeout(600)
    check(lesson.input_value() == "", "the pasted link doesn't land in the lesson text")
    img = row.locator(".chart-link img")
    check(img.count() == 1 and img.get_attribute("src") == "https://s3.tradingview.com/snapshots/a/AbCdEf12.png", "snapshot picture linked")
    check(pg.evaluate("(el) => el.complete && el.naturalWidth > 0", img.element_handle()), "the picture loads under the content security policy")
    row.get_by_role("button", name="Remove chart").click(); pg.wait_for_timeout(300)
    check(row.locator(".chart-link").count() == 0 and not [t for t in trades(pg) if t.get("source") == "kite_import"][0].get("chart"), "the chart comes off with one tap")

    # ── A plan on a manual account: Entered → quick add from the plan → linked ──
    nav(pg, "Calculator")
    pg.get_by_role("group", name="Account", exact=True).get_by_role("button", name="Offline", exact=True).click()
    pg.get_by_label("Market").select_option("MCX Silver Mini")
    pg.get_by_label("Entry", exact=True).fill("88000"); pg.get_by_label("Stop loss", exact=True).fill("87500"); pg.get_by_label("Target · optional, sets reward : risk").fill("89500")
    pg.wait_for_timeout(200)
    pg.get_by_role("button", name=re.compile("^Lock plan")).first.click(); pg.wait_for_timeout(300)
    chip(pg, "Offline")
    pc = card(pg, "Plans · 1 open")
    pc.get_by_role("button", name="Entered").click(); pg.wait_for_timeout(300)
    check(pg.get_by_label("Entry", exact=True).input_value() == "88000" and pg.get_by_label("Stop loss · optional").input_value() == "87500", "quick add opens with the plan's numbers")
    pg.get_by_label("Entry", exact=True).fill("88020"); pg.get_by_label("Exit", exact=True).fill("88600")
    qa = pg.locator(".qa"); qa.get_by_role("button", name="Next", exact=True).click(); qa.get_by_role("button", name="Next", exact=True).click()
    qa.get_by_role("button", name="Save trade").click(); pg.wait_for_timeout(400)
    silver = [t for t in trades(pg) if t.get("source") == "manual" and t.get("platform") == "Offline" and t.get("entry") == "88020"]
    sp = [x for x in plans(pg) if x["stopLoss"] == "87500"][0]
    check(len(silver) == 1 and silver[0].get("planId") == sp["id"] and sp["status"] == "Filled", "the logged entry is linked to its plan")
    # a plan not taken
    nav(pg, "Calculator"); pg.get_by_role("button", name=re.compile("^Lock plan")).first.click(); pg.wait_for_timeout(300)
    chip(pg, "Offline")
    pc = card(pg, "Plans · 1 open")
    pc.get_by_role("button", name="Not taken").click(); pc.get_by_role("button", name="Hesitated").click(); pg.wait_for_timeout(300)
    gone = [x for x in plans(pg) if x["status"] == "Cancelled"]
    check(len(gone) == 1 and gone[0]["cancelReason"] == "Hesitated", "plan marked not taken, with the reason")
    nt = card(pg, "Plans · 0 open")
    nt.get_by_role("button", name="Not taken · 1").click(); nt.get_by_role("button", name="Reopen").click(); pg.wait_for_timeout(300)
    check(sum(1 for x in plans(pg) if x["status"] == "Planned") == 1, "a not-taken plan can be reopened")
    card(pg, "Plans · 1 open").get_by_role("button", name="Not taken").click(); card(pg, "Plans · 1 open").get_by_role("button", name="Hesitated").click(); pg.wait_for_timeout(300)
    # discipline: planning pays?
    # each book's own (#84 4b): the Kite fill was planned; on Offline the silver one was, the gold loss not
    plan = {}
    for bk in ("Offline", "Kite"):
        insights(pg, bk); pg.locator('[aria-label="Period"]').get_by_role("button", name="Month", exact=True).click(); pg.wait_for_timeout(500)
        plan[bk] = card(pg, "Planning").inner_text()
    check("1 of 1 trades planned" in plan["Kite"] and "1 of 2 trades planned" in plan["Offline"], f"planning card counts each book's planned trades ({plan['Kite'][:40]!r}, {plan['Offline'][:40]!r})")
    check("1 because you hesitated" in plan["Offline"], "hesitation counted from plans not taken")
    ch = card(pg, "Charges & taxes")
    kite = ch.locator("[data-charges-account='Kite']").inner_text()
    check("exact from zerodha" in kite.lower() and ("Exact from Zerodha for 1 of" in kite or "Every trade here has Zerodha's own figures" in kite), f"charges card says which of Kite's figures are exact ({kite[:200]!r})")

    # ── Offline: a flat commission per lot, set on the account ──
    world(pg, "Personal"); tab(pg, "Today"); nav(pg, "Accounts & capital")
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    off = dlg.locator(".list-row").filter(has=pg.locator(".row-title").filter(has_text=re.compile("^Offline$")))
    check("Zerodha's charges" in off.inner_text(), "Offline here starts on Zerodha's charges (emptied in this test's settings)")
    off.get_by_role("button", name="Edit").click()
    dlg.get_by_label(re.compile("^Commission per lot")).fill("5000"); dlg.get_by_role("button", name="On each side").click()
    check("₹10.0K a lot for a round trip" in dlg.inner_text(), "each side: what a round trip costs a lot")
    dlg.get_by_label(re.compile("^Commission per lot")).press("Enter"); pg.wait_for_timeout(300)
    o = data(pg)["settings"]["accounts"]["Offline"]
    check(o.get("lotFee") == 5000 and o.get("lotFeePer") == "side" and "₹5.0K a lot each side" in off.inner_text(), f"saved on the account ({o})")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    nav(pg, "Trades")
    row = pg.locator("[data-trade-row]").filter(has_text="LOSS").first
    open_trade(row)
    det = pg.locator(".trade.open").inner_text()
    check("commission ₹10.0K (flat per lot)" in det, f"the Offline trade pays ₹5,000 a side for its lot ({det[:200]!r})")

    # ── Kite and Offline each with its own capital ──
    nav(pg, "Accounts & capital")
    dlg.locator('[aria-label="Account"]').get_by_role("button", name="Offline", exact=True).click(); pg.wait_for_timeout(200)
    unlock_start(dlg); dlg.get_by_label("Offline starting capital (₹)").fill("300000"); dlg.get_by_label("Offline starting capital (₹)").press("Enter"); pg.wait_for_timeout(300)
    st = data(pg)["settings"]
    check(st["accounts"]["Offline"].get("startCapital") == 300000 and st["accounts"]["Kite"].get("startCapital") == 1000000 and st["totalCapital"] == 1300000,
          "Offline's own starting capital; Kite keeps the one you had; the total follows")
    off = dlg.locator('[data-capital="Offline"]').inner_text()
    check("Starting ₹3.00L" in off and "money in/out +₹0" in off and "net P&L −" in off, f"Offline capital now: its own start and P&L ({off[:140]!r})")
    check("money in and out · offline" in dlg.inner_text().lower(), "the Offline tab: its own money in and out")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    nav(pg, "Dashboard"); chip(pg, "Offline")
    rs = pg.inner_text("[data-book-status] [data-strip-per]")
    check("₹3.0K" in rs, f"on Offline's page, risk per trade is 1% of Offline's capital at today's start, ₹3.00L (its trades here are all today's) ({rs[:80]!r})")
    chip(pg, "Personal"); go(pg, "Trades")
    rs = pg.inner_text("nav.sidebar [data-risk=summary]")
    check("Risk per trade · Kite" in rs and "Offline: ₹3.0K (1%)" in rs, f"on Personal, each account's own: Kite, with Offline's under it ({rs[:120]!r})")

    # ── Plans, ledger and accounts reach another device ──
    pg.evaluate("window.__nsf.sync()"); pg.wait_for_timeout(1500)
    ctx2 = b.new_context(viewport={"width": 1280, "height": 900})  # another device: its own storage, the same cloud
    ctx2.route("**/api/data*", cloud.handler())
    other = ctx2.new_page(); other.on("pageerror", lambda e: errs.append("B: " + str(e)))
    other.goto(BASE); ready(other)
    go(other, "Settings"); other.get_by_label("Passcode").fill(PASS); other.get_by_role("button", name="Connect").click(); other.wait_for_timeout(1200)
    d2 = other.evaluate("window.__nsf.data()")
    check(len([t for t in d2["trades"] if t.get("source") == "plan"]) == 3 and len(d2["settings"].get("ledger", {})) == 4 and custom[0] in d2["settings"].get("accounts", {}),
          "the other device has the plans, the ledger and the accounts")
    b.close()
finish(errs)
