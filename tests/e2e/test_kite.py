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
    pg = ctx.new_page(); errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.evaluate("t => localStorage.setItem('nsf_sync_timing', JSON.stringify(t))", FAST_SYNC["nsf_sync_timing"]); pg.reload(); pg.wait_for_timeout(300)
    pg.locator("nav").get_by_role("button", name="Import").click(); pg.wait_for_timeout(200)
    check(pg.get_by_text("Turn on cloud sync").count() >= 1, "Import asks to turn on cloud sync first")
    # connect cloud
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(400)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)
    # sync → needLogin → login → back with #kite=ok → auto sync
    pg.get_by_role("button", name="Sync Kite now").click()
    pg.wait_for_url("**/#kite=ok", timeout=5000) if False else pg.wait_for_timeout(2500)
    trades = pg.evaluate("window.__nsf.data().trades")
    crude = [t for t in trades if t["stockName"] == CRUDE]
    check(len(crude) == 1 and crude[0]["status"] == "Closed" and round(crude[0]["pnl"]) == 5000, f"crude round trip built from synced fills (pnl {crude and crude[0]['pnl']})")
    gold = [t for t in trades if t["stockName"] == GOLD]
    check(len(gold) == 1 and gold[0]["status"] == "Open", "gold open position built")
    check(pg.evaluate("location.hash") == "", "hash cleared after return from Zerodha")
    check(pg.get_by_text(SILVER).count() >= 1, "warning names the position opened before history")
    pg.locator("nav").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(300)
    main = pg.inner_text("main")
    check("Open positions · 2" in main, "dashboard shows 2 open positions (1 built + 1 from Kite only)")
    check("+₹2,000" in main or "+₹2.0K" in main, "gold floating P&L from Kite")
    check("not in your trade history yet" in main, "Kite-only position labelled")
    pg.wait_for_timeout(1500)  # uploads wait for a pause in editing; the snapshot rides along with the new fills
    check(cloud["state"] and (cloud["state"]["data"].get("kiteLive") or {}).get("positions"), "Kite snapshot reaches the cloud with the next upload")
    check(cloud_box.puts >= 2, "new fills uploaded")
    # second sync dedupes
    pg.get_by_role("button", name="Sync Kite").click(); pg.wait_for_timeout(600)
    check(pg.get_by_text("nothing new").count() >= 1, "second sync finds nothing new")
    b.close()
finish(errs)
