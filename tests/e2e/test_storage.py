"""On-device storage: IndexedDB move-over, saves surviving reloads, data far beyond localStorage's ~5 MB,
the recovery screen, two-step backup restore, and a loud warning when the device refuses to save."""
import re, json, os, random
from playwright.sync_api import sync_playwright
from _nsf import BASE, check, finish, launch, nsf, ready, reset, tmp_path, open_trade

H = "symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time,expiry_date"

def big_csv(n_round_trips):
    """~4 fills per round trip, all synthetic."""
    rng = random.Random(5); rows = []; tid = 1_000_000; oid = 5_000_000
    for i in range(n_round_trips):
        y, m, d = 2021 + i // 3000, 1 + (i // 250) % 12, 1 + i % 27
        sym = f"S{i % 80:02d}{y % 100:02d}{['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][m-1]}FUT"
        day = f"{y}-{m:02d}-{d:02d}"; px = rng.uniform(100, 3000)
        for side, hh, p in (("buy", 10, px), ("sell", 14, px * rng.uniform(0.97, 1.04))):
            oid += 1
            for k in range(2):
                tid += 1
                rows.append(f"{sym},,{day},NSE,FO,,{side},false,250,{p:.2f},{tid},{oid},{day}T{hh}:{10+k:02d}:00,{day}")
    path = tmp_path("big_storage.csv"); open(path, "w").write(H + "\n" + "\n".join(rows) + "\n")
    return path, len(rows)

