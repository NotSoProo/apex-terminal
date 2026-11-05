"""Members: your brother's or girlfriend's own Prop-only journal in your app, and you looking at it read-only."""
import datetime as dt, json
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, PASSCODE, check, finish, launch, ready, reset, FAST_SYNC

MEMBER_PASS = "brother-passphrase-1"
D = (dt.date.today() - dt.timedelta(days=1)).isoformat()
def T(i, plat, sym, pnl, cur=None):
    t = {"id": i, "source": "manual", "platform": plat, "market": sym, "stockName": sym, "direction": "Long", "entry": "100", "exitPrice": "101",
         "qty": "1", "multiplier": 1, "status": "Closed", "pnl": pnl, "date": D, "exitDate": D, "entryTime": "10:00"}
    if cur: t["cur"] = cur
    return t
CORE = lambda trades: {"trades": trades, "fills": [], "ignored": [], "settings": {}, "reviews": {}}
cloud = {"owner": CORE([T("own1", "Kite", "MCX Crude Oil", 5000)]), "bhai": CORE([T("b1", "FundingPips", "EURUSD", 120, "$"), T("b2", "FundingPips", "XAUUSD", -80, "$")])}
log = {"puts": [], "kite": 0}

def handler(route, request):
    p = request.headers.get("x-nsf-passcode")
    who = "owner" if p == PASSCODE else "bhai" if p == MEMBER_PASS else None
    if not who: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    q = request.url.split("?", 1)[1] if "?" in request.url else ""
    usage = {"writes30": 0, "allowance": 1300 if who == "owner" else 250, "slow": False, "stopped": False}
    if request.method == "GET" and q.startswith("member="):
        if who != "owner": return route.fulfill(json={"data": cloud[who], "role": who})
        return route.fulfill(json={"data": cloud.get(q.split("=", 1)[1]), "readOnly": True})
    if request.method == "GET":
        extra = {"role": "owner", "members": ["bhai"]} if who == "owner" else {"role": "member", "member": "bhai"}
        return route.fulfill(json={"data": cloud[who], "version": who + "-v1", "etag": None, "usage": usage, "weakPasscode": False, **extra})
    if request.method == "PUT":
        log["puts"].append(who)
        return route.fulfill(json={"version": who + "-v2", "etag": None, "usage": usage})
    return route.fulfill(status=405, json={})
def kite(route, request):
    log["kite"] += 1
    return route.fulfill(status=401, json={"error": "Wrong passcode"})

with sync_playwright() as p:
    b = launch(p); errs = []
    # ── Your device: the Members list, and a member's journal read-only ──
    ctx = b.new_context(viewport={"width": 1366, "height": 900})
    ctx.route("**/api/data*", handler); ctx.route("**/api/kite/**", kite)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("([t, n]) => { localStorage.setItem('nsf_sync_timing', JSON.stringify(t)); eval(n); }", [FAST_SYNC["nsf_sync_timing"], NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(PASSCODE); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    dlg = pg.get_by_role("dialog").first
    if pg.get_by_role("button", name="Use cloud only").count(): pg.get_by_role("button", name="Use cloud only").click(); pg.wait_for_timeout(500)
    mem = pg.locator("[data-members]")
    check(mem.count() == 1 and "View bhai" in mem.inner_text(), "your Settings list your members")
    before = pg.evaluate("localStorage.getItem('nsf_trades')")
    with ctx.expect_page() as pop:
        mem.get_by_role("button", name="View bhai").click()
    v = pop.value; v.on("pageerror", lambda e: errs.append(str(e)))
    v.wait_for_load_state(); ready(v); v.wait_for_timeout(900)
    bar = v.locator("[data-viewing]")
    check(bar.count() == 1 and "bhai's journal · read-only" in bar.inner_text(), "it opens in a new tab, saying whose journal it is and that it's read-only")
    check(v.locator(".world-switch").count() == 0, "Prop only: no Personal side")
    ts = v.evaluate("window.__nsf.data().trades.map(t => t.id).sort()")
    check(ts == ["b1", "b2"], f"their trades, not yours ({ts})")
    v.locator("nav.sidebar").get_by_role("button", name="Trades").first.click(); v.wait_for_timeout(400)
    check("EURUSD" in v.inner_text("main") and "XAUUSD" in v.inner_text("main"), "their journal shows")
    # anything done here stays here: their data isn't uploaded, yours isn't touched
    v.evaluate("() => { const r = document.querySelector('[data-trade-row] .trade-toggle'); r && r.click(); }"); v.wait_for_timeout(300)
    btn = v.locator(".trade.open").get_by_role("button", name="A", exact=True)
    if btn.count(): btn.first.click(); v.wait_for_timeout(1500)
    check("bhai" not in log["puts"] and log["puts"].count("owner") <= 1, f"nothing uploaded from the view ({log['puts']})")
    check(pg.evaluate("localStorage.getItem('nsf_trades')") == before, "your own data on this device is untouched")
    v.get_by_role("button", name="Back to mine").click(); v.wait_for_timeout(900)
    check(v.locator("[data-viewing]").count() == 0 and v.evaluate("window.__nsf.data().trades.map(t => t.id)") == ["own1"], "Back to mine: your own journal again")
    ctx.close()

    # ── Your brother's device: his own passcode, his own journal, Prop only ──
    ctx = b.new_context(viewport={"width": 1366, "height": 900})
    ctx.route("**/api/data*", handler); ctx.route("**/api/kite/**", kite)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("([t, n]) => { localStorage.setItem('nsf_sync_timing', JSON.stringify(t)); eval(n); }", [FAST_SYNC["nsf_sync_timing"], NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    kite_before = log["kite"]
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(MEMBER_PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    if pg.get_by_role("button", name="Use cloud only").count(): pg.get_by_role("button", name="Use cloud only").click(); pg.wait_for_timeout(500)
    check("Signed in as bhai" in pg.locator("[data-member-of]").inner_text(), "his Settings say whose app it is")
    check(pg.locator("[data-members]").count() == 0, "he doesn't see a members list")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator(".world-switch").count() == 0, "Prop only for him: no Personal side")
    ts = pg.evaluate("window.__nsf.data().trades.map(t => t.id).sort()")
    check(ts == ["b1", "b2"], f"his own trades ({ts})")
    pg.reload(); ready(pg); pg.wait_for_timeout(1200)
    check(pg.locator(".world-switch").count() == 0 and log["kite"] == kite_before, "still Prop only after a reload, and no Kite calls")
    ctx.close()
    b.close()
finish(errs)
