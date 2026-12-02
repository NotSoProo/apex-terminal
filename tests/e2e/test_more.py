"""More (#84, phase 2): Offline moves out of Personal's chips into More (the rail on a computer, the header's ⋯ on a
phone), and Personal's All still counts Kite + Offline. NSF² Learn keeps its plain Settings button (test_learn).
Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset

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

    # ── Computer: Offline in the rail, under More ──
    pg = b.new_page(viewport={"width": 1366, "height": 900}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    nav = lambda name: (pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^" + name)).first.click(), pg.wait_for_timeout(400))
    nav("Trades")
    check(chips(pg) == ["All", "Kite"], f"Personal's chips: All · Kite, no Offline ({chips(pg)})")
    main = pg.inner_text("main")
    check("KITEGOLD" in main and "OFFGOLD" in main, "Personal's All still lists Kite and Offline trades")
    rail = pg.locator("nav.sidebar")
    check("More" in rail.inner_text() and rail.locator("[data-nav-offline]").count() == 1, "the rail has More → Offline")
    rail.locator("[data-nav-offline]").click(); pg.wait_for_timeout(500)
    check(chips(pg) == ["All", "Kite", "Offline"] and pressed(pg) == "Offline", f"Offline opens on its own view, its chip shown while you're on it ({chips(pg)})")
    main = pg.inner_text("main")
    check("OFFGOLD" in main and "KITEGOLD" not in main, "…listing only Offline's trades, on the page you were on (the journal)")
    check(rail.locator("[data-nav-offline]").get_attribute("aria-current") == "true", "the rail marks Offline while you're on it")
    nav("Import"); rail.locator("[data-nav-offline]").click(); pg.wait_for_timeout(500)
    check(pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Dashboard")).get_attribute("aria-current") == "page", "from another page, Offline opens its dashboard")
    pg.locator('[aria-label="Account filter"]').get_by_role("button", name="All", exact=True).click(); pg.wait_for_timeout(300)
    check(chips(pg) == ["All", "Kite"], "back on All, the Offline chip goes")
    axe(pg, "rail with More")
    pg.close()

    # ── Phone: the header's ⋯ holds Offline and Settings ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    hdr = ph.locator("header")
    check(hdr.get_by_role("button", name="More").count() == 1 and hdr.get_by_role("button", name="Settings").count() == 0, "the phone header has More in place of Settings")
    hdr.get_by_role("button", name="More").click(); ph.wait_for_timeout(300)
    dlg = ph.get_by_role("dialog", name="More")
    items = dlg.locator("[data-more]").all_inner_texts()
    check(len(items) == 2 and items[0].startswith("Offline") and items[1].startswith("Settings"), f"More: Offline, then Settings ({items})")
    axe(ph, "More on a phone")
    dlg.locator('[data-more="offline"]').click(); ph.wait_for_timeout(500)
    check(ph.get_by_role("dialog", name="More").count() == 0, "picking one closes More")
    check(pressed(ph) == "Offline", "Offline opens on the phone too")
    hdr.get_by_role("button", name="More").click(); ph.wait_for_timeout(300)
    check(ph.locator('[data-more="offline"]').get_attribute("aria-current") == "page", "More marks Offline while you're on it")
    ph.locator('[data-more="settings"]').click(); ph.wait_for_timeout(400)
    check(ph.get_by_role("dialog", name="Settings").count() == 1, "More → Settings opens Settings")
    ph.keyboard.press("Escape"); ph.wait_for_timeout(300)

    # Offline archived: nothing to put under More, so the phone keeps the plain Settings button and the rail no More
    ph.evaluate("() => { const s = JSON.parse(localStorage.getItem('nsf_settings')); s.accounts = { Offline: { archived: true } }; localStorage.setItem('nsf_settings', JSON.stringify(s)); }")
    ph.reload(); ready(ph); ph.wait_for_timeout(700)
    check(ph.locator("header").get_by_role("button", name="Settings").count() == 1 and ph.locator("header").get_by_role("button", name="More").count() == 0, "Offline archived: Settings back in the header")
    ph.close()

    check(not errs, f"no page errors ({errs[:2]})")
    b.close()
finish()
