"""The app opens with no connection (service worker + data in IndexedDB), its fonts are self-hosted, nothing breaks the
Content Security Policy, and cloud calls still go to the network with the service worker in place.

No connection here means the server is gone: the build is served from a server this test owns, which it shuts down
before reloading. (Playwright's own offline switch, from 1.6x on, also fails what the service worker serves from its
cache on a reload, which a real browser offline doesn't.)"""
import re, functools, http.server, json, os, threading
from playwright.sync_api import sync_playwright
from _nsf import PASSCODE as PASS, Cloud, check, finish, launch, fast_sync_js, go, set_world

DIST = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "dist")
# the screens vercel.json serves the app at, read from it so this server can't drift from it
with open(os.path.join(os.path.dirname(DIST), "vercel.json")) as f:
    ROOTS = {r["source"].strip("/").split("/")[0] for r in json.load(f).get("rewrites", []) if r.get("destination") == "/index.html"}
class Static(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".css": "text/css",
                      ".woff2": "font/woff2", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json"}
    def log_message(self, *a): pass
    # as vercel.json's rewrites: each screen's address (/today, /kite, /prop/…, old /personal/…; #84 3b, 4a) is the app's page
    def translate_path(self, path):
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean.startswith("/prop/old-deploy"): return super().translate_path("/no-such-file")  # a deploy without the rewrites: 404
        root = clean.strip("/").split("/", 1)[0]
        return super().translate_path("/index.html" if root in ROOTS else path)
server = http.server.ThreadingHTTPServer(("localhost", 0), functools.partial(Static, directory=DIST))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://localhost:{server.server_address[1]}/"

CSP_WATCH = "window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));"
trade = {"id": "off1", "source": "manual", "platform": "Offline", "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": "Long",
         "entry": "72000", "exitPrice": "72100", "qty": "1", "multiplier": 10, "pnl": 1000, "status": "Closed", "date": "2026-10-01", "exitDate": "2026-10-01", "segment": "COM"}

errs, outside = [], []
with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1366, "height": 860}, service_workers="allow")
    ctx.add_init_script(CSP_WATCH)
    cloud = Cloud(); ctx.route("**/api/data*", cloud.handler())
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("request", lambda r: outside.append(r.url) if not r.url.startswith(BASE.rstrip("/")) and not r.url.startswith("data:") else None)
    pg.goto(BASE)
    pg.evaluate(f"localStorage.setItem('nsf_trades', JSON.stringify([{json.dumps(trade)}]));" + fast_sync_js())
    pg.reload()
    pg.wait_for_function("() => !!navigator.serviceWorker && navigator.serviceWorker.controller !== null", timeout=15000)
    check(True, "service worker installed and controlling the page")
    fonts = pg.evaluate("""async () => { const f = await document.fonts.load('16px "Inter Variable"'); return f.map(x => x.status); }""")
    check(fonts and all(s == "loaded" for s in fonts), f"Inter loads from this site {fonts}")

    # Every page and the settings dialog, under the CSP
    for name in ["Trades", "Calculator", "Import", "Dashboard"]:
        go(pg, name)
    go(pg, "Settings"); pg.wait_for_timeout(200)

    # A screen's address the server answers 404 (a deploy from before the addresses, rolled back to): the app still opens
    pg.goto(BASE + "prop/old-deploy"); pg.wait_for_timeout(1200)
    check(pg.locator("nav").get_by_role("button", name=re.compile("^Today")).count() >= 1 and pg.evaluate("!!window.__nsf"), "a 404 at /prop/…: the service worker serves the app instead")
    pg.goto(BASE); pg.wait_for_timeout(800)
    go(pg, "Settings"); pg.wait_for_timeout(200)

    # Cloud calls pass through the service worker untouched
    pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(600)
    check(cloud.state is not None and cloud.state["data"]["trades"][0]["id"] == "off1", "cloud sync works with the service worker in place")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)

    # No connection at all: the server is gone. The app still opens, with your data
    server.shutdown(); server.server_close()
    pg.reload(); pg.wait_for_timeout(1500)
    check(pg.evaluate("fetch('/favicon-32.png', { cache: 'no-store' }).then(() => 'reached', () => 'no connection')") == "no connection", "really no connection (a file the app doesn't keep can't be fetched)")
    check(pg.locator("nav").get_by_role("button", name=re.compile("^Today")).count() >= 1, "app opens offline")
    check(pg.evaluate("window.__nsf && window.__nsf.data().trades.length") == 1, "with this device's data")
    set_world(pg, "personal"); go(pg, "Trades")
    check("Gold Mini" in pg.inner_text("main"), "trades page works offline")
    # a screen's own address, opened with no connection: the service worker serves the app, which opens that screen
    pg.goto(BASE + "prop/import"); pg.wait_for_timeout(1500)
    check(pg.locator("h1.page-title").inner_text() == "Data" and pg.locator("[data-world=prop]").count() == 1, "/prop/import (an old address) opens offline, on Prop's Data")
    pg.goto(BASE + "offline/trades"); pg.wait_for_timeout(1500)
    check(pg.locator("h1.page-title").inner_text() == "Offline" and "Gold Mini" in pg.inner_text("main"), "/offline/trades too, with the trades")

    check(pg.evaluate("window.__csp") == [], f"no Content Security Policy violations {pg.evaluate('window.__csp')}")
    check(not outside, f"no requests to other sites {outside[:3]}")
    b.close()
finish(errs)
