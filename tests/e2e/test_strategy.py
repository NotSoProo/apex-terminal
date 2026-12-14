"""The strategy pool (#84 phase 7) at the top of Prop's All insights: Pool (everyone's totals, from a mocked /api/data?cohort)
and Mine (your own trades, worked out on the device), with the same rules. Each figure says how many trades it rests on
and ratios wait for 20; trades whose checklist came over 24 hours after the exit are left out and counted; Gene's trades
and NSS Feel stay out; your Kite trades count too. What a sync sends: the rows, with no money and no words. Not on one
account's insights or Kite's; without cloud sync or a key it says why; the pool is asked for at most every 30 minutes.
Then NSF² Learn (the student build on :4174): the same view, and "Atul's trades aren't in it" when they aren't. axe and a
phone. Made-up figures only."""
import datetime as dt, json, os, signal
from playwright.sync_api import sync_playwright
from _nsf import IST, NO_NUDGES, PASSCODE, Cloud, axe, check, fast_sync_js, finish, launch, ready, reset, BASE
import test_learn

TODAY = dt.datetime.now(IST).date().isoformat()
now = dt.datetime.now(dt.timezone.utc)
iso = lambda t: t.strftime("%Y-%m-%dT%H:%M:%S.000Z")
CHECKS = {"range": True, "smt": True, "keytime": True, "ob": True, "closing": True, "news": True}
def tr(i, setup, pnl, acct="fp1", **k):
    # the Dow: no bias market, so the trade's own daily bias; risk (40,000 − 39,990) × 1 × 100 = $1,000, so +$2,000 is +2R
    return {"id": i, "source": "manual", "platform": acct, "cur": "$", "status": "Closed", "direction": "Long", "market": "US30", "stockName": "US30",
            "entry": "40000", "stopLoss": "39990", "target": "40030", "exitPrice": "40020", "qty": "1", "multiplier": 100, "pnl": pnl, "commission": 0, "swap": 0,
            "date": TODAY, "exitDate": TODAY, "entryTime": "00:05", "exitTime": "00:30", "setupTag": setup, "dailyBias": "Bullish",
            "checks": dict(CHECKS), "mood": "Calm", "exitType": "Target" if pnl > 0 else "Stop", "checklistAt": iso(now),
            "whatLearned": "made-up lesson", **k}
TRADES = [tr("a", "NSS 4H", 2000), tr("b", "NSS 4H", -1000, checks={**CHECKS, "smt": False}), tr("c", "NSS 1H", 1000),
          # the checklist saved 30 hours after the exit: left out (a made-up future stamp, as the pool starts today)
          tr("late", "NSS 1H", 3000, checklistAt=iso(dt.datetime.combine(dt.date.fromisoformat(TODAY), dt.time(0, 30), tzinfo=IST) + dt.timedelta(hours=30))),
          tr("g", "Gene", 5000), tr("f", "NSS Feel", 5000), tr("open", "NSS 4H", 0, status="Open", exitDate="", exitPrice=""),
          # a Kite trade on the strategy (copper: no bias market) counts in Mine as well
          {**tr("k", "NSS 4H", 9000, acct="Kite"), "cur": None, "market": "MCX Copper", "stockName": "Copper", "entry": "800", "stopLoss": "798", "target": "806",
           "exitPrice": "803.6", "qty": "1", "multiplier": 2500, "segment": "COM", "pnl": 9000}]
