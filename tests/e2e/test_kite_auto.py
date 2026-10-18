"""Kite daily-sync flow against mocked /api/data, /api/kite/sync, /api/kite/start and a stand-in Zerodha login page."""
import datetime as dt
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, check, finish, launch, FAST_SYNC
from _seed import future_contract
cloud_box = Cloud()
class _CloudView:
    def __getitem__(self, k): return cloud_box.state
cloud = _CloudView()
kite = {"logged_in": False, "calls": 0}
TODAY = dt.date.today().isoformat()
CRUDE, GOLD, SILVER = future_contract("CRUDEOIL", 1), future_contract("GOLDM", 2), future_contract("SILVERM", 1)

data_handler = cloud_box.handler()

FILLS = [
    {"key": "kite:MCX:9001", "source": "kite", "sym": CRUDE, "side": "sell", "qty": 100, "price": 6400, "date": TODAY, "time": "10:05", "ts": f"{TODAY}T10:05:00", "orderId": "o1", "exchange": "MCX", "segment": "COM"},
    {"key": "kite:MCX:9002", "source": "kite", "sym": CRUDE, "side": "buy", "qty": 100, "price": 6350, "date": TODAY, "time": "13:40", "ts": f"{TODAY}T13:40:00", "orderId": "o2", "exchange": "MCX", "segment": "COM"},
    {"key": "kite:MCX:9003", "source": "kite", "sym": GOLD, "side": "buy", "qty": 10, "price": 72100, "date": TODAY, "time": "14:10", "ts": f"{TODAY}T14:10:00", "orderId": "o3", "exchange": "MCX", "segment": "COM"},
]
POSITIONS = [
    {"sym": GOLD, "exchange": "MCX", "product": "NRML", "qty": 10, "avg": 72100, "last": 72300, "pnl": 2000, "overnight": 0},
    {"sym": SILVER, "exchange": "MCX", "product": "NRML", "qty": -5, "avg": 88000, "last": 87500, "pnl": 2500, "overnight": -5},
]
def kite_handler(route, request):
    kite["calls"] += 1
    if request.headers.get("x-nsf-passcode") != PASS: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    if not kite["logged_in"]: return route.fulfill(json={"needLogin": True})
    return route.fulfill(json={"fills": FILLS, "positions": POSITIONS, "syncedAt": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z")})
def start_handler(route, request):
    kite["starts"] = kite.get("starts", 0) + 1
    if request.headers.get("x-nsf-passcode") != PASS: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    return route.fulfill(json={"url": "/__zerodha_login?state=signed"})
def zerodha_handler(route, request):  # stands in for kite.zerodha.com → /api/kite/callback → back to the app
    kite["logged_in"] = True
    return route.fulfill(status=302, headers={"location": "/#kite=ok"})

with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1366, "height": 900})
    ctx.route("**/api/data*", data_handler); ctx.route("**/api/kite/sync", kite_handler); ctx.route("**/api/kite/start", start_handler); ctx.route("**/__zerodha_login*", zerodha_handler)
    ctx.route("**/api/kite/login", lambda route, request: route.fulfill(status=302, headers={"location": "/#kite=start"}))  # as api/kite/login.js
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.evaluate("t => localStorage.setItem('nsf_sync_timing', JSON.stringify(t))", {**FAST_SYNC["nsf_sync_timing"], "kite": 60000, "kiteLogin": 60000}); pg.reload(); pg.wait_for_timeout(300)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(400)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    # no Kite used yet → no background calls, no banner
    n0 = kite["calls"]; pg.reload(); pg.wait_for_timeout(1200)
    check(kite["calls"] == n0, "no auto Kite sync before Kite was ever used")
    # first manual sync → login → back → synced
    pg.locator("nav").get_by_role("button", name="Import").click(); pg.wait_for_timeout(150)
    pg.get_by_role("button", name="Sync Kite now").click(); pg.wait_for_timeout(2500)
    check(len([t for t in pg.evaluate("window.__nsf.data().trades") if t["stockName"] == CRUDE]) == 1, "manual first sync works")
    # reopen later in the day → silent auto sync, no redirect, no toast spam
    FILLS.append({"key": "kite:MCX:9004", "source": "kite", "sym": GOLD, "side": "sell", "qty": 10, "price": 72400, "date": TODAY, "time": "15:30", "ts": f"{TODAY}T15:30:00", "orderId": "o4", "exchange": "MCX", "segment": "COM"})
    n1 = kite["calls"]; pg.reload(); pg.wait_for_timeout(1500)
    check(kite["calls"] == n1 + 1, "reopening the app syncs Kite by itself")
    gold = [t for t in pg.evaluate("window.__nsf.data().trades") if t["stockName"] == GOLD]
    check(gold and gold[0]["status"] == "Closed", "new fill from auto sync closes the gold trade")
    check(pg.get_by_text("1 new fill").count() >= 1, "toast only when something new")
    check(pg.get_by_text("Kite synced").count() >= 1, "sidebar shows Kite synced time")
    # nothing new from Kite → no upload (Vercel Blob's free plan meters writes)
    pg.wait_for_timeout(1500); puts0 = cloud_box.puts
    pg.reload(); pg.wait_for_timeout(2000)
    check(cloud_box.puts == puts0, f"an unchanged Kite sync costs no cloud write ({cloud_box.puts - puts0} writes)")
    # throttle: immediate tab return doesn't re-hit Kite
    n2 = kite["calls"]
    pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(600)
    check(kite["calls"] == n2, "background sync throttled (every few minutes)")
    # next day: token expired → banner, no redirect
    kite["logged_in"] = False
    pg.evaluate("() => {}"); pg.reload(); pg.wait_for_timeout(1500)
    check("api/kite/login" not in pg.url, "expired login doesn't redirect on its own")
    # the banner asks on market days only (Monday to Friday in India)
    weekday = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=5, minutes=30)).weekday() < 5
    if weekday:
        check(pg.get_by_text("Log in to Zerodha to sync today").count() == 1, "login banner shown")
        pg.get_by_role("button", name="Not today").click(); pg.wait_for_timeout(200)
        check(pg.get_by_text("Log in to Zerodha to sync today").count() == 0, "Not today hides the banner")
        pg.reload(); pg.wait_for_timeout(1500)
        check(pg.get_by_text("Log in to Zerodha to sync today").count() == 0, "banner stays hidden for the rest of the day")
    else:
        check(pg.get_by_text("Log in to Zerodha to sync today").count() == 0, "no login banner at the weekend")
    # an old link to /api/kite/login now lands on /#kite=start: the app asks the server for a signed login and goes there
    s0 = kite.get("starts", 0)
    pg.goto(BASE + "api/kite/login"); pg.wait_for_timeout(2500)
    check(kite.get("starts", 0) == s0 + 1 and kite["logged_in"], "#kite=start begins a signed Zerodha login")
    check(pg.evaluate("location.hash") == "", "and comes back to a clean URL")
    b.close()
finish(errs)
