"""#53 step 2: the trade full screen on a phone (from the trade, swipe through the list as shown; the new review fits one
screen) and the laptop's split view (the list beside the trade you're on; click or ↑ ↓ to move; Done moves to the next
one waiting; turn it off and trades open in place). Made-up trades only."""
import datetime as dt, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, axe, check, finish, launch, nsf, ready, reset

IST = dt.timezone(dt.timedelta(hours=5, minutes=30))
D = dt.datetime.now(IST).date()
d = lambda n: (D + dt.timedelta(days=n)).isoformat()
ACCT = {"FP": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "p1", "size": 100000, "tz": "ny", "risk": 1, "start": "2026-01-01"}}
P = lambda i, n, **k: {"id": i, "source": "manual", "platform": "FP", "cur": "$", "direction": "Short", "status": "Closed", "market": "EURUSD", "stockName": "EURUSD",
                       "entry": "1.10000", "stopLoss": "1.10200", "exitPrice": "1.09800", "qty": "1", "multiplier": 100000, "commission": 0, "swap": 0, "pnl": 200,
                       "date": d(-n), "exitDate": d(-n), "entryTime": "11:00", "exitTime": "12:00", **k}
DONE = {"setupTag": "NSS 4H", "checks": {"range": True, "smt": True, "keytime": True, "ob": True, "closing": True, "news": True}, "mood": "Calm", "exitType": "Target", "dailyBias": None}
TRADES = [P("t1", 1), P("t2", 2, market="GBPUSD", stockName="GBPUSD"), P("t3", 3, market="AUDUSD", stockName="AUDUSD", **DONE), P("t4", 4, market="NZDUSD", stockName="NZDUSD")]
SETTINGS = {"totalCapital": 1000000, "reviewSince": "2000-01-01", "reviewV2From": d(-10), "dailyBiasFrom": d(-10), "accounts": ACCT,
            "bias": {d(-n): {"DXY": {"daily": "Bullish"}} for n in range(1, 5)}}

def seed(pg, split=None):
    pg.goto(BASE); reset(pg)
    pg.evaluate("""([t, s, sp]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      localStorage.setItem('nsf_world', JSON.stringify('prop')); if (sp !== null) localStorage.setItem('nsf_split', JSON.stringify(sp)); else localStorage.removeItem('nsf_split'); }""", [TRADES, SETTINGS, split])
    pg.reload(); ready(pg); pg.wait_for_timeout(800)
def txt(loc): return re.sub(r"\s+", " ", loc.inner_text()) if loc.count() else ""

