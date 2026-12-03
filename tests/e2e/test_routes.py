"""Real addresses for each screen (#84 phase 3b): the address follows the screen, Back and Forward move between screens
(not through every account chip), an address opens its screen (a link, a refresh), "/" opens where you left off, and
the #add and Kite-login links still work on any address. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, check, finish, ist_today, launch, ready, reset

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
def chip(pg): return pg.locator('[aria-label="Account filter"] [aria-pressed="true"]').inner_text()
def back(pg): pg.go_back(); pg.wait_for_timeout(500)
def fwd(pg): pg.go_forward(); pg.wait_for_timeout(500)

with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1366, "height": 900}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav = lambda name: (pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + name)).first.click(), pg.wait_for_timeout(450))
    check(path(pg) == "/personal/dashboard", f"'/' opens the dashboard, and the address says so ({path(pg)})")
    nav("Trades")
    check(path(pg) == "/personal/trades" and title(pg) == "Trades", f"the journal: /personal/trades ({path(pg)})")
    # a chip only updates the address: Back goes to the last screen, not the last chip
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="Kite", exact=True).click(); pg.wait_for_timeout(400)
    check(path(pg) == "/personal/trades/Kite", f"picking Kite: /personal/trades/Kite ({path(pg)})")
    pg.locator('[aria-label="World"]').first.get_by_role("button", name="Prop", exact=True).click(); pg.wait_for_timeout(450)
    check(path(pg) == "/prop/trades", f"Prop: /prop/trades ({path(pg)})")
    nav("Import")
    check(path(pg) == "/prop/import" and title(pg) == "Import", "Import in Prop")
    back(pg)
    check(path(pg) == "/prop/trades" and title(pg) == "Trades" and pg.locator("[data-world=prop]").count() == 1, f"Back: the prop journal ({path(pg)})")
    back(pg)
    check(path(pg) == "/personal/trades/Kite" and title(pg) == "Trades" and pg.locator("[data-world=personal]").count() == 1 and chip(pg) == "Kite",
          f"Back again: Personal's journal on Kite, as it was left ({path(pg)})")
    back(pg)
    check(path(pg) == "/personal/dashboard" and title(pg) == "Dashboard", f"…then the dashboard: the chip was never a step ({path(pg)})")
    fwd(pg)
    check(path(pg) == "/personal/trades/Kite" and title(pg) == "Trades", "Forward goes the other way")
    nav("Calculator")
    check(path(pg) == "/personal/calculator", "a new step after Forward")
    back(pg)
    check(path(pg) == "/personal/trades/Kite", "and Back from it")
    nav("Daily review")
    check(path(pg) == "/personal/review", "Daily review: /personal/review")

    # a nudge that opens a page (the Offline link under More) is a step too
    nav("Dashboard")
    pg.locator("nav.sidebar [data-nav-offline]").click(); pg.wait_for_timeout(450)
    check(path(pg) == "/personal/dashboard/Offline" and chip(pg) == "Offline", f"Offline: /personal/dashboard/Offline ({path(pg)})")

    # an address opens its screen, a refresh keeps it
    pg.goto(ROOT + "/prop/trades/FundingPips"); ready(pg); pg.wait_for_timeout(700)
    check(title(pg) == "Trades" and pg.locator("[data-world=prop]").count() == 1 and chip(pg) == "FundingPips 100K", "a link to /prop/trades/FundingPips opens that journal")
    check("EURUSD" in pg.inner_text("main") and "KITEGOLD" not in pg.inner_text("main"), "…with only that account's trades")
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
    check(path(pg) == "/prop/trades/FundingPips" and title(pg) == "Trades", "a refresh stays there")
    pg.goto(ROOT + "/personal/import"); ready(pg); pg.wait_for_timeout(600)
    check(title(pg) == "Import" and pg.locator("[data-world=personal]").count() == 1, "/personal/import")
    # "/" opens where you left off; an address that names no screen too, and the address is put right
    pg.goto(BASE); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/personal/import" and title(pg) == "Import", f"'/' opens the last screen ({path(pg)})")
    pg.goto(ROOT + "/personal/nowhere"); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/personal/import" and title(pg) == "Import", f"an address that names no screen: the last screen, address put right ({path(pg)})")
    pg.goto(ROOT + "/prop/dashboard/no-such-account"); ready(pg); pg.wait_for_timeout(600)
    check(title(pg) == "Dashboard" and pg.locator("[data-world=prop]").count() == 1, "an account that doesn't exist: the world's dashboard still opens")
    check(path(pg) == "/prop/dashboard", f"…and the address names what's shown, the overview ({path(pg)})")
    pg.goto(ROOT + "/personal/trades/FundingPips"); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/personal/trades" and chip(pg) == "All", f"another world's account: Personal's overview, address put right ({path(pg)})")
    pg.goto(ROOT + "/personal/trades/ExnessUSD"); ready(pg); pg.wait_for_timeout(600)
    check(path(pg) == "/personal/trades" and chip(pg) == "All", f"an archived account (Exness): the overview ({path(pg)})")
    # Back onto an address the app can't show as it is (archived Exness): put right, and the next screen is still a step
    pg.evaluate("() => { history.pushState(null, '', '/personal/trades/ExnessUSD'); history.pushState(null, '', '/personal/trades#main'); }")
    back(pg)
    check(path(pg) == "/personal/trades" and chip(pg) == "All", f"Back onto it: the address put right ({path(pg)})")
    nav("Import")
    check(path(pg) == "/personal/import", "then a new screen…")
    back(pg)
    check(path(pg) == "/personal/trades" and title(pg) == "Trades", f"…is still a step Back goes through ({path(pg)})")
    # #add (the home-screen link) opens quick add on any address; it isn't a step of its own
    pg.goto(ROOT + "/prop/trades#add"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator(".qa").count() == 1, "#add on an address opens quick add")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(path(pg) == "/prop/trades" and "#add" not in pg.url, f"closing it leaves the address clean ({pg.url})")
    nav("Import"); back(pg)
    check(path(pg) == "/prop/trades" and title(pg) == "Trades", "Back after it still moves between screens")
    pg.close()

    # Phone: the tabs and the world switch take steps too
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    tabs = ph.locator("nav.tabbar")
    tabs.get_by_role("button", name=re.compile("^Trades")).click(); ph.wait_for_timeout(450)
    tabs.get_by_role("button", name=re.compile("^Calc")).click(); ph.wait_for_timeout(450)
    check(path(ph) == "/personal/calculator", f"phone: /personal/calculator ({path(ph)})")
    back(ph)
    check(path(ph) == "/personal/trades" and tabs.get_by_role("button", name=re.compile("^Trades")).get_attribute("aria-current") == "page", "phone Back: the journal tab")
    ph.close()

    # NSF² Learn-like: a device that's Prop only puts a Personal address right
    pl = b.new_page(viewport={"width": 1366, "height": 900}); pl.on("pageerror", lambda e: errs.append(str(e)))
    seed(pl)
    pl.evaluate("() => localStorage.setItem('nsf_cloud_info', JSON.stringify({ role: 'member', member: 'x' }))")
    pl.goto(ROOT + "/personal/trades"); ready(pl); pl.wait_for_timeout(700)
    check(path(pl) == "/prop/trades" and pl.locator("[data-world=prop]").count() == 1, f"Prop only: /personal/trades becomes /prop/trades ({path(pl)})")
    pl.close()
    check(not errs, f"no page errors ({errs[:2]})")
    b.close()
finish()
