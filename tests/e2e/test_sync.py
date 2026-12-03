"""Two (then four) simulated devices syncing through a mocked /api/data that mirrors api/_lib/sync.js:
uploads, pulls, automatic merging when both changed, the connect choices, cheap 'unchanged' checks and cloud backups."""
import json
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, check, finish, launch, fast_sync_js, ready, open_settings as settings_any, open_trade, sheet
from _seed import build

cloud = Cloud(gzip_replies=True)  # also exercises the app's unpacking of compressed replies
offline = {"A": False, "B": False}
seed = build()
init = "".join(f"localStorage.setItem({json.dumps(k)}, {json.dumps(json.dumps(v))});" for k, v in seed.items()) + fast_sync_js()

def open_settings(pg):
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)

def connect(pg, passcode):
    open_settings(pg)
    pg.get_by_label("Passcode").fill(passcode)
    pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(500)

def trades(pg): return pg.evaluate("window.__nsf.data().trades")
def by_id(ts): return {t["id"]: t for t in ts}
def cloud_by_id(): return by_id(cloud.state["data"]["trades"])

def grade(pg, nth, g):
    """Grade the nth trade on the Trades page; returns that trade's id."""
    before = by_id(trades(pg))
    pg.locator("nav").get_by_role("button", name="Trades").click(); pg.wait_for_timeout(200)
    pg.locator(".grade-group").nth(nth).get_by_role("button", name=f"Grade {g}", exact=True).click(); pg.wait_for_timeout(100)
    after = trades(pg)
    changed = [t["id"] for t in after if before.get(t["id"], {}).get("grade") != t.get("grade")]
    return changed[0] if changed else None

def settle(pg, ms=1200): pg.wait_for_timeout(ms)

