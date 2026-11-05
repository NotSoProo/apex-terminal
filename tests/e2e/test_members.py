"""Members: your brother's or girlfriend's own Prop-only journal in your app. You add them in Settings, see them on your
Prop dashboard, and look at their journal read-only (same tab); their app is Prop only."""
import datetime as dt, gzip, json, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, PASSCODE, check, finish, launch, ready, reset, FAST_SYNC

MEMBER_PASS = "brother-passphrase-1"
D = dt.date.today().isoformat()
def T(i, plat, sym, pnl, cur=None):
    t = {"id": i, "source": "manual", "platform": plat, "market": sym, "stockName": sym, "direction": "Long", "entry": "100", "exitPrice": "101",
         "qty": "1", "multiplier": 1, "status": "Closed", "pnl": pnl, "date": D, "exitDate": D, "entryTime": "10:00"}
    if cur: t["cur"] = cur
    return t
CORE = lambda trades: {"trades": trades, "fills": [], "ignored": [], "settings": {}, "reviews": {}}
cloud = {"owner": CORE([T("own1", "Kite", "MCX Crude Oil", 5000)]), "bhai": CORE([T("b1", "FundingPips", "EURUSD", 120, "$"), T("b2", "FundingPips", "XAUUSD", -80, "$")])}
registry = {"bhai": MEMBER_PASS}   # the server keeps hashes; plain here
log = {"puts": [], "kite": 0, "views": 0}

def body_of(request):
    b = request.post_data_buffer or b""
    return json.loads(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)
