"""Part 1 of the November UI audit: quick wins and numbers you can trust.

ST1 dialogs never drop what you typed · LG1 open risk without a stop · PH1 the phone's today · DB1 one review nudge ·
DB2 every figure names its period · LG2 the prop calculator opens on the account in view · ST4 hidden capital stays
hidden · PH3 thumb-sized controls · DB3 one streak · DB4 streaks in words · DB6 a quiet period · DB7 Your money only
with payouts · DB8 best and worst, charges by account · DB9 the last result · DB10 $ in Prop · DB11 the target ·
JR7 one period control · JR8 the bias line · LG4 whose number · LG6 import only imports · ST3 one 1R · VD3 no holes."""
import datetime as dt, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, ready, reset, open_trade, unlock_start

T = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date()   # the app's day is India's
TODAY = T.isoformat()
def ago(n): return (T - dt.timedelta(days=n)).isoformat()
OLD = ago(45)       # always before this month and this week
REVIEW_FROM = ago(20)

def tr(i, **k):
    base = dict(id=f"t{i}", date=TODAY, exitDate=TODAY, status="Closed", platform="Kite", market="MCX Gold Mini", stockName="Gold Mini",
                direction="Long", entry="72000", exitPrice="72100", qty="1", multiplier=10, pnl=1000, segment="COM", source="manual",
                setupTag="", checklist={}, grade="", entryTime="10:00", behaviourFlags=[])
    base.update(k); return base

SEED = [
    # Today, in this order on purpose: the flagged 09:30 trade comes first in the list, the clean 11:00 one after it (DB3)
    tr("a", entryTime="09:30", exitPrice="71950", pnl=-500, stopLoss="71900", behaviourFlags=["Revenge trade"]),
    tr("b", entryTime="11:00", exitPrice="72150", pnl=1500, stopLoss="71900"),
    tr("off", platform="Offline", market="MCX Silver Mini", stockName="Silver Mini", entryTime="12:00", entry="88000", exitPrice="87700",
       multiplier=5, pnl=-1500, stopLoss="87600"),
    # Older Kite trades: three losses, so the month's Best can only list a winner or two
    tr("o1", date=OLD, exitDate=OLD, entryTime="10:00", exitPrice="71800", pnl=-2000, stopLoss="71700", grade="B", setupTag="NSS"),
    tr("o2", date=ago(44), exitDate=ago(44), entryTime="10:00", exitPrice="72400", pnl=4000, stopLoss="71700", grade="A", setupTag="NSS"),
    tr("o3", date=ago(43), exitDate=ago(43), entryTime="10:00", exitPrice="71900", pnl=-1000, stopLoss="71700", grade="C", setupTag="NSS"),
    # Two Kite positions open, neither with a stop (LG1)
    tr("p1", status="Open", exitPrice="", exitDate="", pnl=0, entry="72150", qty="2", entryTime="10:15"),
    tr("p2", status="Open", exitPrice="", exitDate="", pnl=0, market="MCX Silver Mini", stockName="Silver Mini", entry="88100", multiplier=5, entryTime="10:40", direction="Short"),
    # FN Lite: trades only well before this month (DB6), 7.4% made of an 8% target (DB11)
    tr("f1", platform="FundedNext", source="mt5_import", market="XAUUSD", stockName="XAUUSD", cur="$", date=ago(50), exitDate=ago(50), entry="2650", exitPrice="2680", qty="1", multiplier=100, pnl=3000, segment="", stopLoss="2640"),
    tr("f2", platform="FundedNext", source="mt5_import", market="XAUUSD", stockName="XAUUSD", cur="$", date=ago(49), exitDate=ago(49), entry="2650", exitPrice="2657", qty="1", multiplier=100, pnl=700, segment="", stopLoss="2640"),
    tr("g1", platform="FundingPips", source="mt5_import", market="XAUUSD", stockName="XAUUSD", cur="$", date=ago(3), exitDate=ago(3), entry="2650", exitPrice="2660", qty="1", multiplier=100, pnl=1000, segment="", stopLoss="2640"),
]
SETTINGS = {
    "totalCapital": 2000000, "inrCapital": 2000000, "defaultRiskPct": 1, "maxRiskPct": 2.5, "weeklyCeilingPct": 2,
    "reviewReminder": True, "reviewSince": REVIEW_FROM,
    "accounts": {"Kite": {"startCapital": 2000000}, "Offline": {"startCapital": 0},
                 "FundedNext": {"name": "FN Lite 50K", "size": 50000, "program": "fn-lite", "phase": "p1", "start": ago(60)},
                 "FundingPips": {"name": "FundingPips 100K", "size": 100000, "phase": "p1", "start": ago(30)}},
}