with sync_playwright() as p:
    b = launch(p)
    errs = []
    def device(name, **kw):
        ctx = b.new_context(viewport={"width": 1366, "height": 860}, accept_downloads=True, **kw)
        ctx.add_init_script("try { if (localStorage.getItem('nsf_split') === null) localStorage.setItem('nsf_split', 'false'); } catch (e) {}")
        ctx.route("**/api/data*", cloud.handler(lambda: offline.get(name, False)))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        return pg
    pa, pb = device("A"), device("B")
    pa.goto(BASE); pa.evaluate(init); pa.reload(); pa.wait_for_timeout(400)
    check(pa.get_by_text("Cloud sync off").count() == 1, "A shows sync off")

    connect(pa, "wrong")
    check(pa.get_by_text("Wrong passcode").count() >= 1, "wrong passcode rejected")
    pa.get_by_label("Passcode").fill(PASS); pa.get_by_role("button", name="Connect").click(); pa.wait_for_timeout(500)
    check(cloud.state is not None and len(cloud.state["data"]["trades"]) == len(seed["nsf_trades"]), "A uploads its trades on first connect")
    check(cloud.gzipped >= 1, "uploads are gzip-compressed")
    pa.keyboard.press("Escape"); pa.wait_for_timeout(150)

    # A edits → uploaded after a short pause
    v0 = cloud.state["version"]
    gid = grade(pa, 0, "B"); settle(pa)
    check(cloud.state["version"] != v0 and cloud_by_id()[gid].get("grade") == "B", "A's edit auto-uploaded")

    # B (empty) connects → loads
    pb.goto(BASE); pb.evaluate(fast_sync_js()); pb.reload(); pb.wait_for_timeout(300)
    connect(pb, PASS)
    check(len(trades(pb)) == len(seed["nsf_trades"]), "B loads all trades from cloud")
    check(pb.get_by_text("Loaded").count() >= 1, "B told it loaded from cloud")
    pb.keyboard.press("Escape")

    # B edits → A picks it up on next open; an unchanged cloud costs only a tiny reply
    gid_b = grade(pb, 1, "A"); settle(pb)
    pa.reload(); pa.wait_for_timeout(800)
    check(by_id(trades(pa))[gid_b].get("grade") == "A", "A pulls B's edit on reopen")
    check(pa.get_by_text("Synced").count() >= 1, "A shows Synced")
    u0, p0 = cloud.unchanged, cloud.puts
    pa.reload(); pa.wait_for_timeout(1200)
    check(cloud.unchanged == u0 + 1, "reopening with nothing new: 'unchanged', no download")
    check(cloud.puts == p0, "and no upload")

    # Both change while A is offline → merged automatically, nothing lost, no banner
    offline["A"] = True
    gid_a2 = grade(pa, 2, "C"); settle(pa)
    check(pa.get_by_text("Sync failed").count() >= 1, "A shows sync failed while offline")
    pb.reload(); pb.wait_for_timeout(500)
    gid_b2 = grade(pb, 3, "B"); settle(pb)
    offline["A"] = False
    pa.reload(); pa.wait_for_timeout(1500)
    ta = by_id(trades(pa))
    check(ta[gid_a2].get("grade") == "C" and ta[gid_b2].get("grade") == "B", "A keeps its offline edit and gets B's")
    check(cloud_by_id()[gid_a2].get("grade") == "C" and cloud_by_id()[gid_b2].get("grade") == "B", "the cloud has both edits")
    check(pa.get_by_text("This device and the cloud both changed").count() == 0, "no conflict banner: merged automatically")
    pb.reload(); pb.wait_for_timeout(700)
    check(by_id(trades(pb))[gid_a2].get("grade") == "C", "B gets A's offline edit")

    # Same trade, different fields, both offline-ish: A grades it, B sets how it felt → both kept
    check(json.dumps(sorted(by_id(trades(pa)))) == json.dumps(sorted(by_id(trades(pb)))), "A and B match before the next round")
    offline["A"] = True
    same = grade(pa, 0, "A"); settle(pa)
    pb.locator("nav").get_by_role("button", name="Trades").click(); pb.wait_for_timeout(200)
    rid = pb.locator("[data-trade-row]").filter(has=pb.locator(".grade-group")).nth(0).get_attribute("data-trade-id")
    open_trade(pb.locator(f"[data-trade-id='{rid}']"), wait=200)   # by id: an open row drops its quick grade   # mood: under More (JR2)
    mood = "Hesitant" if by_id(trades(pb))[same].get("mood") == "Calm" else "Calm"
    sheet(pb.locator(".trade.open"), "mood", "How I felt").get_by_role("button", name=mood, exact=True).click(); settle(pb)  # a pick closes the sheet
    check(by_id(trades(pb))[same].get("mood") == mood, "B changed the same trade's mood")
    offline["A"] = False
    pa.reload(); pa.wait_for_timeout(1500)
    t = by_id(trades(pa))[same]
    check(t.get("grade") == "A" and t.get("mood") == mood, f"same trade: A's grade and B's mood both kept ({t.get('grade')}, {t.get('mood')})")
    check(cloud_by_id()[same].get("grade") == "A" and cloud_by_id()[same].get("mood") == mood, "cloud has both fields")

    # A deletion on B reaches A (A hadn't touched that trade)
    pb.reload(); pb.wait_for_timeout(700)
    pb.locator("nav").get_by_role("button", name="Trades").click(); pb.wait_for_timeout(200)
    n_before = len(trades(pb))
    pb.locator('[aria-label="World"]').get_by_role("button", name="Prop", exact=True).click(); pb.wait_for_timeout(300)  # a prop trade: the Prop world
    row = pb.locator("[data-trade-row]").filter(has_text="XAUUSD").first
    row.locator(".trade-toggle").click(); pb.wait_for_timeout(200)
    pb.locator(".trade.open").get_by_role("button", name="Delete").click(); settle(pb)
    check(len(trades(pb)) == n_before - 1, "B deleted a trade")
    gone = set(by_id(trades(pa))) - set(by_id(trades(pb)))
    pa.reload(); pa.wait_for_timeout(900)
    check(len(gone) == 1 and not (gone & set(by_id(trades(pa)))) and len(trades(pa)) == len(trades(pb)), "the deletion reaches A")

    # A fresh device with its own data → offered to combine
    pc = device("C", is_mobile=True, has_touch=True)
    pc.set_viewport_size({"width": 390, "height": 844})
    own = {"id": "x1", "status": "Closed", "platform": "Kite", "market": "MCX Gold", "stockName": "Gold", "direction": "Long", "entry": "1", "exitPrice": "2", "qty": "1", "pnl": 1, "date": "2026-10-01", "exitDate": "2026-10-01"}
    pc.goto(BASE); pc.evaluate(f"localStorage.setItem('nsf_trades', JSON.stringify([{json.dumps(own)}]));" + fast_sync_js()); pc.reload(); pc.wait_for_timeout(300)
    settings_any(pc)  # a phone: the header's ⋯ → Settings (#84)
    pc.get_by_label("Passcode").fill(PASS); pc.get_by_role("button", name="Connect").click(); pc.wait_for_timeout(400)
    check(pc.get_by_text("Both have data").count() == 1, "device with its own data is asked how to combine")
    cloud_n = len(cloud.state["data"]["trades"])
    pc.get_by_role("button", name="Combine both").click(); pc.wait_for_timeout(1200)
    check(len(trades(pc)) == cloud_n + 1 and "x1" in by_id(trades(pc)), "combine keeps both sides' trades")
    check("x1" in cloud_by_id() and len(cloud.state["data"]["trades"]) == cloud_n + 1, "and the cloud gets the combined set")

    # Another fresh device → 'Use cloud only' replaces local
    pd = device("D")
    pd.goto(BASE); pd.evaluate(f"localStorage.setItem('nsf_trades', JSON.stringify([{json.dumps({**own, 'id': 'x2'})}]));" + fast_sync_js()); pd.reload(); pd.wait_for_timeout(300)
    connect(pd, PASS)
    pd.get_by_role("button", name="Use cloud only").click(); pd.wait_for_timeout(400)
    check(len(trades(pd)) == len(cloud.state["data"]["trades"]) and "x2" not in by_id(trades(pd)), "'use cloud only' replaces local")

    # Daily cloud backups: list, pick a day, confirm → restored here and uploaded
    cloud.snapshot("2026-10-10")
    snap_n = len(cloud.backups["2026-10-10"]["trades"])
    cloud.state["data"]["trades"] = cloud.state["data"]["trades"][:5]  # (pretend the cloud lost most trades since)
    cloud.state["version"] = "v-lost"; cloud.state["etag"] = '"lost"'
    pd.reload(); pd.wait_for_timeout(700)
    check(len(trades(pd)) == 5, "D pulled the damaged cloud copy")
    open_settings(pd)
    pd.get_by_role("button", name="Daily cloud backups").click(); pd.wait_for_timeout(300)
    pd.get_by_role("button", name="10 Oct").click(); pd.wait_for_timeout(300)
    check(pd.get_by_text("Go back to").count() == 1, "restoring a cloud backup asks first")
    # Meanwhile another device uploads a trade this one hasn't seen: going back must still replace everything (D7)
    cloud.state["data"]["trades"] = cloud.state["data"]["trades"] + [{**own, "id": "late1"}]
    cloud.state["version"] = "v-late"; cloud.state["etag"] = '"late"'
    with pd.expect_download() as dl:
        pd.get_by_role("button", name="Bring back").click()
    check("before-restore" in dl.value.suggested_filename, "current data downloads first")
    pd.wait_for_timeout(1500)
    check(len(trades(pd)) == snap_n, f"backup restored on this device ({len(trades(pd))} of {snap_n})")
    check(len(cloud.state["data"]["trades"]) == snap_n, "and uploaded to the cloud")
    check("late1" not in cloud_by_id() and "late1" not in by_id(trades(pd)), "the other device's later trade doesn't survive the restore: it replaces the cloud copy")

    # A cloud check that answers after an upload moved the sync point mustn't set it back (D9)
    pd.keyboard.press("Escape"); pd.wait_for_timeout(800)
    held = []
    def hold(route, request):
        if request.method == "GET" and "?" not in request.url and not held:
            held.append((route, json.loads(json.dumps(cloud.state)))); return
        route.fallback()
    pd.route("**/api/data*", hold)
    pd.evaluate("window.dispatchEvent(new Event('online'))"); pd.wait_for_timeout(300)
    check(len(held) == 1, "a cloud check is on its way (held back)")
    gid_d = grade(pd, 0, "C"); settle(pd)
    check(gid_d and cloud_by_id()[gid_d].get("grade") == "C", "an edit uploads meanwhile")
    route_d, stale = held[0]
    route_d.fulfill(json={"data": stale["data"], "version": stale["version"], "updatedAt": stale["updatedAt"], "etag": stale["etag"], "usage": cloud._usage()})
    pd.wait_for_timeout(600); pd.unroute("**/api/data*", hold)
    mine = pd.evaluate("JSON.parse(localStorage.getItem('nsf_cloud')).version")
    check(mine == cloud.state["version"] and by_id(trades(pd))[gid_d].get("grade") == "C", f"the late answer is ignored: the sync point stays the upload's ({mine} vs {cloud.state['version']})")

    # A restore whose upload fails waits for the next try, even across a reload, and then still replaces the cloud copy
    def no_put(route, request):
        if request.method == "PUT": return route.abort()
        route.fallback()
    pd.route("**/api/data*", no_put)
    open_settings(pd)
    pd.get_by_role("button", name="Daily cloud backups").click(); pd.wait_for_timeout(300)
    pd.get_by_role("button", name="10 Oct").click(); pd.wait_for_timeout(300)
    with pd.expect_download():
        pd.get_by_role("button", name="Bring back").click()
    pd.wait_for_timeout(1200); pd.keyboard.press("Escape")
    force = lambda: pd.evaluate("+JSON.parse(localStorage.getItem('nsf_cloud_force') || '0')")
    check(force() >= 1 and len(trades(pd)) == snap_n, f"the upload failed: the restore waits to replace the cloud copy ({force()})")
    cloud.state["data"]["trades"] = cloud.state["data"]["trades"] + [{**own, "id": "late2"}]
    cloud.state["version"] = "v-late2"; cloud.state["etag"] = '"late2"'
    pd.unroute("**/api/data*", no_put)
    # …and when it goes, another device's write races it once (the server answers 409 even to a forced upload then)
    raced = []
    def race(route, request):
        if request.method == "PUT" and not raced:
            raced.append(1); return cloud._data(route, request, {"error": "conflict", **cloud.state}, 409)
        route.fallback()
    pd.route("**/api/data*", race)
    pd.reload(); ready(pd); pd.wait_for_timeout(1500)
    pd.unroute("**/api/data*", race)
    check(raced == [1], "the first try was answered 409")
    check(force() == 0 and "late2" not in cloud_by_id() and len(cloud.state["data"]["trades"]) == snap_n and len(trades(pd)) == snap_n,
          f"after a reload it goes up and replaces the cloud copy, the other device's later trade included ({len(cloud.state['data']['trades'])} of {snap_n})")

    # Back online again and again (a flaky connection): no more cloud checks than coming back to the app makes (D13)
    pd.evaluate("localStorage.setItem('nsf_sync_timing', JSON.stringify({ push: 400, pull: 600000, kite: 0 }))"); pd.reload(); ready(pd); pd.wait_for_timeout(900)
    g0 = cloud.gets
    for _ in range(5): pd.evaluate("window.dispatchEvent(new Event('online'))"); pd.wait_for_timeout(100)
    pd.wait_for_timeout(400)
    check(cloud.gets == g0, f"five reconnects within minutes of the last check: no extra checks ({cloud.gets - g0})")
    # …but an edit made while offline goes up as soon as the connection is back
    pd.route("**/api/data*", no_put)
    gid_o = grade(pd, 0, "B"); settle(pd, 900)
    check(pd.evaluate("JSON.parse(localStorage.getItem('nsf_cloud_pending'))") is True and cloud_by_id()[gid_o].get("grade") != "B", "an edit while offline waits on the device")
    pd.unroute("**/api/data*", no_put)
    p0 = cloud.puts
    pd.evaluate("window.dispatchEvent(new Event('online'))"); settle(pd, 900)
    check(cloud.puts == p0 + 1 and cloud_by_id()[gid_o].get("grade") == "B", "back online: it uploads at once")
    pd.evaluate(fast_sync_js())

    # Connecting must never mistake an unreadable or empty-looking reply for an empty cloud
    trap = {"mode": "garbage"}
    def tricky(route, request):
        if request.method == "GET" and "?" not in request.url and trap["mode"] == "garbage":
            return route.fulfill(status=200, body="{\"data\": [cut off", headers={"content-type": "application/json"})
        if request.method == "GET" and "?" not in request.url and trap["mode"] == "claims-empty":
            return route.fulfill(json={"data": None, "version": None})
        return cloud.handler()(route, request)
    ctx_g = b.new_context(viewport={"width": 1366, "height": 860}); ctx_g.route("**/api/data*", tricky)
    pg_g = ctx_g.new_page(); pg_g.goto(BASE)
    pg_g.evaluate(f"localStorage.setItem('nsf_trades', JSON.stringify([{json.dumps({**own, 'id': 'g1'})}]));" + fast_sync_js()); pg_g.reload(); pg_g.wait_for_timeout(300)
    n_cloud, puts0 = len(cloud.state["data"]["trades"]), cloud.puts
    connect(pg_g, PASS)
    check(pg_g.get_by_text("Couldn't read the cloud's reply").count() >= 1, "an unreadable reply is an error, not an empty cloud")
    check(cloud.puts == puts0 and len(cloud.state["data"]["trades"]) == n_cloud, "and nothing was uploaded over the cloud copy")
    trap["mode"] = "claims-empty"
    pg_g.get_by_role("button", name="Connect").click(); pg_g.wait_for_timeout(600)
    check(cloud.puts == puts0 and pg_g.get_by_text("Both have data").count() == 1, "a cloud that only looks empty still gets the 'how to combine' choice")
    pg_g.close()

    # First launch after upgrading from the previous version, which kept data in localStorage: the device carries on
    # where that version's syncing left it — a newer cloud copy is applied, not merged over with this device winning
    ctx_u = b.new_context(viewport={"width": 1366, "height": 860}); ctx_u.route("**/api/data*", cloud.handler())
    pu = ctx_u.new_page(); pu.goto(BASE)
    old_cloud = json.loads(json.dumps(cloud.state))
    stale = [dict(t, grade="B") if i == 0 else t for i, t in enumerate(old_cloud["data"]["trades"])] + [{**own, "id": "deleted-elsewhere"}]
    pu.evaluate("""([trades, version]) => { localStorage.clear(); localStorage.setItem('nsf_split', 'false'); localStorage.setItem('nsf_trades', JSON.stringify(trades));
      localStorage.setItem('nsf_cloud', JSON.stringify({ enabled: true, passcode: '%s', version: 'v-before-upgrade', syncedAt: 1 })); }""" % PASS,
      [stale, "v-before-upgrade"])
    pu.evaluate(fast_sync_js())
    puts_u = cloud.puts
    pu.reload(); ready(pu); pu.wait_for_timeout(1500)
    tu = by_id(trades(pu))
    check("deleted-elsewhere" not in tu and tu[stale[0]["id"]].get("grade") == old_cloud["data"]["trades"][0].get("grade"), "upgrade: the newer cloud copy wins, as it would have before")
    check(cloud.puts == puts_u, "and nothing is uploaded over it")
    pu.close()

    # Passcode changed in Vercel: the device keeps its connection and history, just takes the new passcode
    pd.evaluate("() => { const c = JSON.parse(localStorage.getItem('nsf_cloud')); c.passcode = 'old-passcode-rotated'; localStorage.setItem('nsf_cloud', JSON.stringify(c)); }")
    pd.reload(); pd.wait_for_timeout(800)
    open_settings(pd)
    check(pd.get_by_text("Passcode rejected").count() >= 1, "an old passcode shows as rejected")
    pd.get_by_label("New passcode").fill("wrong-again"); pd.get_by_role("button", name="Update passcode").click(); pd.wait_for_timeout(400)
    check(pd.get_by_text("Wrong passcode").count() >= 1, "a wrong new passcode is refused")
    pd.get_by_label("New passcode").fill(PASS); pd.get_by_role("button", name="Update passcode").click(); pd.wait_for_timeout(800)
    check(pd.get_by_text("Passcode updated").count() == 1 and pd.evaluate("JSON.parse(localStorage.getItem('nsf_cloud')).passcode") == PASS, "the right one is saved without reconnecting")
    check(pd.get_by_text("Synced").count() >= 1, "and syncing resumes")
    b.close()
finish(errs)