def handler(route, request):
    p = request.headers.get("x-nsf-passcode")
    who = "owner" if p == PASSCODE else next((k for k, v in registry.items() if v == p), None)
    if not who: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    q = request.url.split("?", 1)[1] if "?" in request.url else ""
    usage = {"writes30": 0, "allowance": 1300 if who == "owner" else 250, "slow": False, "stopped": False}
    if q.startswith("members"):
        if who != "owner": return route.fulfill(status=403, json={"error": "Only the owner manages members"})
        if request.method == "POST":
            b = body_of(request); registry[b["id"]] = b["passcode"]
        if request.method == "DELETE": registry.pop(q.split("=", 1)[1], None)
        return route.fulfill(json={"members": [{"id": k} for k in sorted(registry)]})
    if request.method == "GET" and q.startswith("member="):
        log["views"] += 1
        return route.fulfill(json={"data": cloud.get(q.split("=", 1)[1]), "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat(), "readOnly": True})
    if request.method == "GET":
        extra = {"role": "owner", "members": sorted(registry)} if who == "owner" else {"role": "member", "member": who}
        return route.fulfill(json={"data": cloud.get(who), "version": who + "-v1", "etag": None, "usage": usage, "weakPasscode": False, **extra})
    if request.method == "PUT":
        log["puts"].append(who)
        return route.fulfill(json={"version": who + "-v2", "etag": None, "usage": usage})
    return route.fulfill(status=405, json={})
def kite(route, request):
    log["kite"] += 1
    return route.fulfill(status=401, json={"error": "Wrong passcode"})
def device(b, pass_):
    ctx = b.new_context(viewport={"width": 1366, "height": 900})
    ctx.route("**/api/data*", handler); ctx.route("**/api/kite/**", kite)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("([t, n]) => { localStorage.setItem('nsf_sync_timing', JSON.stringify(t)); eval(n); }", [FAST_SYNC["nsf_sync_timing"], NO_NUDGES])
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(pass_); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    if pg.get_by_role("button", name="Use cloud only").count(): pg.get_by_role("button", name="Use cloud only").click(); pg.wait_for_timeout(500)
    return ctx, pg

errs = []
with sync_playwright() as p:
    b = launch(p)
    # ── You: add, give a new passcode, remove; the dashboard card; their journal read-only in this tab ──
    ctx, pg = device(b, PASSCODE)
    panel = pg.locator("[data-members]")
    check(panel.count() == 1 and panel.locator("[data-member=bhai]").count() == 1, "Settings list your members")
    form = panel.locator("[data-member-add]")
    form.get_by_label("Name").fill("gf"); form.get_by_role("button", name="Suggest one").click()
    sugg = form.get_by_label("Their passcode").input_value()
    check(re.fullmatch(r"[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}", sugg) is not None, f"a passcode is suggested ({sugg})")
    form.get_by_role("button", name="Add member").click(); pg.wait_for_timeout(500)
    check(registry.get("gf") == sugg and "gf can sign in now" in panel.inner_text() and sugg in panel.inner_text(), "added: what to send them, with the link and passcode")
    check(panel.locator("[data-member=gf]").count() == 1, "listed")
    panel.locator("[data-member=gf]").get_by_role("button", name="New passcode").click()
    new = form.get_by_label("Their passcode").input_value()
    form.get_by_role("button", name="Set passcode").click(); pg.wait_for_timeout(500)
    check(registry.get("gf") == new and new != sugg and "new passcode" in panel.inner_text(), "a new passcode replaces the old one")
    panel.locator("[data-member=gf]").get_by_role("button", name="Remove").click()
    panel.locator("[data-member=gf]").get_by_role("button", name="Remove").click(); pg.wait_for_timeout(500)
    check("gf" not in registry and panel.locator("[data-member=gf]").count() == 0 and "data is kept" in panel.inner_text(), "removed after a second tap; their data kept")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.locator('[aria-label="World"]').first.get_by_role("button", name="Prop", exact=True).click(); pg.wait_for_timeout(1200)
    card = pg.locator("[data-members-card]")
    rowt = card.locator("[data-member-row=bhai]").inner_text() if card.count() else ""
    check("+$40" in rowt and "2 to review" in rowt and "synced today" in rowt, f"Prop dashboard: their week, reviews waiting, last sync ({rowt!r})")
    before = pg.evaluate("localStorage.getItem('nsf_trades')")
    card.locator("[data-member-row=bhai]").click(); pg.wait_for_url(re.compile(r"\?view=bhai")); ready(pg); pg.wait_for_timeout(900)
    bar = pg.locator("[data-viewing]")
    check(bar.count() == 1 and "bhai's journal · read-only" in bar.inner_text(), "it opens in this same tab, saying whose and read-only")
    check(pg.locator(".world-switch").count() == 0, "Prop only: no Personal side")
    ts = pg.evaluate("window.__nsf.data().trades.map(t => t.id).sort()")
    check(ts == ["b1", "b2"], f"their trades, not yours ({ts})")
    pg.locator("nav.sidebar").get_by_role("button", name="Trades").first.click(); pg.wait_for_timeout(400)
    check("EURUSD" in pg.inner_text("main"), "their journal shows")
    pg.evaluate("() => { const r = document.querySelector('[data-trade-row] .trade-toggle'); r && r.click(); }"); pg.wait_for_timeout(300)
    g = pg.locator(".trade.open").get_by_role("button", name="A", exact=True)
    if g.count(): g.first.click(); pg.wait_for_timeout(1500)
    check("bhai" not in log["puts"], f"nothing uploaded from the view ({log['puts']})")
    check(pg.evaluate("localStorage.getItem('nsf_trades')") == before, "your own data on this device is untouched")
    pg.get_by_role("button", name="Back to mine").click(); pg.wait_for_timeout(1200)
    check(pg.locator("[data-viewing]").count() == 0 and pg.evaluate("window.__nsf.data().trades.map(t => t.id)") == ["own1"], "Back to mine: your own journal again")
    ctx.close()

    # ── Your brother's device: his own passcode, his own journal, Prop only ──
    kite_before = log["kite"]
    ctx, pg = device(b, MEMBER_PASS)
    st = pg.get_by_role("dialog").first.inner_text()
    check("Signed in as bhai" in pg.locator("[data-member-of]").inner_text(), "his Settings say whose app it is")
    check(pg.locator("[data-members]").count() == 0 and "Capital now" not in st and "Weekly loss ceiling" not in st and "Kite" not in st and "₹" not in st and "prop accounts" in st.lower(),
          "his Settings: no members, nothing of your Personal side (capital, weekly ceiling, Kite)")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator(".world-switch").count() == 0, "Prop only for him: no Personal side")
    check(pg.evaluate("window.__nsf.data().trades.map(t => t.id).sort()") == ["b1", "b2"], "his own trades")
    pg.reload(); ready(pg); pg.wait_for_timeout(1200)
    check(pg.locator(".world-switch").count() == 0 and log["kite"] == kite_before, "still Prop only after a reload, and no Kite calls")
    check(pg.locator("[data-members-card]").count() == 0, "no members card for him")
    ctx.close()
    b.close()
finish(errs)
