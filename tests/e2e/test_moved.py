"""Your app after the students moved to NSF² Learn (#84 phase 2): no Members anywhere, even on a device that still
remembers a member list; an old /?view= link opens your own journal; and a device that was a member's says where to go,
stops syncing (its passcode opens nothing here) and keeps its trades, with a backup to take along. Made-up data only."""
import datetime as dt, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, PASSCODE, axe, check, finish, launch, ready, reset, go

D = dt.date.today().isoformat()
def T(i, plat, sym, pnl, cur=None):
    t = {"id": i, "source": "manual", "platform": plat, "market": sym, "stockName": sym, "direction": "Long", "entry": "100", "exitPrice": "101",
         "qty": "1", "multiplier": 1, "status": "Closed", "pnl": pnl, "date": D, "exitDate": D, "entryTime": "10:00"}
    if cur: t["cur"] = cur
    return t
log = {"calls": [], "member": 0}
def handler(route, request):
    q = request.url.split("?", 1)[1] if "?" in request.url else ""
    log["calls"].append((request.method, q, request.headers.get("x-nsf-passcode")))
    if q.startswith("member"): log["member"] += 1; return route.fulfill(status=410, json={"error": "Members have moved to NSF² Learn"})
    if request.headers.get("x-nsf-passcode") != PASSCODE: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    usage = {"writes30": 0, "allowance": 1800, "slow": False, "stopped": False}
    if request.method == "GET": return route.fulfill(json={"data": None, "version": None, "etag": None, "usage": usage, "role": "owner"})
    return route.fulfill(json={"version": "v1", "etag": None, "usage": usage})
errs = []
def page(b, keys, **kw):
    ctx = b.new_context(**({"viewport": {"width": 1366, "height": 900}, "timezone_id": "Asia/Kolkata", "accept_downloads": True} | kw))
    ctx.route("**/api/data*", handler); ctx.route("**/api/kite/**", lambda r, q: r.fulfill(status=401, json={}))
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("([k, n]) => { for (const [a, v] of Object.entries(k)) localStorage.setItem(a, JSON.stringify(v)); eval(n); }", [keys, NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(900)
    return ctx, pg
ids = lambda pg: pg.evaluate("window.__nsf.data().trades.map(t => t.id).sort()")

with sync_playwright() as p:
    b = launch(p)
    # ── Yours, on a device that still remembers a member list from before ──
    mine = {"nsf_trades": [T("own1", "Kite", "MCX Crude Oil", 5000)], "nsf_cloud": {"enabled": True, "passcode": PASSCODE, "version": None, "syncedAt": None, "etag": None},
            "nsf_cloud_info": {"role": "owner", "members": ["bhai", "gf"]}, "nsf_last_member": "bhai"}
    ctx, pg = page(b, mine)
    tabs = [x.split("\n")[0].strip() for x in pg.locator("nav.rail [data-rail]").all_inner_texts()]
    check(tabs[:5] == ["Today", "Invest", "Kite", "Prop", "Review"] and "Members" not in " ".join(tabs), f"the tabs: yours and Prop, no Members ({tabs})")
    go(pg, "Settings"); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Settings")
    check(dlg.locator("[data-members]").count() == 0 and "Members" not in dlg.inner_text(), "Settings has no members box")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    check(pg.locator("[data-moved-notice]").count() == 0, "no moved note on your own device")
    # An old Members link opens your own journal, asking for no one else's
    pg.goto(BASE + "?view=bhai"); ready(pg); pg.wait_for_timeout(800)
    check(ids(pg) == ["own1"] and log["member"] == 0 and pg.locator("[data-viewing]").count() == 0, f"/?view=bhai: your own journal, nobody else's asked for ({ids(pg)})")
    check(pg.locator('nav.rail [data-rail="kite"]').count() == 1 and pg.locator('nav.rail [data-rail="prop"]').count() == 1, "still your books and Prop")
    ctx.close()

    # ── A device that was Bhai's, in your app ──
    log["calls"].clear()
    theirs = {"nsf_trades": [T("b1", "FundingPips", "EURUSD", 120, "$")], "nsf_cloud": {"enabled": True, "passcode": "brother-pass-made-up", "version": "x", "syncedAt": None, "etag": None},
              "nsf_cloud_info": {"role": "member", "member": "bhai"}, "nsf_data_whose": "member:bhai"}
    ctx, pg = page(b, theirs)
    note = pg.locator("[data-moved-notice]")
    check(note.count() == 1 and "NSF² Learn" in note.inner_text() and "nsf-learn.vercel.app" in note.inner_text(), f"it says the students moved to NSF² Learn, with the link ({note.inner_text()[:160] if note.count() else ''!r})")
    check(note.get_by_role("link").get_attribute("href") == "https://nsf-learn.vercel.app", "the link opens NSF² Learn")
    check(pg.locator('nav.rail [data-rail="kite"]').count() == 0, "still Prop only: nothing of your Personal side")
    check(ids(pg) == ["b1"], "their trades on this device are kept")
    check(pg.evaluate("JSON.parse(localStorage.getItem('nsf_cloud')).enabled") is False, "sync turned off on this device")
    # a prop-only device has NSF² Learn's layout (#84 4g): sync is said under More
    pg.locator("header [data-more-btn]").click(); pg.wait_for_timeout(300)
    check("off" in pg.locator("[data-more-menu]").inner_text().lower(), "and More says so")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    pg.wait_for_timeout(1500)
    n = len(log["calls"])
    pg.evaluate("() => window.__nsf.sync()"); pg.wait_for_timeout(800)
    pg.evaluate("() => document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(800)
    pg.evaluate("() => window.dispatchEvent(new Event('online'))"); pg.wait_for_timeout(800)
    check(len(log["calls"]) == n and n <= 1, f"no more calls with a passcode that opens nothing ({n} before it stopped)")
    with pg.expect_download() as dl:
        note.get_by_role("button", name="Export backup").click()
    saved = json.load(open(dl.value.path()))
    check([t["id"] for t in saved["trades"]] == ["b1"], "Export backup: their journal, to restore in NSF² Learn")
    axe(pg, "moved note")
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
    check(pg.locator("[data-moved-notice]").count() == 1, "the note stays after a reload")
    ctx.close()

    # A former member's device whose sync was already off (its role forgotten, whose journal it holds still known)
    off = {**theirs, "nsf_cloud": {"enabled": False, "passcode": "", "version": None, "syncedAt": None, "etag": None}, "nsf_cloud_info": None}
    ctx, pg = page(b, off)
    check(pg.locator("[data-moved-notice]").count() == 1 and pg.locator('nav.rail [data-rail="kite"]').count() == 0 and ids(pg) == ["b1"], "sync already off: the note too, still Prop only, trades kept")
    pg.locator("header [data-more-btn]").click(); pg.wait_for_timeout(300)
    sync_row = pg.locator("[data-more-menu]").inner_text()
    check("off" in sync_row.lower(), f"More says sync is off ({sync_row[-80:]!r})")
    ctx.close()

    # Phone: the note fits
    ctx, pg = page(b, theirs, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    check(pg.locator("[data-moved-notice]").count() == 1 and pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "phone: the note shows, nothing wider than the screen")
    ctx.close()
    b.close()
finish(errs)