SETTINGS = {"totalCapital": 1000000, "inrCapital": 1000000, "reviewSince": TODAY, "accounts": {
    "Kite": {"startCapital": 1000000},
    "fp1": {"name": "FP 100K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "funded", "size": 100000, "status": "active", "start": "2026-01-01"},
    "fp2": {"name": "FP 50K", "kind": "prop", "firm": "FundingPips", "program": "fp-2step", "phase": "p1", "size": 50000, "status": "active", "start": "2026-01-01"}}}
# The pool as NSF² Learn adds it up (made up): NSS 4H on 20 A+/A trades, 12 won at +2R and 8 lost at −1R: +0.80R, 60%;
# the order block aligned +1.60R over 20 vs −0.70R over 20 (edge +2.30R); December 40 graded, 30 by the book (75%)
POOL = {"pool": {"trades": 52, "left": 3, "setups": {"NSS 4H": {"n": 20, "wins": 12, "sumR": 16, "winR": 24, "lossR": -8}, "NSS 1H": {"n": 7, "wins": 4, "sumR": 3, "winR": 6, "lossR": -3}},
        "lines": {"ob": {"yes": {"n": 20, "sumR": 32}, "no": {"n": 20, "sumR": -14}}, "smt": {"yes": {"n": 30, "sumR": 15}, "no": {"n": 4, "sumR": -2}}},
        "months": {"2026-12": {"n": 40, "book": 30}}}, "people": 3, "asOf": iso(now), "owner": True}
errs = []
seen = {"cohort": 0, "puts": []}

def cohort(body, status=200):
    def h(route, request):
        seen["cohort"] += 1
        if request.headers.get("x-nsf-passcode") != PASSCODE: return route.fulfill(status=401, json={"error": "Wrong passcode"})
        return route.fulfill(status=status, json=body)
    return h

def seed(pg, base=BASE, at="prop/insights", cloud=True, trades=TRADES):
    pg.goto(base); reset(pg)
    cfg = {"enabled": True, "passcode": PASSCODE, "version": None, "syncedAt": None, "etag": None} if cloud else None
    pg.evaluate("""([t, s, c, n, f]) => { localStorage.setItem('nsf_trades', JSON.stringify(t)); localStorage.setItem('nsf_settings', JSON.stringify(s));
      if (c) localStorage.setItem('nsf_cloud', JSON.stringify(c)); else localStorage.removeItem('nsf_cloud'); eval(n); eval(f); }""", [trades, SETTINGS, cfg, NO_NUDGES, fast_sync_js()])
    pg.goto(base + at); ready(pg); pg.wait_for_timeout(900)

def txt(pg, sel): return pg.inner_text(sel) if pg.locator(sel).count() else ""

def owner_app(b):
    cloud = Cloud()
    ctx = b.new_context(viewport={"width": 1440, "height": 1000}, timezone_id="Asia/Kolkata")
    data = cloud.handler()
    def spy(route, request):
        if request.method == "PUT":
            raw = request.post_data_buffer or b""
            import gzip as gz
            seen["puts"].append(json.loads(gz.decompress(raw) if raw[:2] == b"\x1f\x8b" else raw))
        return data(route, request)
    ctx.route("**/api/data*", spy)
    route = {"h": cohort(POOL)}
    ctx.route(lambda url: "/api/data?cohort" in url, lambda r, q: route["h"](r, q))  # after /api/data: runs first
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg)

    # ── Pool: everyone's totals, at the top of Prop's All insights ──
    sec = pg.locator("[data-strategy]")
    check(sec.count() == 1 and sec.get_attribute("data-strategy") == "pool", "the strategy sits on Prop's All insights, Pool first")
    top = pg.evaluate("() => { const s = document.querySelector('[data-strategy]'), q = document.querySelector('[data-insights-section]'); return !!s && !!q && !!(s.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING); }")
    check(top, "above the book's own questions")
    scope = txt(pg, "[data-strategy-scope]")
    check("3 traders" in scope and "52 trades" in scope and "14 Dec 2026" in scope, f"the pool's scope: 3 traders, 52 trades from 14 Dec ({scope!r})")
    s4 = txt(pg, "[data-strategy-setup='NSS 4H']")
    check("+0.8R" in s4 and "60% won" in s4 and "avg win +2R" in s4 and "avg loss −1R" in s4 and "20 trades" in s4,
          f"NSS 4H: +0.80R a trade, 60% won, +2R / −1R over 20 ({s4!r})")
    s1 = txt(pg, "[data-strategy-setup='NSS 1H']")
    check("7 trades · figures at 20" in s1 and "—" in s1, f"NSS 1H on 7 trades: a count, no ratios ({s1!r})")
    lines = pg.locator("[data-strategy-line]").evaluate_all("els => els.map(e => e.dataset.strategyLine)")
    ob = txt(pg, "[data-strategy-line='ob']")
    check(lines[0] == "ob" and "+2.3R" in ob and "aligned +1.6R" in ob and "not −0.7R" in ob, f"the order block first, its edge +2.30R ({lines[:2]}, {ob!r})")
    smt = txt(pg, "[data-strategy-line='smt']")
    check("30 aligned · 4 not · figures at 20 each" in smt, f"SMT: 4 not aligned isn't enough for a figure ({smt!r})")
    dec = txt(pg, "[data-strategy-month='2026-12']")
    check("75%" in dec and "December 2026" in dec, f"December: 75% by the book ({dec!r})")
    check("3 trades left out" in txt(pg, "[data-strategy-left]"), "the pool's left-out count")
    check(seen["cohort"] == 1, f"the pool asked for once ({seen['cohort']})")

    # ── Mine: your own, from the trades on this device, the same rules ──
    pg.get_by_role("group", name="Whose trades").get_by_role("button", name="Mine").click(); pg.wait_for_timeout(300)
    mscope = txt(pg, "[data-strategy-scope]")
    # on time: a, b, c and Kite's k (4); the late one left out; Gene, NSS Feel and the open one not in it at all
    check("4 trades" in mscope, f"Mine: four of your trades count, Kite's included ({mscope!r})")
    m4 = txt(pg, "[data-strategy-setup='NSS 4H']")
    check("2 trades · figures at 20" in m4, f"Mine, NSS 4H: the A+ (a) and Kite's; the B (b) isn't by the book ({m4!r})")
    check("1 trade left out" in txt(pg, "[data-strategy-left]"), "Mine: the late checklist left out and counted")
    check(pg.locator("[data-strategy-month='2026-12'] [data-strategy-share]").inner_text() == "—", "Mine's month: under 20 graded, no share")
    pg.reload(); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-strategy]").get_attribute("data-strategy") == "mine", "Mine remembered")
    check(seen["cohort"] == 1, f"a reload inside 30 minutes doesn't ask the pool again ({seen['cohort']})")
    pg.get_by_role("group", name="Whose trades").get_by_role("button", name="Pool").click(); pg.wait_for_timeout(200)

    # ── what a sync sends: rows with no money and no words ──
    for _ in range(30):
        if seen["puts"]: break
        pg.wait_for_timeout(200)
    if not seen["puts"]:
        pg.evaluate("() => window.dispatchEvent(new Event('online'))"); pg.wait_for_timeout(1500)
    rows = seen["puts"][-1].get("strategy") if seen["puts"] else None
    check(isinstance(rows, list) and len(rows) == 5, f"the upload carries five rows: a, b, c, k and the late one ({rows and len(rows)})")
    if rows:
        keys = set().union(*[r.keys() for r in rows])
        allowed = {"setup", "book", "phase", "market", "direction", "month", "daily", "range", "smt", "keytime", "ob", "closing", "news", "mw", "grade", "onTime", "exit", "r", "hold", "hour"}
        check(keys <= allowed, f"only pooled fields ({sorted(keys - allowed)})")
        text = json.dumps(rows)
        for bad in ["pnl", "2000", "made-up lesson", "Calm", "FP 100K", "fp1", "FundingPips", "100000"]:
            check(bad not in text, f"no {bad!r} in the rows", quiet=True)
        check(sorted(r["setup"] for r in rows) == ["NSS 1H", "NSS 1H", "NSS 4H", "NSS 4H", "NSS 4H"] and sum(1 for r in rows if not r["onTime"]) == 1,
              "Gene, NSS Feel and the open trade aren't sent; the late one is, marked")
        k = next((r for r in rows if r["book"] == "kite"), {})
        # its R against its first stop: (800 − 798) × 2,500 = ₹5,000 at risk; ₹9,000 less MCX charges is just under +1.8R
        check(k.get("phase") == "kite" and 1.7 < (k.get("r") or 0) < 1.8, f"Kite's trade sent as Kite's, its R against its stop ({k.get('r')})")
        check(all("mw" not in r for r in rows), "no monthly or weekly bias set: the M/W line is left unknown, not 'aligned'")
        a = next((r for r in rows if r["setup"] == "NSS 4H" and r.get("grade") == "A+" and r["book"] == "prop"), {})
        check(a.get("r") == 2 and a.get("exit") == "Target" and a.get("phase") == "funded" and a.get("hold") == 25, f"a row: +2R, Target, funded, held 25 minutes ({a})")

    # ── where it isn't: one account's insights, Kite's ──
    pg.goto(BASE + "prop/insights/fp1"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-strategy]").count() == 0, "not on one account's insights")
    pg.goto(BASE + "kite/insights"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-strategy]").count() == 0, "not on Kite's")

    # ── axe, and a phone ──
    pg.goto(BASE + "prop/insights"); ready(pg); pg.wait_for_timeout(800)
    axe(pg, "the strategy")
    pg.set_viewport_size({"width": 390, "height": 844}); pg.wait_for_timeout(400)
    wide = pg.evaluate("() => [...document.querySelectorAll('[data-strategy] *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length")
    check(wide == 0 and pg.locator("[data-strategy-setup='NSS 4H']").is_visible(), f"a phone: nothing wider than the screen ({wide})")
    pg.set_viewport_size({"width": 1440, "height": 1000})

    # ── without the pool: no key on the servers, no cloud sync ──
    route["h"] = cohort({"error": "The pool isn't set up yet: COHORT_KEY is missing in Vercel", "notSetUp": True}, 503)
    seed(pg)
    why = txt(pg, "[data-strategy-why]")
    check("isn't set up yet" in why and "COHORT_KEY" in why, f"no key: says so ({why!r})")
    pg.get_by_role("group", name="Whose trades").get_by_role("button", name="Mine").click(); pg.wait_for_timeout(200)
    check(pg.locator("[data-strategy-setup='NSS 4H']").count() == 1, "Mine still works")
    ctx.close()
    # a fresh browser: the app on the page before would write its own cloud settings back as it unloads
    ctx = b.new_context(viewport={"width": 1440, "height": 1000}, timezone_id="Asia/Kolkata")
    ctx.route(lambda url: "/api/" in url, lambda r, q: r.fulfill(status=404, json={"error": "no cloud here"}))
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    seed(pg, cloud=False)
    pg.get_by_role("group", name="Whose trades").get_by_role("button", name="Pool").click(); pg.wait_for_timeout(200)
    check("Turn on cloud sync" in txt(pg, "[data-strategy-why]"), "no cloud sync: says how to see the pool")
    check(pg.locator("[data-strategy-setup='NSS 4H']").count() == 0, "and shows no pool figures")
    ctx.close()

