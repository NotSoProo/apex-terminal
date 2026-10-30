"""A tab left open hears about a newer deploy: when you come back to it, the page is checked against the live one and
a different script means a new version, offered with Reload. The same version says nothing."""
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, ready

with sync_playwright() as p:
    b = launch(p); errs = []
    def page(newer):
        pg = b.new_page(viewport={"width": 1280, "height": 800})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        if newer:
            pg.route("**/?v=*", lambda r: r.fulfill(content_type="text/html", body='<!doctype html><script type="module" crossorigin src="/assets/index-NEWBUILD.js"></script>'))
        pg.goto(BASE); ready(pg); pg.wait_for_timeout(500)
        pg.evaluate("window.dispatchEvent(new Event('focus'))"); pg.wait_for_timeout(800)
        return pg
    same = page(False)
    check(same.locator("[data-update]").count() == 0, "the same version live: nothing said")
    pg = page(True)
    bar = pg.locator("[data-update]")
    check(bar.count() == 1 and "new version" in bar.inner_text() and bar.get_by_role("button", name="Reload").count() == 1, "a newer deploy: offered with Reload")
    bar.get_by_role("button", name="Later").click(); pg.wait_for_timeout(200)
    check(pg.locator("[data-update]").count() == 0, "Later puts it away")
    b.close()
finish(errs)
