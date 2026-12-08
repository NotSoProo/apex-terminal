"""Real addresses for each screen (#84 phase 3b, the new layout's in 4a: /today, /kite, /prop/<account>, /review…): the
address follows the screen, Back and Forward move between screens (not through every prop account picked), the old
addresses still open their screen, an address opens its screen (a link, a refresh), "/" opens where you left off, and
the #add and Kite-login links still work on any address. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, check, finish, ist_today, launch, ready, reset, go, tab, more

D = ist_today().isoformat()
def T(i, plat, sym, pnl, cur=None):
    t = {"id": i, "source": "manual", "platform": plat, "market": sym, "stockName": sym, "direction": "Long", "entry": "100", "exitPrice": "101",
         "qty": "1", "multiplier": 1, "status": "Closed", "pnl": pnl, "date": D, "exitDate": D, "entryTime": "10:00", "grade": "A"}
    if cur: t["cur"] = cur
    return t
SEED = [T("k1", "Kite", "KITEGOLD", 1000), T("o1", "Offline", "OFFGOLD", 500), T("f1", "FundingPips", "EURUSD", 50, "$")]
SETTINGS = {"totalCapital": 1000000, "accounts": {"FundingPips": {"name": "FundingPips 100K", "size": 100000, "phase": "p1"}}}
ROOT = BASE.rstrip("/")
path = lambda pg: re.sub(r"^https?://[^/]+", "", pg.url)
errs = []

def seed(pg, at=""):
    pg.goto(BASE); reset(pg)
    pg.evaluate("([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s)); eval(n); }", [SEED, SETTINGS, NO_NUDGES])
    pg.goto(ROOT + at if at else BASE); ready(pg); pg.wait_for_timeout(700)

def title(pg): return pg.locator("h1.page-title").inner_text()
# the account in view: a book's page (#84 4b) is its book; elsewhere the pressed chip
def chip(pg): return pg.locator("[data-book]").get_attribute("data-book") if pg.locator("[data-book]").count() else pg.locator('[aria-label="Account filter"] [aria-pressed="true"]').inner_text()
def back(pg): pg.go_back(); pg.wait_for_timeout(500)
def fwd(pg): pg.go_forward(); pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1366, "height": 900}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav = lambda name: go(pg, name)
    check(path(pg) == "/today" and title(pg) == "Today", f"'/' opens Today, and the address says so ({path(pg)})")
    nav("Trades")
    check(path(pg) == "/today/trades", f"its journal: /today/trades ({path(pg)})")
    tab(pg, "Kite")
    check(path(pg) == "/kite" and title(pg) == "Kite", f"Kite: /kite ({path(pg)})")
    nav("Trades")
    check(path(pg) == "/kite/trades" and chip(pg) == "Kite", f"its journal: /kite/trades ({path(pg)})")
    tab(pg, "Prop"); nav("Trades")
    check(path(pg) == "/prop/trades", f"Prop's journal: /prop/trades ({path(pg)})")
    # a prop account only updates the address: Back goes to the last screen, not the last account
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="FundingPips 100K", exact=True).click(); pg.wait_for_timeout(400)
    check(path(pg) == "/prop/trades/FundingPips", f"picking an account: /prop/trades/FundingPips ({path(pg)})")
    nav("Import")
    check(path(pg) == "/data" and title(pg) == "Data", "Data: /data")
    back(pg)
    check(path(pg) == "/prop/trades/FundingPips" and pg.locator("[data-world=prop]").count() == 1 and chip(pg) == "FundingPips 100K", f"Back: the prop journal on the account ({path(pg)})")
    back(pg)
    check(path(pg) == "/prop" and title(pg) == "Prop", f"…then Prop: the account was never a step ({path(pg)})")
    back(pg)
    check(path(pg) == "/kite/trades" and pg.locator("[data-world=personal]").count() == 1 and chip(pg) == "Kite", f"Back again: Kite's journal ({path(pg)})")
    fwd(pg)
    check(path(pg) == "/prop" and title(pg) == "Prop", "Forward goes the other way")
    nav("Calculator")
    check(path(pg) == "/tools/prop", f"from Prop, the calculator is the prop one: /tools/prop ({path(pg)})")
    back(pg)
    check(path(pg) == "/tools", "Back: Tools, the step it came through")
    back(pg)
    check(path(pg) == "/prop", "and Back again: Prop")
    tab(pg, "Invest")
    check(path(pg) == "/invest" and title(pg) == "Invest", "Invest: /invest")
    nav("Daily review")
    check(path(pg) == "/review" and title(pg) == "Review", "Review: /review")
    more(pg, "offline")
    check(path(pg) == "/offline" and chip(pg) == "Offline", f"Offline: /offline ({path(pg)})")
    more(pg, "tools")
    check(path(pg) == "/tools" and title(pg) == "Tools", "Tools: /tools")

    # an address opens its screen, a refresh keeps it
    pg.goto(ROOT + "/prop/trades/FundingPips"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-world=prop]").count() == 1 and chip(pg) == "FundingPips 100K", "a link to /prop/trades/FundingPips opens that journal")
    check("EURUSD" in pg.inner_text("main") and "KITEGOLD" not in pg.inner_text("main"), "…with only that account's trades")
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
    check(path(pg) == "/prop/trades/FundingPips", "a refresh stays there")
    pg.goto(ROOT + "/offline/trades"); ready(pg); pg.wait_for_timeout(600)
    check(title(pg) == "Offline" and "OFFGOLD" in pg.inner_text("main") and "KITEGOLD" not in pg.inner_text("main"), "/offline/trades")
    # the addresses before the new layout still open their screen, at its new address
    for old, new in [("/personal/dashboard", "/today"), ("/personal/trades/Kite", "/kite/trades"), ("/prop/dashboard/FundingPips", "/prop/FundingPips"),
                     ("/personal/calculator", "/tools/calculator"), ("/prop/import", "/data"), ("/personal/review", "/review")]:
        pg.goto(ROOT + old); ready(pg); pg.wait_for_timeout(600)
        check(path(pg) == new, f"{old} opens {new} ({path(pg)})")
    # "/" opens where you left off; an address that names no screen too, and the address is put right
    pg.goto(ROOT + "/data"); ready(pg); pg.wait_for_timeout(600)
    pg.goto(BASE); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/data" and title(pg) == "Data", f"'/' opens the last screen ({path(pg)})")
    pg.goto(ROOT + "/kite/nowhere"); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/data", f"an address that names no screen: the last screen, address put right ({path(pg)})")
    pg.goto(ROOT + "/prop/no-such-account"); ready(pg); pg.wait_for_timeout(600)
    check(title(pg) == "Prop" and path(pg) == "/prop", f"an account that doesn't exist: Prop, the address put right ({path(pg)})")
    pg.goto(ROOT + "/prop/trades/ExnessUSD"); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/prop/trades" and chip(pg) == "All prop", f"another world's account: the overview ({path(pg)})")
    # Back onto an address the app can't show as it is: put right, and the next screen is still a step
    pg.evaluate("() => { history.pushState(null, '', '/prop/trades/ExnessUSD'); history.pushState(null, '', '/prop/trades#main'); }")
    back(pg)
    check(path(pg) == "/prop/trades" and chip(pg) == "All prop", f"Back onto it: the address put right ({path(pg)})")
    nav("Import")
    check(path(pg) == "/data", "then a new screen…")
    back(pg)
    check(path(pg) == "/prop/trades", f"…is still a step Back goes through ({path(pg)})")
    # #add (the home-screen link) opens quick add on any address; it isn't a step of its own
    pg.goto(ROOT + "/prop/trades#add"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator(".qa").count() == 1, "#add on an address opens quick add")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(path(pg) == "/prop/trades" and "#add" not in pg.url, f"closing it leaves the address clean ({pg.url})")
    nav("Import"); back(pg)
    check(path(pg) == "/prop/trades", "Back after it still moves between screens")
    pg.close()

    # Phone: the dock's tabs take steps too
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    tabs = ph.locator("nav.dock")
    tabs.get_by_role("button", name=re.compile("^Kite")).click(); ph.wait_for_timeout(450)
    tabs.get_by_role("button", name=re.compile("^Review")).click(); ph.wait_for_timeout(450)
    check(path(ph) == "/review", f"phone: /review ({path(ph)})")
    back(ph)
    check(path(ph) == "/kite" and tabs.get_by_role("button", name=re.compile("^Kite")).get_attribute("aria-current") == "page", "phone Back: the Kite tab")
    ph.close()

    # NSF² Learn-like: a device that's Prop only puts a Personal address right
    pl = b.new_page(viewport={"width": 1366, "height": 900}); pl.on("pageerror", lambda e: errs.append(str(e)))
    seed(pl)
    pl.evaluate("() => localStorage.setItem('nsf_cloud_info', JSON.stringify({ role: 'member', member: 'x' }))")
    pl.goto(ROOT + "/personal/trades"); ready(pl); pl.wait_for_timeout(700)
    check(path(pl) == "/prop/trades" and pl.locator("[data-world=prop]").count() == 1, f"Prop only: /personal/trades becomes /prop/trades ({path(pl)})")
    pl.goto(ROOT + "/kite"); ready(pl); pl.wait_for_timeout(700)
    check(path(pl) == "/prop" and pl.locator("[data-world=prop]").count() == 1, f"…and /kite becomes /prop ({path(pl)})")
    pl.close()
    check(not errs, f"no page errors ({errs[:2]})")
    b.close()
finish()
