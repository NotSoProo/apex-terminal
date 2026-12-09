"""The new layout's frame (#84 4a): the rail on a computer and the dock on a phone hold the five tabs; Offline, Tools,
Students, Data, Accounts and Settings sit in the rail or in More (the phone header's ⋯). Offline has its own page, and
Today's journal still counts Kite + Offline. Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, go

D = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).date() - dt.timedelta(days=1)
T = lambda i, plat, name, pnl: {"id": i, "source": "manual", "platform": plat, "market": "MCX Gold Mini", "stockName": name, "direction": "Long", "entry": "72000",
                                "exitPrice": "72100", "stopLoss": "71900", "qty": "1", "multiplier": 10, "status": "Closed", "pnl": pnl, "date": D.isoformat(),
                                "exitDate": D.isoformat(), "entryTime": "10:00", "exitTime": "11:00", "segment": "COM", "grade": "A"}
SEED = [T("k1", "Kite", "KITEGOLD", 1000), T("o1", "Offline", "OFFGOLD", 1000)]
SETTINGS = {"totalCapital": 1000000, "defaultRiskPct": 1}

def seed(pg):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, n]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('personal')); localStorage.setItem('nsf_period', JSON.stringify('all')); eval(n); }""", [SEED, SETTINGS, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)

chips = lambda pg: pg.locator('[aria-label="Account filter"]').get_by_role("button").all_inner_texts()
pressed = lambda pg: pg.locator('[aria-label="Account filter"] [aria-pressed="true"]').inner_text()

with sync_playwright() as p:
    b = launch(p); errs = []

    # ── Computer: the rail's tabs, then Offline, Tools, Students, Data (#84 4a) ──
    pg = b.new_page(viewport={"width": 1366, "height": 900}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    rail = pg.locator("nav.rail")
    names = [x.split("\n")[0].strip() for x in rail.locator("[data-rail]").all_inner_texts()]
    check(names[:5] == ["Today", "Invest", "Kite", "Prop", "Review"] and names[5:] == ["Offline", "Tools", "Students", "Data"], f"the rail: five tabs, then Offline, Tools, Students, Data ({names})")
    go(pg, "Trades")
    check(chips(pg) == ["All", "Kite"], f"Today's journal: your ₹ books, no Offline chip ({chips(pg)})")
    main = pg.inner_text("main")
    check("KITEGOLD" in main and "OFFGOLD" in main, "your ₹ books together still list Kite and Offline trades")
    rail.locator('[data-rail="offline"]').click(); pg.wait_for_timeout(500)
    check(pressed(pg) == "Offline" and pg.locator("h1.page-title").inner_text() == "Offline", f"Offline opens on its own page ({chips(pg)})")
    main = pg.inner_text("main")
    check("OFFGOLD" in main and "KITEGOLD" not in main, "…listing only Offline's trades, on the page you were on (the journal)")
    check(rail.locator('[data-rail="offline"]').get_attribute("aria-current") == "page", "the rail marks Offline while you're on it")
    go(pg, "Import"); rail.locator('[data-rail="offline"]').click(); pg.wait_for_timeout(500)
    check(pg.locator('[data-book="Offline"]').count() == 1 and pg.url.endswith("/offline"), "from another page, Offline opens its page (#84 4b)")
    go(pg, "Today")
    check(pg.locator("[data-today]").count() == 1 and pg.locator('[aria-label="Account filter"]').count() == 0, "Today: every book at a glance, no chips (#84 4d)")
    rail.locator('[data-rail="tools"]').click(); pg.wait_for_timeout(400)
    tiles = pg.locator("[data-tools-page] [data-tool]").all_inner_texts()
    check([t.strip() for t in tiles] == ["Calculator", "Options", "Prop"], f"Tools: Calculator, Options, Prop ({tiles})")
    pg.locator('[data-tools-page] [data-tool="options"]').click(); pg.wait_for_timeout(400)
    check(pg.get_by_role("group", name="Calculator").locator('[aria-pressed="true"]').inner_text() == "Options" and pg.url.endswith("/tools/options"), "Options opens the calculator on Options, at its own address (#84 4f)")
    axe(pg, "the rail")
    pg.close()

    # ── Phone: the dock's five tabs; the header's ⋯ holds the rest ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    tabs = [x.split("\n")[0].strip() for x in ph.locator("nav.dock [data-tab]").all_inner_texts()]
    check(tabs == ["Today", "Invest", "Kite", "Prop", "Review"], f"the dock: Today, Invest, Kite, Prop, Review ({tabs})")
    sizes = ph.evaluate("[...document.querySelectorAll('nav.dock [data-tab]')].map(b => b.getBoundingClientRect().height)")
    check(min(sizes) >= 44, f"the dock's tabs are at least 44px ({sizes})")
    hdr = ph.locator("header")
    hdr.get_by_role("button", name="More").click(); ph.wait_for_timeout(300)
    dlg = ph.get_by_role("dialog", name="More")
    items = [x.split("\n")[0].strip() for x in dlg.locator("[data-more]").all_inner_texts()]
    check(items == ["Offline", "Students", "Data", "Accounts & capital", "Settings"], f"More: Offline, Students, Data, Accounts & capital, Settings ({items})")
    check([t.strip() for t in dlg.locator("[data-tool]").all_inner_texts()] == ["Calculator", "Options", "Prop"], "…and the tools")
    axe(ph, "More on a phone")
    dlg.locator('[data-more="offline"]').click(); ph.wait_for_timeout(500)
    check(ph.get_by_role("dialog", name="More").count() == 0, "picking one closes More")
    check(ph.locator('[data-book="Offline"]').count() == 1 and ph.url.endswith("/offline"), "Offline opens on the phone too")
    hdr.get_by_role("button", name="More").click(); ph.wait_for_timeout(300)
    ph.locator('[data-more="settings"]').click(); ph.wait_for_timeout(400)
    check(ph.get_by_role("dialog", name="Settings").count() == 1, "More → Settings opens Settings")
    ph.keyboard.press("Escape"); ph.wait_for_timeout(300)

    # Offline archived: More has no Offline row
    ph.evaluate("() => { const s = JSON.parse(localStorage.getItem('nsf_settings')); s.accounts = { Offline: { archived: true } }; localStorage.setItem('nsf_settings', JSON.stringify(s)); localStorage.setItem('nsf_views', JSON.stringify({ personal: 'All', prop: 'Prop' })); }")
    ph.reload(); ready(ph); ph.wait_for_timeout(700)
    hdr.get_by_role("button", name="More").click(); ph.wait_for_timeout(300)
    check(ph.locator('[data-more="offline"]').count() == 0 and ph.locator('[data-more="settings"]').count() == 1, "Offline archived: no Offline row, Settings still there")
    ph.close()

    check(not errs, f"no page errors ({errs[:2]})")
    b.close()
finish()