errs = []
with sync_playwright() as p:
    b = launch(p)
    ctx = b.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))

    # 1. Data saved by the old version (localStorage) moves into IndexedDB, and stays mirrored for older versions
    pg.goto(BASE); reset(pg)
    seed = [{"id": f"m{i}", "source": "manual", "platform": "Offline", "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": "Long",
             "entry": "72000", "exitPrice": "72100", "qty": "1", "multiplier": 10, "pnl": 1000, "status": "Closed", "date": "2026-10-01", "exitDate": "2026-10-01", "segment": "COM"} for i in range(3)]
    pg.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", seed)
    pg.reload(); pg.wait_for_timeout(800)
    check(len(nsf(pg, "trades")) == 3, "old localStorage trades load")
    in_idb = lambda: pg.evaluate("""() => new Promise(res => { const r = indexedDB.open('nsf'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('nsf_trades'); g.onsuccess = () => { res((g.result || []).length); r.result.close(); }; }; })""")
    check(in_idb() == 3, "and move into IndexedDB")
    check(len(json.loads(pg.evaluate("localStorage.getItem('nsf_trades')") or "[]")) == 3, "with a copy left where older versions look (a rollback still finds them)")
    pg.reload(); pg.wait_for_timeout(800)
    check(len(nsf(pg, "trades")) == 3, "still there after a reload")

    # 1b. Rolled back to an older version and back: what it changed is kept, and an empty copy never wins
    pg.evaluate("""() => { const t = JSON.parse(localStorage.getItem('nsf_trades')); t[0].grade = 'C'; localStorage.setItem('nsf_trades', JSON.stringify(t)); }""")
    pg.reload(); pg.wait_for_timeout(800)
    check(nsf(pg, "trades")[0].get("grade") == "C", "an edit an older version made (rollback) is picked up")
    check(in_idb() == 3, "and saved into IndexedDB")
    pg.evaluate("""() => { const t = JSON.parse(localStorage.getItem('nsf_trades')); localStorage.setItem('nsf_trades', JSON.stringify(t.filter(x => x.id !== 'm1'))); }""")
    pg.reload(); pg.wait_for_timeout(800)
    check(sorted(t["id"] for t in nsf(pg, "trades")) == ["m0", "m2"], "a trade the older version deleted stays deleted")
    pg.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", seed); pg.reload(); pg.wait_for_timeout(800)  # put m1 back
    # an older version that saw no mirror (it had been dropped) starts empty and writes "[]": never replaces the journal
    pg.evaluate("() => { localStorage.removeItem('nsf_mirror_meta'); localStorage.setItem('nsf_trades', '[]'); localStorage.setItem('nsf_fills', '[]'); localStorage.setItem('nsf_ignored', '[]'); }")
    pg.reload(); pg.wait_for_timeout(800)
    check(len(nsf(pg, "trades")) == 3, "an empty copy from an older version doesn't wipe the journal")
    check(len(json.loads(pg.evaluate("localStorage.getItem('nsf_trades')") or "[]")) == 3, "and the copy is refilled")

    # 2. An edit survives a reload, even one made the instant before closing
    pg.locator("nav").get_by_role("button", name="Trades").click(); pg.wait_for_timeout(300)
    pg.locator(".grade-group").first.get_by_role("button", name="Grade A", exact=True).click(); pg.wait_for_timeout(700)
    pg.reload(); pg.wait_for_timeout(800)
    check(any(t.get("grade") == "A" for t in nsf(pg, "trades")), "a grade survives a reload")
    pg.locator("nav").get_by_role("button", name="Trades").click(); pg.wait_for_timeout(300)
    pg.locator(".grade-group").first.get_by_role("button", name="Grade B").click()
    pg.reload(); ready(pg); pg.wait_for_timeout(300)  # no pause: the save starts from the close handler itself
    check(any(t.get("grade") == "B" for t in nsf(pg, "trades")), "a grade made just before closing survives")
    pg.locator("nav").get_by_role("button", name="Trades").click(); pg.wait_for_timeout(300)
    row = open_trade(pg.locator("[data-trade-row]").first, wait=200)   # notes: under More (JR2)
    note = row.get_by_label("Key lesson"); note.click(); note.press_sequentially("typed then closed", delay=0)
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    check(any(t.get("whatLearned") == "typed then closed" for t in nsf(pg, "trades")), "a note typed just before closing survives")
    pg.locator("nav").get_by_role("button", name="Trades").click(); pg.wait_for_timeout(300)
    row = pg.locator("[data-trade-row]").first; row.locator(".trade-toggle").click(); pg.wait_for_timeout(200)
    stop = row.get_by_label("Stop loss"); stop.click(); stop.press_sequentially("71950", delay=0)
    pg.evaluate("() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }")
    check(any(t.get("stopLoss") == "71950" for t in nsf(pg, "trades")), "switching away mid-typing keeps what was typed")
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    check(any(t.get("stopLoss") == "71950" for t in nsf(pg, "trades")), "and it was saved")

    # 3. Far more than localStorage could ever hold (~6 MB of fills): nothing is lost
    path, n = big_csv(3800)
    pg.locator("nav").get_by_role("button", name="Import").click()
    pg.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", path)
    pg.get_by_role("button", name="Import all").wait_for(timeout=60000); pg.get_by_role("button", name="Import all").click()
    pg.wait_for_timeout(2500)
    size = pg.evaluate("JSON.stringify(window.__nsf.data().fills).length + JSON.stringify(window.__nsf.data().trades).length")
    check(size > 5_200_000, f"test data is beyond localStorage's limit ({size / 1e6:.1f} M chars)")
    pg.evaluate("window.__nsf.flush()"); pg.reload(); pg.wait_for_timeout(2500)
    check(len(nsf(pg, "fills")) == n, f"all {n} fills reload from IndexedDB ({len(nsf(pg, 'fills') or [])})")
    check(pg.get_by_text("couldn't save your latest changes").count() == 0, "no save warning")
    check(pg.evaluate("localStorage.getItem('nsf_fills')") is None, "too big to mirror: the localStorage copy is removed, not left half-written")
    # rolled back with no mirror: the older version starts empty and logs one trade; rolling forward keeps everything
    n_trades = len(nsf(pg, "trades"))
    one = {**seed[0], "id": "logged-during-rollback"}
    pg.evaluate("t => { localStorage.setItem('nsf_trades', JSON.stringify([t])); localStorage.setItem('nsf_fills', '[]'); localStorage.setItem('nsf_ignored', '[]'); }", one)
    pg.reload(); ready(pg); pg.wait_for_timeout(2500)
    ts = nsf(pg, "trades")
    check(len(nsf(pg, "fills")) == n and any(t["id"] == "logged-during-rollback" for t in ts) and len(ts) >= n_trades, f"an older version's one trade is added, nothing lost ({len(ts)} trades, {len(nsf(pg, 'fills'))} fills)")

    # 4. A damaged record shows the recovery screen, with a working backup button
    ctx_b = b.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg2 = ctx_b.new_page(); pg2.on("pageerror", lambda e: None)
    pg2.goto(BASE); reset(pg2)
    pg2.evaluate("""localStorage.setItem('nsf_trades', JSON.stringify([{ id: 'z', status: 'Closed', date: 12345, pnl: 1, platform: 'Kite' }]))""")
    pg2.reload(); pg2.wait_for_timeout(1000)
    check(pg2.get_by_text("Something broke on this screen").count() == 1, "recovery screen instead of a blank page")
    with pg2.expect_download() as dl:
        pg2.get_by_role("button", name="Download a backup").click()
    saved = json.load(open(dl.value.path()))
    check(len(saved.get("trades", [])) == 1, "recovery backup contains the data")
    pg2.close()

    # 5. Restore is two steps, and what it replaces downloads first
    ctx_c = b.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg3 = ctx_c.new_page(); pg3.goto(BASE); reset(pg3)
    pg3.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", seed[:2]); pg3.reload(); pg3.wait_for_timeout(800)
    bk = tmp_path("restore.json"); json.dump({"trades": seed, "settings": {"totalCapital": 777}, "exportedAt": "2026-10-01T10:00:00Z"}, open(bk, "w"))
    pg3.locator("nav").get_by_role("button", name="Settings").click(); pg3.wait_for_timeout(200)
    pg3.locator("input[type=file][accept*=json]").set_input_files(bk); pg3.wait_for_timeout(300)
    check(pg3.get_by_text("Replace everything with this backup?").count() == 1, "restore asks first, showing what's in the file")
    check(len(nsf(pg3, "trades")) == 2, "nothing replaced before confirming")
    with pg3.expect_download() as dl2:
        pg3.get_by_role("button", name="Replace with backup").click()
    check("before-restore" in dl2.value.suggested_filename, f"current data downloaded first ({dl2.value.suggested_filename})")
    pg3.wait_for_timeout(400)
    check(len(nsf(pg3, "trades")) == 3, "backup applied after confirming")
    # 5a. An add-only file puts its trades in alongside yours and replaces nothing (past P&L-only trades, made up)
    past = [{"id": f"pnl_test_{i}", "source": "manual", "pnlOnly": True, "platform": "Offline", "market": m, "stockName": m, "direction": "", "entry": "", "exitPrice": "",
             "qty": str(lots), "multiplier": mult, "pnl": pnl, "status": "Closed", "date": "2026-10-01", "exitDate": "2026-10-01", "entryTime": "00:00", "segment": "COM"}
            for i, (m, lots, mult, pnl) in enumerate([("MCX Silver", 2, 30, -12000), ("MCX Gold", 1, 100, 8000)])]
    add = tmp_path("add.json"); json.dump({"nsf": "add-trades", "trades": past}, open(add, "w"))
    before = len(nsf(pg3, "trades")); cap = nsf(pg3, "settings").get("totalCapital")
    pg3.locator("input[type=file][accept*=json]").set_input_files(add); pg3.wait_for_timeout(300)
    check(pg3.get_by_text("Add 2 trades to your journal?").count() == 1 and pg3.get_by_text("Replace everything").count() == 0, "an add-only file says it only adds")
    pg3.get_by_role("button", name="Add 2 trades").click(); pg3.wait_for_timeout(400)
    ts = nsf(pg3, "trades")
    check(len(ts) == before + 2 and nsf(pg3, "settings").get("totalCapital") == cap, "two trades added, nothing else changed")
    pg3.locator("input[type=file][accept*=json]").set_input_files(add); pg3.wait_for_timeout(300)
    check(pg3.get_by_role("button", name="Nothing new").count() == 1, "the same file again adds nothing")
    pg3.get_by_role("alert").filter(has_text="this file only adds").get_by_role("button", name="Cancel").click(); pg3.wait_for_timeout(150)
    # 5a'. A prop trade dated another way (03/11/2026, with a time) is left out and counted, and the app keeps working
    odd = [{"id": "odd_fmt", "source": "manual", "platform": "FundingPips", "market": "XAUUSD", "stockName": "XAUUSD", "direction": "Long", "cur": "$",
            "entry": "2400", "exitPrice": "2399", "qty": "0.1", "multiplier": 100, "pnl": -10, "status": "Closed", "date": "03/11/2026", "entryTime": "10:00",
            "exitDate": "03/11/2026", "exitTime": "11:00"},
           {"id": "ok_fmt", "source": "manual", "platform": "FundingPips", "market": "XAUUSD", "stockName": "XAUUSD", "direction": "Long", "cur": "$",
            "entry": "2400", "exitPrice": "2401", "qty": "0.1", "multiplier": 100, "pnl": 10, "status": "Closed", "date": "2026-11-03", "entryTime": "10:00",
            "exitDate": "2026-11-03", "exitTime": "11:00"}]
    oddf = tmp_path("odd.json"); json.dump({"nsf": "add-trades", "trades": odd}, open(oddf, "w"))
    pg3.on("pageerror", lambda e: errs.append(str(e)))
    n_err = len(errs)
    pg3.locator("input[type=file][accept*=json]").set_input_files(oddf); pg3.wait_for_timeout(300)
    msg = pg3.get_by_role("alert").filter(has_text="Add 1 trade").inner_text() if pg3.get_by_role("alert").filter(has_text="Add 1 trade").count() else ""
    check("1 trade in the file is left out" in msg and "YYYY-MM-DD" in msg, f"the badly dated one is left out, and it says so ({msg[:200]!r})")
    pg3.get_by_role("button", name="Add 1 trade").click(); pg3.wait_for_timeout(400)
    ids = [t["id"] for t in nsf(pg3, "trades")]
    check("ok_fmt" in ids and "odd_fmt" not in ids, "only the readable one is added")
    pg3.reload(); ready(pg3); pg3.wait_for_timeout(500)
    pg3.locator("nav").get_by_role("button", name="Dashboard").click(); pg3.wait_for_timeout(400)
    check(len(errs) == n_err and pg3.locator("main").count() == 1, f"the app opens fine afterwards ({errs[n_err:]})")
    # …and one that got in anyway (an older version, another device) can't crash the cockpit
    pg3.evaluate("""t => { const all = JSON.parse(localStorage.getItem('nsf_trades') || '[]'); localStorage.setItem('nsf_trades', JSON.stringify([t, ...all]));
      const s = JSON.parse(localStorage.getItem('nsf_settings') || '{}');  // a sized, funded account, so its cockpit works the trade out
      localStorage.setItem('nsf_settings', JSON.stringify({ ...s, accounts: { ...(s.accounts || {}), FundingPips: { size: 10000, phase: 'funded', program: 'fp-2step' } } })); }""", odd[0])
    pg3.reload(); ready(pg3); pg3.wait_for_timeout(600)
    pg3.locator('[aria-label="World"]').first.get_by_role("button", name="Prop", exact=True).click(); pg3.wait_for_timeout(600)
    check(len(errs) == n_err and pg3.locator("main").count() == 1 and pg3.get_by_text("Something broke on this screen").count() == 0, f"a badly dated trade already saved: the Prop dashboard still opens ({errs[n_err:]})")
    pg3.locator('[aria-label="World"]').first.get_by_role("button", name="Personal", exact=True).click(); pg3.wait_for_timeout(300)
    pg3.locator("nav").get_by_role("button", name="Settings").click(); pg3.wait_for_timeout(200)
    pg3.keyboard.press("Escape"); pg3.wait_for_timeout(200)
    pg3.locator("nav").get_by_role("button", name=re.compile("^Trades")).first.click(); pg3.wait_for_timeout(300)
    row = pg3.locator("[data-trade-id='pnl_test_0']")
    check("P&L only" in row.inner_text() and row.locator(".row-title").inner_text().startswith("Silver"), f"a trade without prices shows as P&L only, named as its market ({row.locator('.row-title').inner_text()!r})")
    open_trade(row, wait=200)   # the account's details: under More (JR2)
    det = pg3.locator(".trade.open").inner_text()
    check("Your 50% of the account's" in det and "commission ₹5.0K yours" in det, f"Offline's ₹5,000 a lot: 2 lots, half of it yours ({det[:160]!r})")
    pg3.close()

    # 5b. "Clear everything" asks twice and downloads what it deletes
    ctx_d = b.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg5 = ctx_d.new_page(); pg5.goto(BASE); reset(pg5)
    pg5.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", seed); pg5.reload(); pg5.wait_for_timeout(800)
    pg5.locator("nav").get_by_role("button", name="Settings").click(); pg5.wait_for_timeout(300)   # Settings → Your data (LG6)
    pg5.get_by_role("button", name="Clear everything").click(); pg5.wait_for_timeout(100)
    check(len(nsf(pg5, "trades")) == 3, "first tap only arms the clear")
    with pg5.expect_download() as dl3:
        pg5.get_by_role("button", name="Tap again to delete all 3 trades").click()
    check("before-clear" in dl3.value.suggested_filename and len(json.load(open(dl3.value.path()))["trades"]) == 3, "a backup of what's cleared downloads first")
    check(len(nsf(pg5, "trades")) == 0, "then everything is cleared")
    pg5.reload(); ready(pg5); pg5.wait_for_timeout(400)  # straight after: the clear must not come undone
    check(len(nsf(pg5, "trades")) == 0, "and stays cleared after an immediate reload")
    pg5.close()

    # 5c. IndexedDB not answering at launch: carry on from the localStorage copy, and hand edits back to IndexedDB later
    ctx_e = b.new_context(viewport={"width": 1400, "height": 900})
    pg6 = ctx_e.new_page(); pg6.goto(BASE); reset(pg6)
    pg6.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", seed); pg6.reload(); pg6.wait_for_timeout(800)
    # IndexedDB "breaks" while the test flag is set (it still holds the older copy underneath)
    ctx_e.add_init_script("""(() => { if (localStorage.getItem('test_idb_broken') !== '1') return;
      indexedDB.open = function () { const r = {}; setTimeout(() => { r.error = new Error('broken'); r.onerror && r.onerror(); }, 0); return r; }; })()""")
    pg6.evaluate("localStorage.setItem('test_idb_broken', '1')"); pg6.reload(); pg6.wait_for_timeout(1000)
    check(len(nsf(pg6, "trades")) == 3, "IndexedDB down at launch: the localStorage copy loads")
    pg6.locator("nav").get_by_role("button", name="Trades").click(); pg6.wait_for_timeout(300)
    pg6.locator(".grade-group").first.get_by_role("button", name="Grade B").click(); pg6.wait_for_timeout(800)
    pg6.evaluate("localStorage.removeItem('test_idb_broken')"); pg6.reload(); ready(pg6); pg6.wait_for_timeout(500)
    check(any(t.get("grade") == "B" for t in nsf(pg6, "trades")), "the edit made meanwhile beats IndexedDB's older copy once it's back")
    pg6.reload(); ready(pg6); pg6.wait_for_timeout(500)
    check(any(t.get("grade") == "B" for t in nsf(pg6, "trades")), "and has moved into IndexedDB")
    pg6.close()

    # 5c2. Kite positions rebuilt after combining another version's copy are saved, not just shown
    ctx_k = b.new_context(viewport={"width": 1400, "height": 900})
    pk = ctx_k.new_page(); pk.goto(BASE); reset(pk); pk.reload(); ready(pk)
    pk.locator("nav").get_by_role("button", name="Import").click()
    pk.set_input_files("input[type=file][accept*=csv]:not([data-month-files]):not([data-statement-files])", os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fixtures", "fo_tradebook.csv"))
    pk.get_by_role("button", name="Import all").wait_for(timeout=30000); pk.get_by_role("button", name="Import all").click(); pk.wait_for_timeout(1500)
    pk.evaluate("window.__nsf.flush()"); pk.wait_for_timeout(300)
    kt = [t for t in nsf(pk, "trades") if t.get("source") == "kite_import" and t.get("status") == "Closed"][0]
    # an older version (no mirror meta: it started from scratch) deleted that position: its fills are ignored there
    pk.evaluate("""k => { localStorage.removeItem('nsf_mirror_meta');
      const t = JSON.parse(localStorage.getItem('nsf_trades')).filter(x => x.id !== k.id); localStorage.setItem('nsf_trades', JSON.stringify(t));
      const ig = JSON.parse(localStorage.getItem('nsf_ignored') || '[]'); localStorage.setItem('nsf_ignored', JSON.stringify([...ig, ...k.fillKeys])); }""", kt)
    pk.reload(); ready(pk); pk.wait_for_timeout(1200)
    check(not any(t["id"] == kt["id"] for t in nsf(pk, "trades")), "combined: the deleted Kite position stays out (its fills are ignored)")
    pk.reload(); ready(pk); pk.wait_for_timeout(800)
    check(not any(t["id"] == kt["id"] for t in nsf(pk, "trades")), "and still out on the next launch (the rebuild was saved)")
    pk.close()

    # 5c3. IndexedDB down while the only other copy is a partial one from another version: read-only, not a fresh start
    ctx_p = b.new_context(viewport={"width": 1400, "height": 900})
    ctx_p.add_init_script("""(() => { if (localStorage.getItem('test_idb_broken') !== '1') return;
      indexedDB.open = function () { const r = {}; setTimeout(() => { r.error = new Error('broken'); r.onerror && r.onerror(); }, 0); return r; }; })()""")
    pp = ctx_p.new_page(); pp.goto(BASE); reset(pp)
    pp.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", seed); pp.reload(); ready(pp); pp.wait_for_timeout(600)
    pp.evaluate("t => { localStorage.removeItem('nsf_mirror_meta'); localStorage.setItem('nsf_trades', JSON.stringify([t])); localStorage.setItem('test_idb_broken', '1'); }", {**seed[0], "id": "only-one"})
    pp.reload(); pp.wait_for_timeout(1200)
    check(pp.get_by_text("couldn't open its saved trades").count() == 1, "IndexedDB down + a smaller copy from another version: read-only warning")
    pp.evaluate("localStorage.removeItem('test_idb_broken')"); pp.reload(); ready(pp); pp.wait_for_timeout(800)
    ids_now = sorted(t["id"] for t in nsf(pp, "trades"))
    check(ids_now == ["m0", "m1", "m2", "only-one"], f"once IndexedDB is back, both copies are combined ({ids_now})")
    pp.close()

    # 5d. IndexedDB failing with no other copy: show nothing, save nothing, sync nothing
    ctx_f = b.new_context(viewport={"width": 1400, "height": 900})
    ctx_f.add_init_script("indexedDB.open = function () { const r = {}; setTimeout(() => { r.error = new Error('broken'); r.onerror && r.onerror(); }, 0); return r; };")
    calls = []
    ctx_f.route("**/api/**", lambda route, request: (calls.append(request.url), route.fulfill(json={}))[1])
    pg8 = ctx_f.new_page(); pg8.goto(BASE); ready(pg8)
    pg8.evaluate("localStorage.setItem('nsf_cloud', JSON.stringify({ enabled: true, passcode: 'x', version: 'v1', syncedAt: 1 }))")
    pg8.reload(); pg8.wait_for_timeout(1200)
    check(pg8.get_by_text("couldn't open its saved trades").count() == 1, "a clear warning instead of an empty journal")
    check(calls == [], f"no cloud calls while the data couldn't be read ({calls[:2]})")
    check(pg8.evaluate("localStorage.getItem('nsf_trades')") is None, "and nothing written over the real data")
    pg8.close()

    # 6. When the device refuses to save, say so
    ctx2 = b.new_context(viewport={"width": 1400, "height": 900})
    ctx2.add_init_script("""
      IDBObjectStore.prototype.put = function () { throw new DOMException('full', 'QuotaExceededError'); };
      const orig = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('nsf_trades') || String(k).startsWith('nsf_fills') || String(k).startsWith('nsf_ignored')) throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); };
    """)
    pg4 = ctx2.new_page(); pg4.goto(BASE); pg4.wait_for_timeout(500)
    pg4.keyboard.press("n"); pg4.wait_for_timeout(200)
    qa = pg4.locator(".qa")
    qa.get_by_role("button", name="Offline").click(); qa.get_by_role("button", name="Gold Mini").click(); qa.get_by_role("button", name="Long").click()
    pg4.get_by_label("Entry", exact=True).fill("72000"); pg4.get_by_label("Exit", exact=True).fill("72100")
    qa.get_by_role("button", name="Next", exact=True).click(); pg4.get_by_label("Lots / quantity").fill("1")
    qa.get_by_role("button", name="Next", exact=True).click(); qa.get_by_role("button", name="Save trade").click()
    pg4.wait_for_timeout(1000)
    check(pg4.get_by_text("couldn't save your latest changes").count() == 1, "a refused save shows a warning with an export button")
    b.close()
finish([e for e in errs if "12345" not in e])
