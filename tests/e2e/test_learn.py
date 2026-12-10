"""NSF² Learn (issue #84): the students' app, built from the same code with VITE_EDITION=student. This suite builds it
itself (into dist-learn) and serves it on :4174. Checks: its own name (page, manifest, sidebar); Prop only for everyone,
the admin too (no World switch, no Personal, no Kite); the admin adding students in Settings, with no View; a /?view=
link opening nothing but your own journal; uploads waiting two minutes after an edit (the owner's app waits 10 s);
and accessibility."""
import gzip, json, os, signal, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright
from _nsf import PASSCODE, ROOT, axe, check, finish, launch, ready, reset, go, open_settings

PORT = 4174
BASE = f"http://localhost:{PORT}/"
OUT = os.path.join(ROOT, "dist-learn")

def up():
    try: return urllib.request.urlopen(BASE, timeout=2).status == 200
    except Exception: return False

def build_and_serve():
    env = {**os.environ, "VITE_EDITION": "student"}
    r = subprocess.run(["npx", "vite", "build", "--outDir", OUT, "--emptyOutDir"], cwd=ROOT, env=env, capture_output=True, text=True)
    if r.returncode != 0: sys.exit("student build failed:\n" + r.stdout[-2000:] + r.stderr[-2000:])
    # Its own process group, so stopping it also stops the vite that npx starts (else it keeps the port)
    srv = subprocess.Popen(["npx", "vite", "preview", "--outDir", OUT, "--port", str(PORT), "--strictPort"], cwd=ROOT, env=env,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    for _ in range(60):
        if up(): return srv
        time.sleep(0.5)
    os.killpg(srv.pid, signal.SIGTERM); sys.exit(f"vite preview did not start on :{PORT}")

errs = []
students = {}          # id → passcode (the server keeps hashes; plain here)
log = {"puts": [], "kite": 0, "member_reads": 0, "edition": set()}
def body_of(request):
    b = request.post_data_buffer or b""
    return json.loads(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)
def handler(route, request):
    """Behaves like api/_lib/sync.js with edition "student" for what this suite needs"""
    p = request.headers.get("x-nsf-passcode")
    log["edition"].add(request.headers.get("x-nsf-edition"))
    who = "owner" if p == PASSCODE else next((k for k, v in students.items() if v == p), None)
    q = request.url.split("?", 1)[1] if "?" in request.url else ""
    if not who: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    usage = {"writes30": 0, "allowance": 1800 // (len(students) + 1), "slow": False, "stopped": False}
    if q.startswith("members"):
        if who != "owner": return route.fulfill(status=403, json={"error": "Only the owner manages members"})
        if request.method == "POST": b = body_of(request); students[b["id"]] = b["passcode"]
        return route.fulfill(json={"members": [{"id": k} for k in sorted(students)]})
    if q.startswith("member="):
        log["member_reads"] += 1
        return route.fulfill(status=403, json={"error": "In NSF² Learn each journal is its owner's alone"})
    if request.method == "GET":
        extra = {"role": "owner", "members": sorted(students)} if who == "owner" else {"role": "member", "member": who}
        return route.fulfill(json={"data": None, "version": None, "etag": None, "usage": usage, **extra})
    if request.method == "PUT":
        log["puts"].append((who, time.time()))
        return route.fulfill(json={"version": f"v{len(log['puts'])}", "etag": None, "usage": usage})
    return route.fulfill(status=405, json={})
def kite(route, request):
    log["kite"] += 1
    return route.fulfill(status=404, json={"error": "Kite isn't part of NSF² Learn"})

def page(b, **kw):
    ctx = b.new_context(**({"viewport": {"width": 1366, "height": 900}, "timezone_id": "Asia/Kolkata"} | kw))
    ctx.route("**/api/data*", handler); ctx.route("**/api/kite/**", kite)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg); pg.reload(); ready(pg); pg.wait_for_timeout(400)
    return ctx, pg

def main():
    # Always a fresh build of this code; a server already on the port would be testing something else
    if up(): sys.exit(f"port {PORT} is taken: stop whatever is serving there first")
    srv = build_and_serve()
    try:
        with open(os.path.join(OUT, "site.webmanifest")) as f: man = json.load(f)
        check(man["name"] == "NSF² Learn" and man["short_name"] == "NSF² Learn", "the manifest installs it as NSF² Learn")
        with open(os.path.join(OUT, "index.html")) as f: html = f.read()
        check("<title>NSF² Learn</title>" in html and 'content="NSF² Learn"' in html, "the page and the home-screen title say NSF² Learn")
        check("Content-Security-Policy" in html, "the same Content Security Policy is baked in")

        with sync_playwright() as p:
            b = launch(p)
            ctx, pg = page(b)
            nav = pg.locator("nav.sidebar")
            check("Learn" in nav.locator(".rail-brand").inner_text(), "the rail names it Learn")
            tabs = [x.split("\n")[0].strip() for x in nav.locator("[data-rail]").all_inner_texts()]
            check(tabs[:3] == ["Today", "Trades", "Review"] and "Kite" not in tabs and "Invest" not in tabs and "Students" not in tabs, f"Prop only: Today, Trades, Review ({tabs})")
            check(pg.locator(".strip, [data-risk-strip]").count() == 0 and "Kite" not in pg.locator("main").inner_text(), "nothing about Kite or your ₹ capital")
            check(pg.get_by_text("Your prop accounts").count() > 0, "an empty journal starts with adding a prop account")
            axe(pg, "dashboard")

            # The admin connects: Students in Settings, adding one, no View
            check(nav.get_by_role("button", name="Settings").count() == 0 and pg.locator("header [data-more-btn]").count() == 1, "4g: Settings and the rest under More in the header")
            open_settings(pg); pg.wait_for_timeout(200)
            pg.get_by_label("Passcode").fill(PASSCODE); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(900)
            if pg.get_by_role("button", name="Use cloud only").count(): pg.get_by_role("button", name="Use cloud only").click(); pg.wait_for_timeout(500)
            panel = pg.locator("[data-members]")
            panel.wait_for(timeout=5000)
            check("Students" in panel.inner_text(), "Settings → Cloud sync lists Students")
            panel.get_by_label("Name").fill("riya"); panel.get_by_label("Their passcode").fill("riya-made-up-pass-1")
            panel.get_by_role("button", name="Add student").click(); pg.wait_for_timeout(500)
            check(students.get("riya") == "riya-made-up-pass-1" and panel.locator('[data-member="riya"]').count() == 1, "the admin adds a student")
            check(panel.get_by_role("button", name="View").count() == 0, "no View: nobody opens another student's journal")
            pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
            if pg.get_by_role("button", name="Discard").count(): pg.get_by_role("button", name="Discard").click(); pg.wait_for_timeout(200)
            check(pg.locator('nav.rail [data-rail="kite"]').count() == 0, "still Prop only with a student added")

            # An edit waits: the owner's app would upload 10 s after it, NSF² Learn waits two minutes
            puts0 = len(log["puts"])
            go(pg, "Daily review"); pg.wait_for_timeout(400)
            card = pg.locator("[data-bias-card]").first
            card.locator(".bc-arrows").first.get_by_role("button").first.click(); pg.wait_for_timeout(200)
            changed = pg.evaluate("() => JSON.stringify(window.__nsf.data().settings.bias || {})") != "{}"
            check(changed, "a bias pick is an edit to upload")
            pg.wait_for_timeout(12500)
            check(len(log["puts"]) == puts0, f"no upload 12 s after the edit ({len(log['puts']) - puts0} made)")
            pg.evaluate("() => window.__nsf.sync()"); pg.wait_for_timeout(800)
            check(len(log["puts"]) > puts0, "it still goes up when asked (and when you leave the app)")
            check(log["kite"] == 0, "the app never called the Kite endpoints")
            check(log["edition"] == {"student"}, f"every call says it's NSF² Learn ({log['edition']})")

            # A /?view= link (the owner's Members tab) opens nothing but your own journal here
            pg.goto(BASE + "?view=riya"); ready(pg); pg.wait_for_timeout(600)
            check(pg.locator("[data-viewing]").count() == 0 and log["member_reads"] == 0, "?view= is ignored: no one else's journal is asked for")
            ctx.close()

            # On a phone too: no World switch, the tab bar as usual
            ctx, pg = page(b, viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            dock = [x.split("\n")[0].strip() for x in pg.locator("nav.dock [data-tab]").all_inner_texts()]
            check(dock == ["Today", "Trades", "Review"], f"phone: Prop only, its three tabs in the dock ({dock})")
            check(pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "phone: nothing wider than the screen")
            axe(pg, "phone")
            ctx.close()
            b.close()
    finally:
        if srv:
            try: os.killpg(srv.pid, signal.SIGTERM)
            except ProcessLookupError: pass
    finish(errs)

if __name__ == "__main__":
    main()
