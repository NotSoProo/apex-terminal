"""Two simulated devices syncing through a mocked /api/data that mirrors api/_lib/sync.js."""
import json
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, check, finish, launch
from _seed import build
cloud_box = Cloud()
offline = {"A": False, "B": False}
class _CloudView:  # keeps the original cloud["state"] reads working
    def __getitem__(self, k): return cloud_box.state
cloud = _CloudView()

def make_handler(dev):
    return cloud_box.handler(lambda: offline[dev])

seed = build()
init = "".join(f"localStorage.setItem({json.dumps(k)}, {json.dumps(json.dumps(v))});" for k, v in seed.items())

def open_settings(pg):
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)

def connect(pg, passcode):
    open_settings(pg)
    pg.get_by_label("Passcode").fill(passcode)
    pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(400)

def local(pg): return pg.evaluate("JSON.parse(localStorage.getItem('nsf_trades'))")

with sync_playwright() as p:
    b = launch(p)
    A = b.new_context(viewport={"width": 1366, "height": 860}); B = b.new_context(viewport={"width": 1366, "height": 860})
    A.route("**/api/data", make_handler("A")); B.route("**/api/data", make_handler("B"))
    pa = A.new_page(); pb = B.new_page()
    errs = []
    for pg in (pa, pb): pg.on("pageerror", lambda e: errs.append(str(e)))
    pa.goto(BASE); pa.evaluate(init); pa.reload(); pa.wait_for_timeout(400)
    check(pa.get_by_text("Cloud sync off").count() == 1, "A shows sync off")

    connect(pa, "wrong")
    check(pa.get_by_text("Wrong passcode").count() >= 1, "wrong passcode rejected")
    pa.get_by_label("Passcode").fill(PASS); pa.get_by_role("button", name="Connect").click(); pa.wait_for_timeout(400)
    check(cloud["state"] is not None and len(cloud["state"]["data"]["trades"]) == len(seed["nsf_trades"]), "A uploads its trades on first connect")
    pa.keyboard.press("Escape"); pa.wait_for_timeout(150)

    # A edits → auto push
    v0 = cloud["state"]["version"]
    pa.locator("nav").get_by_role("button", name="Trades").click(); pa.wait_for_timeout(200)
    pa.locator(".grade-group").first.get_by_role("button", name="Grade B").click(); pa.wait_for_timeout(3800)
    check(cloud["state"]["version"] != v0, "A's edit auto-pushed")
    graded_id = [t for t in local(pa) if t.get("grade") == "B"]
    check(any(t.get("grade") == "B" for t in cloud["state"]["data"]["trades"]), "cloud has A's grade")

    # B (empty) connects → loads
    pb.goto(BASE); pb.wait_for_timeout(300)
    connect(pb, PASS)
    check(len(local(pb)) == len(seed["nsf_trades"]), "B loads all trades from cloud")
    check(pb.get_by_text("Loaded").count() >= 1, "B told it loaded from cloud")
    pb.keyboard.press("Escape")

    # B edits → A picks it up on next open
    pb.locator("nav").get_by_role("button", name="Trades").click(); pb.wait_for_timeout(200)
    ungraded_before = sum(1 for t in local(pb) if not t.get("grade"))
    pb.locator(".grade-group").first.get_by_role("button", name="Grade A").click(); pb.wait_for_timeout(3800)
    pa.reload(); pa.wait_for_timeout(700)
    check(sum(1 for t in local(pa) if not t.get("grade")) == ungraded_before - 1, "A pulls B's edit on reopen")
    check(pa.get_by_text("Synced").count() >= 1, "A shows Synced")

    # Conflict: A offline edits, B edits meanwhile, A comes back
    offline["A"] = True
    pa.locator("nav").get_by_role("button", name="Trades").click(); pa.wait_for_timeout(200)
    pa.locator(".grade-group").first.get_by_role("button", name="Grade C").click(); pa.wait_for_timeout(3800)
    check(pa.get_by_text("Sync failed").count() >= 1, "A shows sync failed while offline")
    pb.reload(); pb.wait_for_timeout(500)
    pb.locator("nav").get_by_role("button", name="Trades").click(); pb.wait_for_timeout(200)
    pb.locator(".grade-group").first.get_by_role("button", name="Grade A").click(); pb.wait_for_timeout(3800)
    offline["A"] = False
    pa.reload(); pa.wait_for_timeout(800)
    check(pa.get_by_text("This device and the cloud both changed").count() == 1, "A shows conflict banner")
    pa.get_by_role("button", name="Use cloud version").click(); pa.wait_for_timeout(300)
    check(json.dumps(sorted(t["id"] + str(t.get("grade")) for t in local(pa))) == json.dumps(sorted(t["id"] + str(t.get("grade")) for t in cloud["state"]["data"]["trades"])), "A now matches cloud")
    check(pa.get_by_text("This device and the cloud both changed").count() == 0, "banner cleared")

    # Fresh device with its own data → must choose
    C2 = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); C2.route("**/api/data", make_handler("A"))
    pc = C2.new_page(); pc.goto(BASE); pc.evaluate("localStorage.setItem('nsf_trades', JSON.stringify([{id:'x1',status:'Closed',platform:'Kite',market:'MCX Gold',stockName:'Gold',direction:'Long',entry:'1',exitPrice:'2',qty:'1',pnl:1,date:'2026-10-01',exitDate:'2026-10-01'}]))"); pc.reload(); pc.wait_for_timeout(300)
    pc.get_by_role("button", name="Settings").click(); pc.wait_for_timeout(150)
    pc.get_by_label("Passcode").fill(PASS); pc.get_by_role("button", name="Connect").click(); pc.wait_for_timeout(400)
    check(pc.get_by_text("Both have data").count() == 1, "device with its own data is asked to choose")
    pc.get_by_role("button", name="Use cloud").click(); pc.wait_for_timeout(300)
    check(len(local(pc)) == len(cloud["state"]["data"]["trades"]), "choose cloud replaces local")
    b.close()
finish(errs)
