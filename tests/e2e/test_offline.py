"""The app opens with no connection (service worker + data in IndexedDB), its fonts are self-hosted, nothing breaks the
Content Security Policy, and cloud calls still go to the network with the service worker in place."""
import json
from playwright.sync_api import sync_playwright
from _nsf import BASE, PASSCODE as PASS, Cloud, check, finish, launch, fast_sync_js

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
    fonts = pg.evaluate("""async () => { const f = await document.fonts.load('16px "Geist Variable"'); return f.map(x => x.status); }""")
    check(fonts and all(s == "loaded" for s in fonts), f"Geist loads from this site {fonts}")

    # Every page and the settings dialog, under the CSP
    for name in ["Trades", "Calculator", "Import", "Dashboard"]:
        pg.locator("nav").get_by_role("button", name=name).click(); pg.wait_for_timeout(250)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(200)

    # Cloud calls pass through the service worker untouched
    pg.get_by_label("Passcode").fill(PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(600)
    check(cloud.state is not None and cloud.state["data"]["trades"][0]["id"] == "off1", "cloud sync works with the service worker in place")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(150)

    # No connection at all: the app still opens, with your data
    ctx.set_offline(True)
    pg.reload(); pg.wait_for_timeout(1500)
    check(pg.locator("nav").get_by_role("button", name="Dashboard").count() >= 1, "app opens offline")
    check(pg.evaluate("window.__nsf && window.__nsf.data().trades.length") == 1, "with this device's data")
    pg.locator("nav").get_by_role("button", name="Trades").click(); pg.wait_for_timeout(300)
    check("Gold Mini" in pg.inner_text("main"), "trades page works offline")
    ctx.set_offline(False)

    check(pg.evaluate("window.__csp") == [], f"no Content Security Policy violations {pg.evaluate('window.__csp')}")
    check(not outside, f"no requests to other sites {outside[:3]}")
    b.close()
finish(errs)