with sync_playwright() as p:
    b = launch(p); errs = []
    # ── Laptop: split view, on by default ──
    pg = b.new_page(viewport={"width": 1440, "height": 1000}); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg, split=None)
    pg.locator("nav.sidebar").get_by_role("button", name=re.compile("^Trades")).first.click(); pg.wait_for_timeout(500)
    check(pg.locator("[data-split='on']").count() == 1, "a laptop: the split view, without asking")
    pane = pg.locator("[data-split-pane]")
    check(pane.get_attribute("data-split-pane") == "t1" and pane.locator("[data-review-v2]").count() == 1, "the first trade open on the right, its review there")
    lst = pg.locator(".journal-split-list")
    check(lst.locator("[data-trade-id='t1'] .trade-toggle").get_attribute("aria-current") == "true", "…and marked on the left")
    check(lst.locator(".trade-body").count() == 0, "the list's rows don't open in place")
    lst.locator("[data-trade-id='t3'] .trade-toggle").click(); pg.wait_for_timeout(300)
    check(pane.get_attribute("data-split-pane") == "t3", "a click on the left opens it on the right")
    pg.keyboard.press("ArrowDown"); pg.wait_for_timeout(250)
    check(pane.get_attribute("data-split-pane") == "t4", "↓: the one below")
    pg.keyboard.press("ArrowUp"); pg.keyboard.press("ArrowUp"); pg.wait_for_timeout(250)
    check(pane.get_attribute("data-split-pane") == "t2", "↑ ↑: two above")
    # finish t2 with the mouse; Done moves to the next one waiting (t4: t3 is already reviewed)
    rv = pane.locator("[data-review-v2]")
    rv.locator("[data-rv2-setup]").get_by_role("button", name="NSS 1H").click()
    for k in ["range", "smt", "keytime", "ob", "closing", "news"]:
        rv.locator(f"[data-rv2-row='{k}']").get_by_role("button", name="Aligned", exact=True).click(); pg.wait_for_timeout(60)
    rv.locator("[data-rv2-mood]").get_by_role("button", name="Calm").click()
    rv.locator("[data-rv2-exit]").get_by_role("button", name="Trailed").click(); pg.wait_for_timeout(300)
    check(rv.get_attribute("data-review") == "done" and rv.locator("[data-rv2-grade]").get_attribute("data-rv2-grade") == "A+", "reviewed with the mouse alone: A+")
    rv.get_by_role("button", name="Done · next trade").click(); pg.wait_for_timeout(400)
    check(pane.get_attribute("data-split-pane") == "t4", f"Done: on to the next one waiting, skipping the reviewed one ({pane.get_attribute('data-split-pane')})")
    # Needs review: the trade the pane opens on stays while you finish it
    pg.get_by_role("button", name=re.compile("^Needs review")).click(); pg.wait_for_timeout(400)
    first = pane.get_attribute("data-split-pane")
    pg.keyboard.press("1"); pg.wait_for_timeout(250)
    check(next((t for t in nsf(pg, "trades") if t["id"] == first), {}).get("gradeMine") is True, "the keys act on the trade shown, before any click")
    rv = pane.locator("[data-review-v2]")
    rv.locator("[data-rv2-setup]").get_by_role("button", name="Gene").click()
    for k in ["range", "smt", "keytime", "ob", "closing", "news"]:
        rv.locator(f"[data-rv2-row='{k}']").get_by_role("button", name="Aligned", exact=True).click(); pg.wait_for_timeout(60)
    rv.locator("[data-rv2-mood]").get_by_role("button", name="Calm").click()
    rv.locator("[data-rv2-exit]").get_by_role("button", name="Stop", exact=True).click(); pg.wait_for_timeout(400)
    check(pane.get_attribute("data-split-pane") == first and rv.get_attribute("data-review") == "done", "finished, and still there for notes or Done")
    pg.get_by_role("button", name=re.compile("^Needs review")).click(); pg.wait_for_timeout(300)
    pw = pg.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    check(pw <= 0, f"no sideways scroll ({pw}px)")
    axe(pg, "split view")
    # turn it off: rows open in place again, and it stays off
    pg.locator("[data-split-toggle]").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-split='on']").count() == 0 and pg.locator("[data-split-pane]").count() == 0, "off: one list")
    pg.locator("[data-trade-id='t2'] .trade-toggle").click(); pg.wait_for_timeout(300)
    check(pg.locator("[data-trade-id='t2'] [data-review-v2]").count() == 1, "…and a trade opens in place")
    pg.reload(); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator("[data-split='on']").count() == 0, "it stays off")
    # narrower than 1100px: no split
    pg.set_viewport_size({"width": 1000, "height": 900}); pg.locator("[data-split-toggle]").count()
    pg.evaluate("localStorage.setItem('nsf_split', 'true')"); pg.reload(); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator("[data-split='on']").count() == 0 and pg.locator("[data-split-toggle]").count() == 0, "under 1100px: the list alone")
    pg.close()

    # ── Phone: full screen from a trade, swipe through ──
    ph = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True); ph.on("pageerror", lambda e: errs.append(str(e)))
    seed(ph)
    ph.locator("nav.tabbar").get_by_role("button", name=re.compile("^Trades")).first.click(); ph.wait_for_timeout(500)
    check(ph.locator("[data-split='on']").count() == 0, "[phone] no split view")
    ph.locator("[data-trade-id='t2'] .trade-toggle").click(); ph.wait_for_timeout(400)
    ph.locator("[data-trade-id='t2'] [data-full-screen]").click(); ph.wait_for_timeout(500)
    mode = ph.locator("[data-review-mode]")
    check(mode.count() == 1 and txt(mode.locator("[data-review-pos]")) == "2 of 4" and mode.locator("[data-review-card='t2']").count() == 1, f"[phone] full screen on that trade, in the list's order ({txt(mode.locator('[data-review-pos]'))})")
    body = mode.locator(".review-mode-body")
    fit = body.evaluate("el => el.scrollHeight - el.clientHeight")
    check(fit <= 4, f"[phone] the trade and its review on one screen ({fit}px to scroll)")
    # a swipe left: the next trade down the list
    box = body.bounding_box()
    y = box["y"] + 120
    ph.evaluate("""([x0, x1, y]) => { const el = document.querySelector('.review-mode-body');
      const t = (x) => [new Touch({ identifier: 1, target: el, clientX: x, clientY: y })];
      el.dispatchEvent(new TouchEvent('touchstart', { touches: t(x0), changedTouches: t(x0), bubbles: true }));
      el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: t(x1), bubbles: true })); }""", [320, 120, y])
    ph.wait_for_timeout(300)
    check(mode.locator("[data-review-card='t3']").count() == 1 and txt(mode.locator("[data-review-pos]")) == "3 of 4", "[phone] swipe left: the next one")
    mode.get_by_role("button", name="Back").click(); ph.wait_for_timeout(250)
    check(mode.locator("[data-review-card='t2']").count() == 1, "[phone] Back: the one before")
    axe(ph, "full screen review")
    ph.close()
    b.close()
finish(errs)