def seed(pg, extra=None):
    pg.goto(BASE); reset(pg)
    vals = {"nsf_trades": SEED, "nsf_settings": SETTINGS, **(extra or {})}
    pg.evaluate("v => { for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x)); }", vals)
    pg.reload(); ready(pg); pg.wait_for_timeout(400)

def side(pg): return pg.inner_text("nav.sidebar")
def nav(pg, name): pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + re.escape(name) + r"\b")).first.click(); pg.wait_for_timeout(300)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── ST1: Accounts & capital, Done saves what's typed ──
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    dlg.get_by_label("Kite risk per trade (%)").fill("2")
    unlock_start(dlg); dlg.get_by_label("Kite starting capital (₹)").fill("2100000")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    s = nsf(pg, "settings")
    check(pg.get_by_role("dialog", name="Accounts & capital").count() == 0, "ST1: Done closes Accounts & capital")
    check(s["accounts"]["Kite"].get("risk") == 2, f"ST1: the Kite risk typed is saved by Done ({s['accounts']['Kite'].get('risk')})")
    check(s["accounts"]["Kite"].get("startCapital") == 2100000, f"ST1: the starting capital typed is saved by Done ({s['accounts']['Kite'].get('startCapital')})")
    # Escape with an edit: asked, Keep editing keeps it, a second Escape is keep editing too, Discard drops it
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    unlock_start(dlg); dlg.get_by_label("Kite starting capital (₹)").fill("1")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(dlg.locator("[data-unsaved]").is_visible() and "aren't saved" in dlg.inner_text(), "ST1: Escape with an edit asks first")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(dlg.is_visible() and dlg.locator("[data-unsaved]").count() == 0, "ST1: a second Escape is keep editing, never a silent drop")
    check(dlg.get_by_label("Kite starting capital (₹)").input_value() == "1", "ST1: what you typed is still there")
    dlg.get_by_role("button", name="Close").click(); pg.wait_for_timeout(200)
    dlg.get_by_role("button", name="Discard").click(); pg.wait_for_timeout(300)
    check(pg.get_by_role("dialog", name="Accounts & capital").count() == 0 and nsf(pg, "settings")["accounts"]["Kite"]["startCapital"] == 2100000, "ST1: Discard closes without saving")
    # A bad value: Save in the bar keeps the dialog open and says why
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    dlg.get_by_label("Kite risk per trade (%)").fill("-3")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    check(dlg.is_visible() and "Enter a %" in dlg.inner_text(), "ST1: Done with a bad risk keeps the dialog open and says why")
    dlg.get_by_label("Kite risk per trade (%)").fill("1")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    check(nsf(pg, "settings")["accounts"]["Kite"]["risk"] == 1, "ST1: fixed, Done saves it")
    # An emptied starting capital isn't ₹0; a ledger entry typed on Kite's tab is saved as Kite's when you switch tabs,
    # never carried over to the next account
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    unlock_start(dlg); dlg.get_by_label("Kite starting capital (₹)").fill("")
    dlg.get_by_label("Amount (₹)").fill("50000")
    dlg.get_by_role("group", name="Account", exact=True).get_by_role("button", name="Offline").click(); pg.wait_for_timeout(300)
    led = list((nsf(pg, "settings").get("ledger") or {}).values())
    check(len(led) == 1 and led[0]["account"] == "Kite" and led[0]["amount"] == 50000, f"ST1: switching tabs saves the Kite deposit typed, as Kite's ({led})")
    check(dlg.get_by_label("Amount (₹)").input_value() == "", "ST1: the Offline tab starts with an empty form")
    # A tab saves only its own forms: an account half added further down stays as it is, unsaved
    dlg.get_by_role("button", name="Add an account").click(); pg.wait_for_timeout(200)
    dlg.get_by_label("Name", exact=True).fill("Groww")
    dlg.get_by_role("group", name="Account", exact=True).get_by_role("button", name="Kite").click(); pg.wait_for_timeout(300)
    names = [a.get("name") for a in (nsf(pg, "settings").get("accounts") or {}).values()]
    check("Groww" not in names and dlg.get_by_label("Name", exact=True).input_value() == "Groww", "ST1: switching tabs leaves the account form below alone")
    dlg.get_by_role("button", name="Cancel").click(); pg.wait_for_timeout(200)
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(300)
    check(nsf(pg, "settings")["accounts"]["Kite"]["startCapital"] == 2100000, "ST1: an emptied starting capital isn't saved as ₹0")

    # Settings: Escape with a change asks; Save saves; Cancel stays an explicit discard
    nav(pg, "Settings")
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Max risk (%)").fill("3")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(dlg.locator("[data-unsaved]").is_visible(), "ST1: Settings asks before Escape drops a change")
    dlg.locator("[data-unsaved]").get_by_role("button", name="Save").click(); pg.wait_for_timeout(300)
    check(pg.get_by_role("dialog", name="Settings").count() == 0 and nsf(pg, "settings")["maxRiskPct"] == 3, "ST1: Save in the bar saves and closes")
    nav(pg, "Settings")
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Max risk (%)").fill("4")
    dlg.get_by_role("button", name="Cancel").click(); pg.wait_for_timeout(300)
    check(pg.get_by_role("dialog", name="Settings").count() == 0 and nsf(pg, "settings")["maxRiskPct"] == 3, "ST1: Cancel is still a plain drop")
    # Not valid: the bar offers no Save, and Keep editing puts you back where you were
    nav(pg, "Settings")
    dlg = pg.get_by_role("dialog", name="Settings")
    dlg.get_by_label("Max risk (%)").fill("0.5")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    bar_ = dlg.locator("[data-unsaved]")
    check(bar_.get_by_role("button", name="Save").count() == 0 and "isn't valid" in bar_.inner_text(), "ST1: with a value that isn't valid, no Save to press")
    bar_.get_by_role("button", name="Keep editing").click(); pg.wait_for_timeout(200)
    check(pg.evaluate("document.activeElement?.getAttribute('aria-invalid') === 'true' || document.activeElement?.labels?.[0]?.textContent.includes('Max risk')"), "ST1: Keep editing puts the focus back on the field")
    dlg.get_by_role("button", name="Cancel").click(); pg.wait_for_timeout(200)

    # Weekly review: Later with an answer typed asks; the answer survives switching weeks
    pg.locator("nav.sidebar").get_by_role("button", name="Weekly review").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog").filter(has_text="Weekly review")
    dlg.get_by_label("One rule to enforce next week").fill("No trades after two losses")
    weeks = dlg.get_by_role("group", name="Week").get_by_role("button")
    pressed = [i for i in range(weeks.count()) if weeks.nth(i).get_attribute("aria-pressed") == "true"][0]
    weeks.nth(1 - pressed).click(); pg.wait_for_timeout(150); weeks.nth(pressed).click(); pg.wait_for_timeout(150)
    check(dlg.get_by_label("One rule to enforce next week").input_value() == "No trades after two losses", "ST1: a typed answer survives switching weeks")
    dlg.get_by_role("button", name="Later").click(); pg.wait_for_timeout(200)
    check(dlg.locator("[data-unsaved]").is_visible(), "ST1: Later with an answer typed asks first")
    dlg.locator("[data-unsaved]").get_by_role("button", name="Save").click(); pg.wait_for_timeout(300)
    revs = nsf(pg, "reviews") or {}
    check(any(v.get("enforce") == "No trades after two losses" for v in revs.values()), "ST1: Save keeps the weekly answer")

    # Quick add: a half-entered trade asks before Escape drops it
    pg.keyboard.press("n"); pg.wait_for_timeout(300)
    qa = pg.get_by_role("dialog", name="Add a trade")
    qa.get_by_role("button", name="Kite", exact=True).click(); pg.wait_for_timeout(200)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(qa.locator("[data-unsaved]").is_visible() and "isn't saved yet" in qa.inner_text(), "ST1: quick add asks before dropping a half-entered trade")
    check(qa.locator("[data-unsaved]").get_by_role("button", name="Save").count() == 0, "ST1: no Save while the trade isn't complete")
    qa.get_by_role("button", name="Discard").click(); pg.wait_for_timeout(200)
    check(pg.get_by_role("dialog", name="Add a trade").count() == 0, "ST1: Discard closes quick add")

    # ── ST4: capital hidden → risk as a %, no "% of capital" beside rupees; shown → rupees ──
    sd = side(pg)
    check("1%" in sd and "₹20.0K" not in sd and "₹21.0K" not in sd, f"ST4: hidden capital, risk per trade reads as a % ({sd[:160]!r})")
    hero = pg.locator("section.hero").inner_text()
    check("of capital" not in hero and pg.locator("[data-hero-return]").count() == 0, "ST4: the hero leaves out its % while capital is hidden")
    pg.locator("[data-risk=strip]").get_by_role("button", name="Show capital").click(); pg.wait_for_timeout(200)
    sd = side(pg)
    check(re.search(r"1R today ₹2[01]\.\dK · Kite at the open", sd) is not None, f"ST3: the sidebar names 1R and its base ({sd[:240]!r})")
    one_r = re.search(r"1R today (₹[\d.]+K)", sd).group(1)
    check(pg.locator("section.hero [data-hero-return=twr]").count() == 1, "ST4: shown, the hero has its return again (time-weighted, #77)")
    # ST3: Settings and Accounts speak of the same 1R
    nav(pg, "Settings")
    dlg = pg.get_by_role("dialog", name="Settings")
    check(f"1R today {one_r} (Kite at the open)" in dlg.inner_text(), f"ST3: Settings' 1R is the sidebar's ({one_r})")
    dlg.get_by_role("button", name="Close").click(); pg.wait_for_timeout(200)
    pg.locator("nav.sidebar").get_by_role("button", name="Accounts & capital").click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    check(f"1R today {one_r} (at the open)" in dlg.inner_text(), "ST3: Accounts' 1R is the sidebar's")
    dlg.get_by_role("button", name="Done").click(); pg.wait_for_timeout(200)

    # ── DB1: the review nudge once: the bar; not in Needs you; the bell counts the rest ──
    check(pg.locator("[data-review-bar]").count() == 1, "DB1: the review bar shows")
    needs = pg.locator(".side-stack").inner_text()
    check("to review" not in needs and "Nothing else needs you" in needs, f"DB1: Needs you leaves the review to the bar ({needs[:120]!r})")
    bell = pg.locator("header [data-bell]").first.get_attribute("data-bell")
    check(bell == "0", f"DB1: the bell doesn't count the review the bar already shows ({bell!r})")
    nav(pg, "Trades")
    chip = pg.locator("[data-needs-review]").inner_text()
    check(re.search(r"\d+ · \d+ since ", chip) is not None, f"DB1: the chip says both counts ({chip!r})")

    # ── JR7: the journal's period control is the dashboard's, remembered on its own (in Filters, JR5) ──
    pg.locator("[data-filters]").click(); pg.wait_for_timeout(150)
    opts = pg.get_by_role("group", name="Dates").get_by_role("button").all_inner_texts()
    check(opts == ["Today", "Week", "Month", "3M", "YTD", "All", "Custom"], f"JR7: the same choices in the same order ({opts})")
    pg.get_by_role("group", name="Dates").get_by_role("button", name="Week").click(); pg.wait_for_timeout(200)
    nav(pg, "Dashboard"); nav(pg, "Trades")
    check(pg.locator("[data-filters]").inner_text().strip() == "Filters · 1", "JR5: a period other than All counts as a filter on")
    pg.locator("[data-filters]").click(); pg.wait_for_timeout(150)
    on = pg.get_by_role("group", name="Dates").locator("[aria-pressed='true']").inner_text()
    check(on == "Week", f"JR7: the journal remembers its own choice ({on})")
    pg.get_by_role("group", name="Dates").get_by_role("button", name="All").click(); pg.wait_for_timeout(200)
    pg.locator("[data-filters]").click(); pg.wait_for_timeout(150)

    # ── JR8: one bias line on a trade, the rest a tap away ──
    row = open_trade(pg.locator("[data-trade-id='tb']"), wait=300)   # the bias: under More (JR2)
    check(row.locator("[data-bias-row]").count() == 0 and row.locator("[data-bias-more]").count() == 1, "JR8: the bias is one line, details folded")
    check(row.locator("[data-bias-set]").count() == 1, "JR8: nothing set: a link to the weekly review")
    row.locator("[data-bias-more]").click(); pg.wait_for_timeout(150)
    check(row.locator("[data-bias-row='Macro']").count() == 1 and row.locator("[data-bias-row='Weekly']").count() == 1 and row.locator("[data-bias-row='LTF']").count() == 1, "JR8: monthly, weekly and LTF a tap away")

    # ── DB2 / DB3 / DB4 / DB9 on the dashboard ──
    nav(pg, "Dashboard")
    pg.get_by_role("group", name="Period").get_by_role("button", name="Month").click(); pg.wait_for_timeout(300)
    eq = pg.locator(".nsf-card").filter(has_text="Equity curve").first
    check("this month" in eq.inner_text(), "DB2: the equity curve follows the period")
    eq.get_by_role("group", name="Equity curve range").get_by_role("button", name="All time").click(); pg.wait_for_timeout(300)
    check("all time" in eq.inner_text(), "DB2: …with an All time switch")
    check(nsf(pg, "settings") is not None and pg.evaluate("JSON.parse(localStorage.getItem('nsf_eq_all'))") is True, "DB2: the switch is remembered")
    eq.get_by_role("group", name="Equity curve range").get_by_role("button", name="This month").click(); pg.wait_for_timeout(200)
    check(re.search(r"Adherence\s*[\d—]+%?\s*all time", side(pg)) is not None, "DB2: the sidebar's adherence names its period")
    streaks = pg.locator(".nsf-card").filter(has_text="Streaks").first.inner_text()
    check(re.search(r"\d+(W|L)\b", streaks) is None and re.search(r"\d+ (wins?|loss(es)?)", streaks), f"DB4: streaks in words ({streaks!r})")
    kpi = pg.locator("[data-result-run]")
    col = kpi.locator(".v").evaluate("e => getComputedStyle(e).color")
    check(kpi.count() == 1 and "1 loss in a row" not in kpi.inner_text(), f"DB9: the last result said plainly ({kpi.inner_text()!r})")
    check(col not in ("rgb(244, 114, 114)",), f"DB9: in a neutral colour ({col})")
    side_streak = int(re.search(r"Clean streak\s*\n?\s*(\d+)", side(pg)).group(1))
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Discipline").click(); pg.wait_for_timeout(300)
    disc = pg.locator(".nsf-card").filter(has_text="Adherence").first.inner_text()
    dash_streak = int(re.search(r"Clean streak\s*\n?\s*(\d+)", disc).group(1))
    # newest first: Offline at 12:00 and Kite at 11:00 are clean, the 09:30 one isn't (sorting by day alone read 0)
    check(side_streak == dash_streak == 2, f"DB3: one clean streak, sidebar {side_streak} = Discipline {dash_streak} (= 2)")

    # ── DB8 + VD3: Breakdown ──
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Breakdown").click(); pg.wait_for_timeout(300)
    best = pg.locator("[data-best-worst='Best']").inner_text()
    check("−" not in best, f"DB8: Best lists only winners ({best!r})")
    check(pg.locator("[data-charges-account='Offline']").count() == 1 and "its own commission" in pg.locator("[data-charges-account='Offline']").inner_text(), "DB8: Offline's commission on its own line")
    check(pg.locator("[data-charges-account='Kite']").count() == 1 and "Zerodha" in pg.locator("[data-charges-account='Kite']").inner_text(), "DB8: Kite's charges as Zerodha's")
    holes = pg.evaluate("""() => { const g = [...document.querySelectorAll('.g2')].find(x => x.querySelector('[data-best-worst]')); if (!g) return null;
      const cols = getComputedStyle(g).gridTemplateColumns.split(' ').length, kids = [...g.children];
      const last = kids[kids.length - 1], r = last.getBoundingClientRect(), gr = g.getBoundingClientRect();
      return { cols, full: Math.abs(r.width - gr.width) < 2, n: kids.length }; }""")
    check(holes and holes["full"], f"VD3: a breakdown card without a partner spans the row ({holes})")
    pg.get_by_role("group", name="Dashboard section").get_by_role("button", name="Overview").click(); pg.wait_for_timeout(300)

    # ── DB7: no Your money card without payouts or fees ──
    check(pg.locator(".nsf-card").filter(has_text="Your money").count() == 0, "DB7: no Your money card that repeats the hero")

    # ── LG1 + LG4: the calculator ──
    nav(pg, "Calculator")
    risk = pg.locator("[data-open-risk]")
    check("Unknown" in risk.inner_text() and "2 open, no stop: risk unknown" in risk.inner_text(), f"LG1: open risk without stops is unknown ({risk.inner_text()!r})")
    check("Today · Kite" in pg.inner_text("main") and "Kite's 3% daily limit" in pg.inner_text("main"), "LG4: Today names the account")
    pg.get_by_label("Entry").first.fill("72000"); pg.get_by_label("Stop loss").first.fill("71900"); pg.wait_for_timeout(200)
    check("Contract value" in pg.locator("[data-stat='contract']").inner_text(), "LG4: the contract's value, not capital needed")
    risk.locator("[data-no-stop]").click(); pg.wait_for_timeout(200)
    f = pg.locator("[data-add-stop='tp1']")
    f.get_by_role("spinbutton").fill("72300"); pg.wait_for_timeout(100)
    check("Past entry: locks in" in f.inner_text() and f.get_by_role("button", name="Save stop").is_enabled(), "LG1 (#70): a stop past the entry is a trailed one, said so, not refused")
    f.get_by_role("spinbutton").fill("71900"); f.get_by_role("button", name="Save stop").click(); pg.wait_for_timeout(300)
    t1 = next(t for t in nsf(pg, "trades") if t["id"] == "tp1")
    check(t1["stopLoss"] == "71900", "LG1: the stop is saved on the open position")
    txt = pg.locator("[data-open-risk]").inner_text()
    check("1 open, no stop" in txt and "Unknown" not in txt and "at least" in txt, f"LG1: one known, one still unknown ({txt!r})")

    # ── LG6: import only imports; Settings → Your data, with counts that add up ──
    nav(pg, "Import")
    main = pg.inner_text("main")
    check("Danger zone" not in main and "Export backup" not in main and "Re-check behaviour flags" not in main, "LG6: no backup or clearing on Import")
    pg.locator("[data-data-pointer]").get_by_role("button").click(); pg.wait_for_timeout(500)
    top = pg.evaluate("document.getElementById('your-data').getBoundingClientRect().top")
    check(0 <= top < 1000 - 250, f"LG6: the link opens Settings at Your data, in view ({top:.0f}px)")
    dt_ = pg.locator("[data-data-tools]")
    nums = [int(x) for x in re.findall(r"\n(\d+)\n?", "\n" + dt_.locator(".g4").inner_text() + "\n")]
    check(len(nums) >= 3 and nums[0] == sum(nums[1:]), f"LG6: the counts add up ({nums})")
    check(dt_.get_by_role("button", name="Clear everything").count() == 1 and dt_.get_by_role("button", name="Re-check behaviour flags").count() == 1, "LG6: clearing and re-checking live in Settings")
    pg.get_by_role("dialog", name="Settings").get_by_role("button", name="Close").click(); pg.wait_for_timeout(200)

    # ── Prop: DB10 $, LG2 the calculator on the account in view, DB6 a quiet period, DB11 the target ──
    pg.locator("nav.sidebar").get_by_role("group", name="World").get_by_role("button", name="Prop").click(); pg.wait_for_timeout(400)
    sw = pg.locator("header.topbar").get_by_role("group", name="Show amounts as").get_by_role("button").all_inner_texts()
    check(sw[0] == "$", f"DB10: Prop's amounts switch reads $ ({sw})")
    pg.get_by_role("button", name="FN Lite 50K").first.click(); pg.wait_for_timeout(400)
    check(pg.locator("[data-empty-period]").count() == 1 and "last on" in pg.locator("[data-empty-period]").inner_text(), "DB6: a quiet month is one line, with the last trade's day")
    check(pg.locator(".tiles").count() == 0 and pg.locator("section.hero").count() == 0, "DB6: no $0 hero and empty tiles")
    made = pg.locator("[data-made]").inner_text()
    check(re.search(r"7\.4% made of 8%", made) is not None, f"DB11: the target as what's made of it ({made!r})")
    pg.locator("[data-empty-period]").get_by_role("button", name="Show all time").click(); pg.wait_for_timeout(300)
    check(pg.locator("section.hero").count() == 1, "DB6: Show all time brings the figures back")
    pg.get_by_role("group", name="Period").get_by_role("button", name="Month").click(); pg.wait_for_timeout(200)
    nav(pg, "Calculator")
    pressed = pg.locator(".nsf-chip[aria-pressed='true']").all_inner_texts()
    check("FN Lite 50K" in pressed, f"LG2: the prop calculator opens on the account in view ({pressed})")
    pg.locator("nav.sidebar").get_by_role("group", name="World").get_by_role("button", name="Personal").click(); pg.wait_for_timeout(300)

    # ── PH1 / PH3 / ST4 on a phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    strip = ph.locator("[data-risk='strip']")
    st = strip.text_content()  # as written; the phone shows the labels in capitals
    check("Today" in st and "Room" in st and re.search(r"At risk|Risk", st) and re.search(r"Cap(ital)?", st), f"PH1: the strip shows today, room and what's at risk ({st!r})")
    check(re.search(r"Today\s*[−+]₹", st), f"PH1: on ₹ the strip reads in ₹, capital hidden or not ({st!r})")
    # two trades are open with no stop: Room can't be worked out, so it says so rather than show a figure (#84 3d)
    check(re.search(r"Room(\s*·\s*week)?\s*—", st) and "without a stop" in (strip.locator("[data-strip-room]").get_attribute("title") or ""), f"PH1: Room shows — while open trades have no stop ({st!r})")
    ph.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('R'))"); ph.reload(); ready(ph); ph.wait_for_timeout(500)
    st = strip.text_content()  # as written; the phone shows the labels in capitals
    check(re.search(r"Today\s*[−+][\d.]+R", st) and re.search(r"Room(\s*·\s*week)?\s*—", st) and "₹" not in re.split(r"At risk|Risk", st)[0].split("•")[-1].split("Room")[1], f"…and on R, all in R ({st!r})")
    ph.evaluate("localStorage.setItem('nsf_hide', JSON.stringify('numbers'))"); ph.reload(); ready(ph); ph.wait_for_timeout(500)
    strip.get_by_role("button", name="Show capital").click(); ph.wait_for_timeout(200)
    st = strip.text_content()  # as written; the phone shows the labels in capitals
    check(re.search(r"Today\s*[−+]₹", st) and re.search(r"Room(\s*·\s*week)?\s*—", st) and re.search(r"(At risk|Risk)\s*(₹|—)", st), f"PH1: shown, in rupees ({st!r})")
    sw_ = ph.locator("[data-strip-day]").bounding_box()
    check(sw_["x"] + sw_["width"] <= 390 and ph.evaluate("document.documentElement.scrollWidth") <= 390, "PH1: the strip fits a 390px phone")
    saved = ph.evaluate("localStorage.getItem('nsf_period')")
    ph.locator("[data-strip-day]").click(); ph.wait_for_timeout(400)
    check(ph.get_by_role("group", name="Period").locator("[aria-pressed='true']").inner_text() == "Today", "PH1: tapping the day opens today")
    check(ph.evaluate("localStorage.getItem('nsf_period')") == saved, "PH1: …without changing the period the dashboard remembers")
    hs = ph.evaluate("""() => ({ world: Math.min(...[...document.querySelectorAll('.topbar .world-switch button')].map(b => b.getBoundingClientRect().height)),
      seg: Math.min(...[...document.querySelectorAll('[aria-label="Period"] button')].map(b => b.getBoundingClientRect().height)),
      icon: Math.min(...[...document.querySelectorAll('.topbar .nsf-icon-btn')].map(b => b.getBoundingClientRect().height)) })""")
    check(all(v >= 44 for v in hs.values()), f"PH3: 44px on the phone ({hs})")
    ph.locator(".tabbar").get_by_role("button", name="Trades").click(); ph.wait_for_timeout(300)
    check(ph.evaluate("document.documentElement.scrollWidth") <= 390, "PH3/JR7: the journal's seven period buttons fit the phone")
    chips = ph.evaluate("Math.min(...[...document.querySelectorAll('main .nsf-chip')].map(b => b.getBoundingClientRect().height))")
    check(chips >= 44, f"PH3: chips 44px ({chips})")
    ph.close()
    finish(errs)