def learn_app(b):
    if test_learn.up(): raise SystemExit(f"port {test_learn.PORT} is taken: stop whatever is serving there first")
    srv = test_learn.build_and_serve()
    try:
        ctx = b.new_context(viewport={"width": 1440, "height": 1000}, timezone_id="Asia/Kolkata")
        ctx.route("**/api/data*", Cloud().handler())
        ctx.route(lambda url: "/api/data?cohort" in url, cohort({**POOL, "people": 5, "owner": False}))
        pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
        prop_only = [t for t in TRADES if t["platform"] != "Kite"]
        seed(pg, base=test_learn.BASE, at="prop/insights", trades=prop_only)
        scope = txt(pg, "[data-strategy-scope]")
        check(pg.locator("[data-strategy]").count() == 1 and "5 traders" in scope and "Atul's trades aren't in it this time" in scope,
              f"NSF² Learn: the same pool view; says when Atul's trades aren't in it ({scope!r})")
        check("+0.8R" in txt(pg, "[data-strategy-setup='NSS 4H']"), "the same figures as Atul's app")
        pg.get_by_role("group", name="Whose trades").get_by_role("button", name="Mine").click(); pg.wait_for_timeout(300)
        check("3 trades" in txt(pg, "[data-strategy-scope]"), "a student's Mine: their own three on time")
        axe(pg, "NSF² Learn's strategy")
        ctx.close()
    finally:
        os.killpg(srv.pid, signal.SIGTERM)

def main():
    with sync_playwright() as p:
        b = launch(p)
        owner_app(b)
        learn_app(b)
        b.close()
    finish(errs)

if __name__ == "__main__":
    main()
