"""UI audit Part 3: the dashboard's sections up top (DB5), a sidebar that fits a laptop screen (ST2), red kept for money
lost (VD1), entry and stop on the phone calculator's first screen (LG3), and a fresh copy that starts with your capital
(ST5). Made-up trades only."""
import datetime as dt, re, sys
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, axe, check, finish, launch, ready, reset, go
sys.path.insert(0, __file__.rsplit("/", 1)[0])
from _seed import build

S = build()
def seed(pg, data=S):
    pg.goto(BASE); reset(pg)
    pg.evaluate("([v, nudges]) => { for (const [k, x] of Object.entries(v)) localStorage.setItem(k, JSON.stringify(x)); eval(nudges); }", [data, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
top = lambda loc: loc.first.evaluate("e => e.getBoundingClientRect().top + scrollY")
red = lambda loc: loc.evaluate("e => { const c = getComputedStyle(e).color.match(/\\d+/g).map(Number); return c[0] > 170 && c[1] < 120 && c[2] < 120; }")
FOLD = """() => [...document.querySelectorAll('nav.rail > *, nav.rail .rail-foot > :not(.side-summary)')]
  .filter(e => { const r = e.getBoundingClientRect(); return r.height && r.bottom > innerHeight + 1; }).map(e => (e.innerText || '').trim().slice(0, 30))"""

with sync_playwright() as p:
    b = launch(p); errs = []
    # ── Laptop, a short screen ──
    pg = b.new_page(viewport={"width": 1366, "height": 768}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)
    tabs = pg.locator("[aria-label='Dashboard section']")
    # the header carries the mockups' 34px title and Dashboard · Trades now (#84 4a): about 40px more than before
    check(top(tabs) < 410, f"DB5: the sections are near the top, under the header's strip (#77) ({top(tabs):.0f}px)")
    check(pg.locator("nav.sidebar").evaluate("e => e.scrollHeight <= e.clientHeight + 1"), "ST2: the rail fits 768px without scrolling")
    check(pg.evaluate(FOLD) == [], f"ST2: nothing in the sidebar below the screen ({pg.evaluate(FOLD)})")
    side = pg.locator("nav.sidebar")
    check(side.get_by_role("button", name="Settings").is_visible() and side.get_by_role("button", name="Accounts & capital").is_visible(), "Settings and Accounts in view")
    check(side.locator("[data-side-stats]").count() == 1 and "Adherence" in side.locator("[data-side-stats]").inner_text(), "adherence and streak on one line")
    # the amounts switch is in the header now, and still works
    hdr = pg.locator("header.topbar").get_by_role("group", name="Show amounts as")
    check(hdr.count() == 1 and side.get_by_role("group", name="Show amounts as").count() == 0, "ST2: the amounts switch is in the header")
    hdr.get_by_role("button", name="R", exact=True).click(); pg.wait_for_timeout(300)
    check(re.search(r"[+−-]\d+(\.\d+)?R", pg.locator("section.hero").inner_text()) is not None, "the header switch turns the hero to R")
    hdr.get_by_role("button", name="₹", exact=True).click(); pg.wait_for_timeout(300)
    # DB5: Discipline shows its cards right under the summary; the act-now cards stay on Overview
    check(pg.locator(".overview-grid").count() == 1, "Overview has the open positions and needs-you cards")
    tabs.get_by_role("button", name="Discipline").click(); pg.wait_for_timeout(400)
    check(pg.locator(".overview-grid").count() == 0, "Discipline leaves the act-now cards to Overview")
    fear = pg.get_by_text("Fear cost", exact=True)
    check(fear.count() >= 1 and top(fear) < 1100, f"Discipline's cards start near the top ({top(fear):.0f}px)")
    pg.reload(); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator("[aria-label='Dashboard section'] button[aria-pressed='true']").inner_text() == "Overview", "the dashboard opens on Overview each visit")
    # VD1: red is money lost; ratios, streaks, flags and the drawdown are not red
    for label in ["Win rate", "Profit factor", "Average loss"]:
        v = pg.locator(f"[data-stat='{label}'] .tile-value")
        check(not red(v), f"VD1: {label} isn't red")
    dd = pg.locator("[data-stat='Max drawdown'] b")
    if dd.count(): check(not red(dd.first), "VD1: the drawdown isn't red")
    loss_day = pg.locator(".cal-day.loss")
    if loss_day.count():
        check(not red(loss_day.first.locator(".d")) and red(loss_day.first.locator(".p")), "VD1: a losing day's number is quiet, its amount red")
    check(not side.locator("[data-side-stats] b").evaluate_all("els => els.some(e => { const c = getComputedStyle(e).color.match(/\\d+/g).map(Number); return c[0] > 170 && c[1] < 120 && c[2] < 120; })"), "VD1: sidebar stats aren't red")
    axe(pg, "dashboard 768")
    # Prop: the sidebar foot stays in view, a long summary scrolls inside its card
    side.get_by_role("button", name="Prop", exact=True).click(); pg.wait_for_timeout(600)
    check(pg.evaluate(FOLD) == [], f"ST2 prop: the foot stays in view ({pg.evaluate(FOLD)})")
    pg.close()

    # ── Phone ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    check(top(ph.locator("[aria-label='Dashboard section']")) < 600, "DB5 phone: the sections on the first screen")
    go(ph, "Calculator"); ph.wait_for_timeout(600)
    ent = ph.get_by_label("Entry", exact=True)
    check(top(ent) + 60 < 844 - 80, f"LG3: entry on the first screen, above the tab bar ({top(ent):.0f}px)")
    check(top(ph.get_by_label("Stop loss", exact=True)) == top(ent), "stop beside it")
    # the calculator still sizes from the new layout
    ph.get_by_role("button", name="Short", exact=True).click()
    ent.fill("100"); ph.get_by_label("Stop loss", exact=True).fill("102"); ph.wait_for_timeout(300)
    check(ph.locator("[aria-label='Position size summary']").count() == 1, "a short sizes from entry and stop")
    axe(ph, "calculator phone")
    ph.close()

    # ── A fresh copy ──
    pg = b.new_page(viewport={"width": 1440, "height": 900}); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg); pg.reload(); ready(pg); pg.wait_for_timeout(700)
    btn = pg.locator("[data-first-capital]")
    check(btn.count() == 1 and "Start with your capital" in pg.locator("main").inner_text(), "ST5: a fresh copy starts with your capital")
    check(pg.locator("nav.sidebar [data-side-stats]").count() == 0, "ST5: no empty adherence or streak before a trade")
    btn.click(); pg.wait_for_timeout(500)
    check(pg.get_by_role("dialog").count() == 1 and "capital" in pg.get_by_role("dialog").inner_text().lower(), "Set your capital opens Accounts & capital")
    pg.close()
    b.close()
finish(errs)
