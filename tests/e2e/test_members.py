"""Members: your brother's or girlfriend's own Prop-only journal in your app. You add them in Settings and look at their
journals from a third World tab, Personal · Prop · Members: it opens the one you looked at last, a bar names each of
them (one tap switches), read-only, in this same tab, with the passcode this device already syncs with. Their app is
Prop only. A device never mixes two people's journals: connecting with someone else's passcode only offers to switch
to theirs, and an upload names whose journal it carries."""
import datetime as dt, gzip, json, os, re
from playwright.sync_api import sync_playwright
from _nsf import BASE, NO_NUDGES, PASSCODE, check, finish, launch, ready, reset, axe, FAST_SYNC

MEMBER_PASS = "brother-passphrase-1"
SHOTS = os.environ.get("NSF_SHOTS")  # a folder to save screenshots in (optional)
D = dt.date.today().isoformat()
def T(i, plat, sym, pnl, cur=None):
    t = {"id": i, "source": "manual", "platform": plat, "market": sym, "stockName": sym, "direction": "Long", "entry": "100", "exitPrice": "101",
         "qty": "1", "multiplier": 1, "status": "Closed", "pnl": pnl, "date": D, "exitDate": D, "entryTime": "10:00"}
    if cur: t["cur"] = cur
    return t
CORE = lambda trades: {"trades": trades, "fills": [], "ignored": [], "settings": {}, "reviews": {}}
# Made-up journals: yours (one trade), your brother's (two, synced), and gf's (added today, nothing synced yet)
cloud = {"owner": CORE([T("own1", "Kite", "MCX Crude Oil", 5000)]), "bhai": CORE([T("b1", "FundingPips", "EURUSD", 120, "$"), T("b2", "FundingPips", "XAUUSD", -80, "$")])}
registry = {"bhai": MEMBER_PASS}   # the server keeps hashes; plain here
log = {"puts": [], "kite": 0, "views": [], "offline": False, "refused": 0}

def body_of(request):
    b = request.post_data_buffer or b""
    return json.loads(gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b)
def handler(route, request):
    """Behaves like api/_lib/sync.js for what this suite needs"""
    p = request.headers.get("x-nsf-passcode")
    who = "owner" if p == PASSCODE else next((k for k, v in registry.items() if v == p), None)
    q = request.url.split("?", 1)[1] if "?" in request.url else ""
    if log["offline"] and q.startswith("member="): return route.abort("internetdisconnected")
    if not who: return route.fulfill(status=401, json={"error": "Wrong passcode"})
    usage = {"writes30": 0, "allowance": 1300 if who == "owner" else 250, "slow": False, "stopped": False}
    if q.startswith("members"):
        if who != "owner": return route.fulfill(status=403, json={"error": "Only the owner manages members"})
        if request.method == "POST":
            b = body_of(request); registry[b["id"]] = b["passcode"]
        if request.method == "DELETE": registry.pop(q.split("=", 1)[1], None)
        return route.fulfill(json={"members": [{"id": k} for k in sorted(registry)]})
    if request.method == "GET" and q.startswith("member=") and who == "owner":   # a member's passcode here just gets their own
        mid = q.split("=", 1)[1]
        if mid not in registry: return route.fulfill(status=404, json={"error": "No such member"})
        log["views"].append(mid)
        has = mid in cloud
        return route.fulfill(json={"data": cloud.get(mid), "updatedAt": dt.datetime.now(dt.timezone.utc).isoformat() if has else None, "member": mid, "readOnly": True})
    if request.method == "GET":
        extra = {"role": "owner", "members": sorted(registry)} if who == "owner" else {"role": "member", "member": who}
        return route.fulfill(json={"data": cloud.get(who), "version": who + "-v1", "etag": None, "usage": usage, **extra})
    if request.method == "PUT":
        exp = body_of(request).get("expect")
        if exp and exp != ("owner" if who == "owner" else f"member:{who}"):   # the server checks whose journal the upload carries
            log["refused"] += 1
            return route.fulfill(status=412, json={"error": "This passcode opens a different journal", "role": "owner" if who == "owner" else "member", **({} if who == "owner" else {"member": who})})
        log["puts"].append(who)
        if who == "owner": cloud["owner"] = body_of(request)["data"]
        return route.fulfill(json={"version": who + f"-v{len(log['puts']) + 1}", "etag": None, "usage": usage})
    return route.fulfill(status=405, json={})
def kite(route, request):
    log["kite"] += 1
    return route.fulfill(status=401, json={"error": "Wrong passcode"})
def context(b, **kw):
    ctx = b.new_context(**({"viewport": {"width": 1366, "height": 900}, "timezone_id": "Asia/Kolkata"} | kw))
    ctx.route("**/api/data*", handler); ctx.route("**/api/kite/**", kite)
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); reset(pg)
    pg.evaluate("([t, n]) => { localStorage.setItem('nsf_sync_timing', JSON.stringify(t)); eval(n); }", [FAST_SYNC["nsf_sync_timing"], NO_NUDGES])
    return ctx, pg
def device(b, pass_):
    """A computer that connects in Settings → Cloud sync"""
    ctx, pg = context(b)
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(150)
    pg.get_by_label("Passcode").fill(pass_); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    if pg.get_by_role("button", name="Use cloud only").count(): pg.get_by_role("button", name="Use cloud only").click(); pg.wait_for_timeout(500)
    return ctx, pg

ids_now = lambda pg: pg.evaluate("window.__nsf.data().trades.map(t => t.id).sort()")
world_tab = lambda pg, name: pg.locator('[aria-label="World"]').first.get_by_role("button", name=name, exact=True)
bar = lambda pg: pg.locator("[data-viewing]")
note = lambda pg: pg.locator("[data-view-note]").inner_text()
def wait_view(pg, mid):
    pg.wait_for_url(re.compile(r"\?view=" + mid + "$")); ready(pg); pg.wait_for_timeout(700)
def wait_home(pg):
    pg.wait_for_url(re.compile(r"/$")); ready(pg); pg.wait_for_timeout(900)
def no_overflow(pg):
    return pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
def shot(pg, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); pg.screenshot(path=os.path.join(SHOTS, name))

errs = []
with sync_playwright() as p:
    b = launch(p)
    # ── You, in Settings: add, give a new passcode, remove; no passcode warning, even one remembered from before ──
    ctx, pg = device(b, PASSCODE)
    panel = pg.locator("[data-members]")
    check(panel.count() == 1 and panel.locator("[data-member=bhai]").count() == 1 and "Bhai" in panel.locator("[data-member=bhai]").inner_text(), "Settings list your members, by name")
    check("Members tab" in panel.inner_text(), "and say where to look at them")
    form = panel.locator("[data-member-add]")
    form.get_by_label("Name").fill("gf"); form.get_by_role("button", name="Suggest one").click()
    sugg = form.get_by_label("Their passcode").input_value()
    check(re.fullmatch(r"[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}", sugg) is not None, f"a passcode is suggested ({sugg})")
    form.get_by_role("button", name="Add member").click(); pg.wait_for_timeout(500)
    check(registry.get("gf") == sugg and "Gf can sign in now, and shows in your Members tab" in panel.inner_text() and sugg in panel.inner_text(), "added: what to send them, with the link and passcode")
    panel.locator("[data-member=gf]").get_by_role("button", name="New passcode").click()
    new = form.get_by_label("Their passcode").input_value()
    form.get_by_role("button", name="Set passcode").click(); pg.wait_for_timeout(500)
    check(registry.get("gf") == new and new != sugg and "new passcode" in panel.inner_text(), "a new passcode replaces the old one")
    form.get_by_label("Name").fill("temp"); form.get_by_role("button", name="Suggest one").click(); form.get_by_role("button", name="Add member").click(); pg.wait_for_timeout(500)
    panel.locator("[data-member=temp]").get_by_role("button", name="Remove").click()
    panel.locator("[data-member=temp]").get_by_role("button", name="Remove").click(); pg.wait_for_timeout(500)
    check("temp" not in registry and panel.locator("[data-member=temp]").count() == 0 and "data is kept" in panel.inner_text(), "removed after a second tap; their data kept")
    pg.evaluate("() => { const i = JSON.parse(localStorage.getItem('nsf_cloud_info')); localStorage.setItem('nsf_cloud_info', JSON.stringify({ ...i, weakPasscode: true })); }")
    pg.keyboard.press("Escape"); pg.reload(); ready(pg); pg.wait_for_timeout(800)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(300)
    st = pg.get_by_role("dialog").first.inner_text()
    check("passcode is short" not in st.lower() and "passphrase of 12" not in st, "no short-passcode warning (even with an old 'weak' flag on this device)")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)

    # ── The Members tab: Personal · Prop · Members ──
    names = pg.locator('[aria-label="World"]').first.get_by_role("button").all_inner_texts()
    check(names == ["Personal", "Prop", "Members"], f"the World switch has a third tab ({names})")
    # A change still waiting to be saved goes to this device before you leave
    pg.locator("nav.sidebar").get_by_role("button", name="Trades").first.click(); pg.wait_for_timeout(400)
    pg.locator("[data-trade-row] .trade-toggle").first.click(); pg.wait_for_timeout(250)
    pg.locator(".trade.open").get_by_role("button", name="A", exact=True).first.click()
    world_tab(pg, "Members").click()   # within the 400 ms the app waits before saving
    wait_view(pg, "bhai")
    check(bar(pg).count() == 1 and pg.locator("[data-member-chip=bhai][aria-pressed=true]").count() == 1 and pg.locator("[data-member-chip=gf][aria-pressed=false]").count() == 1,
          "the first time it opens the first member, and names each of them")
    check(world_tab(pg, "Members").get_attribute("aria-pressed") == "true", "Members shows as the tab you're on")
    check(note(pg).startswith("Read-only · synced today"), f"read-only, and when they last synced ({note(pg)!r})")
    side = pg.evaluate("""() => { const s = document.querySelector('nav.sidebar'), v = s.querySelector('[data-viewing]'), w = s.querySelector('.world-switch');
      return { inSide: !!v, under: !!(v && w && w.nextElementSibling === v), fits: s.scrollWidth <= s.clientWidth, sync: /Cloud sync/.test(s.innerText) }; }""")
    check(side["inSide"] and side["under"] and side["fits"], f"on a computer the names sit right under the World switch, inside the sidebar ({side})")
    check(not side["sync"], "your own sync status isn't shown over their journal (it isn't synced from here)")
    check(pg.inner_text(".page-date") == "Bhai's journal · read-only", f"the page header says whose ({pg.inner_text('.page-date')!r})")
    check(pg.get_by_role("button", name="Back to mine").count() == 0, "no extra Back button: Personal and Prop are the way back")
    check(ids_now(pg) == ["b1", "b2"], f"their trades, not yours ({ids_now(pg)})")
    pg.locator("nav.sidebar").get_by_role("button", name="Trades").first.click(); pg.wait_for_timeout(400)
    check("EURUSD" in pg.inner_text("main"), "their journal shows")
    axe(pg, "the Members bar")
    shot(pg, "members-desktop.png")
    pg.evaluate("() => { const r = document.querySelector('[data-trade-row] .trade-toggle'); r && r.click(); }"); pg.wait_for_timeout(300)
    g = pg.locator(".trade.open").get_by_role("button", name="A", exact=True)
    if g.count(): g.first.click(); pg.wait_for_timeout(1500)
    check("bhai" not in log["puts"], f"nothing uploaded from the view ({log['puts']})")
    # A change in their journal gets no "saved" message that sounds kept (D13)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(300)
    pg.get_by_role("dialog").get_by_role("button", name="Accounts & capital").first.click(); pg.wait_for_timeout(300)
    pg.get_by_role("dialog", name="Accounts & capital").get_by_role("button", name=re.compile("^(Archive|Restore)$")).first.click(); pg.wait_for_timeout(200)
    toast = pg.locator(".toast").inner_text() if pg.locator(".toast").count() else ""
    check(re.search("(archived|restored)", toast) is not None and toast.endswith("Not kept: this is Bhai's journal, read-only."), f"the message says it isn't kept ({toast!r})")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check("bhai" not in log["puts"], "and still nothing uploaded")
    # One tap switches member
    pg.locator("[data-member-chip=gf]").click(); wait_view(pg, "gf")
    check(pg.locator("[data-member-chip=gf][aria-pressed=true]").count() == 1 and ids_now(pg) == [] and "hasn't synced anything yet" in note(pg), f"one tap: gf's, who hasn't synced yet ({note(pg)!r})")
    # Prop takes you back to yours, on Prop; the edit made before leaving is there
    world_tab(pg, "Prop").click(); wait_home(pg)
    own = pg.evaluate("window.__nsf.data().trades")
    check(bar(pg).count() == 0 and pg.locator(".shell[data-world=prop]").count() == 1 and [t["id"] for t in own] == ["own1"], "Prop: back to your own journal, on Prop")
    check(own[0].get("grade") == "A", f"the change made just before leaving was saved ({own[0].get('grade')})")
    pg.wait_for_timeout(1500)
    check("owner" in log["puts"] and cloud["owner"]["trades"][0].get("grade") == "A", "and it went up to the cloud once you were back")
    # The tab goes back to the one you looked at last
    world_tab(pg, "Members").click(); wait_view(pg, "gf")
    check(pg.locator("[data-member-chip=gf][aria-pressed=true]").count() == 1, "Members opens the one you looked at last (gf)")
    world_tab(pg, "Personal").click(); wait_home(pg)
    check(pg.locator(".shell[data-world=personal]").count() == 1, "Personal: back to yours, on Personal")
    # Settings → View still opens one directly, and keeps a change made in Settings before it (D13)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(300)
    risk0 = pg.evaluate("window.__nsf.data().settings.defaultRiskPct")
    pg.get_by_label("Default risk per trade (%)").fill("0.8")
    pg.locator("[data-members] [data-member=bhai]").get_by_role("button", name="View").click(); wait_view(pg, "bhai")
    check(bar(pg).count() == 1 and ids_now(pg) == ["b1", "b2"] and pg.locator("[data-member-chip=bhai][aria-pressed=true]").count() == 1, "Settings → View opens their journal")
    world_tab(pg, "Personal").click(); wait_home(pg)
    check(bar(pg).count() == 0 and ids_now(pg) == ["own1"], "and Personal brings you back")
    risk1 = pg.evaluate("window.__nsf.data().settings.defaultRiskPct")
    check(float(risk1) == 0.8 and float(risk0) != 0.8, f"the risk changed in Settings just before View was saved ({risk0} → {risk1})")

    # ── When it can't load: it says why, with Try again ──
    pg.goto(BASE + "?view=ghost"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-viewing].err").count() == 1 and "Couldn't load Ghost's journal: No such member" in note(pg), f"a member since removed: says so ({note(pg)!r})")
    check(pg.locator("[data-member-chip=ghost]").count() == 0 and pg.locator("[data-member-chip][aria-pressed=true]").count() == 0 and pg.locator("[data-member-chip]").count() == 2,
          "your real members stay one tap away; the missing one isn't added as a name")
    check(ids_now(pg) == [] and pg.get_by_role("button", name="Try again").count() == 1 and pg.get_by_role("button", name="Back to mine").count() == 1, "an empty journal, not yours; Try again and Back to mine")
    shot(pg, "members-error-desktop.png")
    log["offline"] = True
    pg.goto(BASE + "?view=bhai"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-viewing].err").count() == 1 and "No internet connection" in note(pg), f"offline: says so ({note(pg)!r})")
    log["offline"] = False
    pg.get_by_role("button", name="Try again").click(); wait_view(pg, "bhai")
    check(pg.locator("[data-viewing].err").count() == 0 and ids_now(pg) == ["b1", "b2"], "Try again once back online: their journal")
    pg.evaluate("() => { const c = JSON.parse(localStorage.getItem('nsf_cloud')); localStorage.setItem('nsf_cloud', JSON.stringify({ ...c, enabled: false })); }")
    n = len(log["views"])
    pg.reload(); ready(pg); pg.wait_for_timeout(600)
    check("cloud sync is off on this device" in note(pg) and len(log["views"]) == n, f"cloud sync off here: says so, asks nothing of the cloud ({note(pg)!r})")
    ctx.close()

    # ── Whose journal: looking at a member changes nothing of the cloud; another person's passcode never mixes journals ──
    ctx, pg = context(b, accept_downloads=True)
    pg.reload(); ready(pg); pg.wait_for_timeout(300)
    settings = lambda: (pg.locator("nav").get_by_role("button", name="Settings").click(), pg.wait_for_timeout(250))
    settings()
    pg.get_by_label("Passcode").fill(PASSCODE); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    mine = ids_now(pg)
    check(mine == ["own1"] and pg.evaluate("localStorage.getItem('nsf_data_whose')") == '"owner"', f"connected: the device knows it holds the owner's journal ({mine})")
    world_tab(pg, "Members").click(); wait_view(pg, "bhai")
    settings()
    dlg = pg.get_by_role("dialog").first
    check(dlg.locator("[data-viewing-note]").count() == 1 and "Bhai" in dlg.locator("[data-viewing-note]").inner_text() and dlg.get_by_label("Passcode").count() == 0,
          "looking at Bhai: Settings says why there's no cloud sync to change, and has no Connect box")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    world_tab(pg, "Prop").click(); wait_home(pg)
    settings()
    pg.get_by_role("button", name="Turn off on this device").click(); pg.wait_for_timeout(200)
    puts = list(log["puts"])
    pg.get_by_label("Passcode").fill(MEMBER_PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    other = pg.locator("[data-other-journal]")
    txt = other.inner_text() if other.count() else ""
    check(other.count() == 1 and "This passcode opens Bhai's journal" in txt and "the owner's journal" in txt and "never combined" in txt, f"Bhai's passcode on your device: no Combine, it says whose is whose ({txt[:160]!r})")
    check(pg.get_by_role("button", name=re.compile("Combine")).count() == 0 and log["puts"] == puts and ids_now(pg) == ["own1"], "nothing combined or uploaded, your journal still here")
    shot(pg, "other-journal-desktop.png")
    axe(pg, "the other-journal choice")
    pg.get_by_role("button", name=re.compile("^Cancel, keep")).click(); pg.wait_for_timeout(200)
    check(pg.get_by_label("Passcode").count() == 1 and ids_now(pg) == ["own1"] and pg.evaluate("JSON.parse(localStorage.getItem('nsf_cloud')).enabled") is False, "Cancel: still yours, sync still off")
    pg.get_by_label("Passcode").fill(MEMBER_PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
    with pg.expect_download() as dl:
        pg.get_by_role("button", name="Switch this device to Bhai's journal").click()
    pg.wait_for_timeout(800)
    saved = json.load(open(dl.value.path()))
    check("before-switch" in dl.value.suggested_filename and [t["id"] for t in saved["trades"]] == ["own1"], f"switching: your journal downloads first ({dl.value.suggested_filename})")
    check(ids_now(pg) == ["b1", "b2"] and pg.evaluate("localStorage.getItem('nsf_data_whose')") == '"member:bhai"' and log["puts"] == puts, "then the device holds Bhai's journal, nothing uploaded over anyone's")
    check(cloud["owner"]["trades"][0]["id"] == "own1", "your cloud copy is untouched")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    # The same stored passcode starts opening another journal (say it was given to someone else): nothing syncs either way
    pg.evaluate("p => { const c = JSON.parse(localStorage.getItem('nsf_cloud')); localStorage.setItem('nsf_cloud', JSON.stringify({ ...c, passcode: p })); }", PASSCODE)
    pg.reload(); ready(pg); pg.wait_for_timeout(1200)
    check(ids_now(pg) == ["b1", "b2"], f"a download from the other journal isn't applied ({ids_now(pg)})")
    refused = log["refused"]
    pg.evaluate("() => window.__nsf.sync()"); pg.wait_for_timeout(800)
    check(log["refused"] == refused + 1 and cloud["owner"]["trades"][0]["id"] == "own1", "an upload into it is refused by the server, so the owner's copy stays the owner's")
    settings()
    st = pg.get_by_role("dialog").first.inner_text()
    check("now opens the owner's journal" in st and "nothing was synced" in st, f"and Settings says why ({st[:300]!r})")
    ctx.close()
    # A device that never synced: a member's passcode with only prop trades here asks first and records nothing until
    # you choose; with your Personal trades here it's the journal on this device, never combined into theirs
    for local, want_other in (([T("lp1", "FundingPips", "EURUSD", 50, "$")], False), ([T("lk1", "Kite", "MCX Crude Oil", 900)], True)):
        ctx, pg = context(b)
        pg.evaluate("t => localStorage.setItem('nsf_trades', JSON.stringify(t))", local)
        pg.reload(); ready(pg); pg.wait_for_timeout(500)
        settings()
        puts = list(log["puts"])
        pg.get_by_label("Passcode").fill(MEMBER_PASS); pg.get_by_role("button", name="Connect").click(); pg.wait_for_timeout(800)
        dlg = pg.get_by_role("dialog").first.inner_text()
        if want_other:
            check(pg.locator("[data-other-journal]").count() == 1 and "the journal on this device" in dlg and pg.get_by_role("button", name=re.compile("Combine")).count() == 0,
                  f"never synced, your Personal trade here: only Switch or Cancel ({dlg[:200]!r})")
        else:
            check(pg.get_by_role("button", name=re.compile("Combine")).count() == 1 and "This passcode opens Bhai's journal" in dlg, f"never synced, prop trades only: the usual choice, saying whose it is ({dlg[:200]!r})")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
        pg.reload(); ready(pg); pg.wait_for_timeout(500)
        check(pg.evaluate("localStorage.getItem('nsf_data_whose')") is None and pg.locator(".world-switch").count() >= 1 and log["puts"] == puts and ids_now(pg) == [local[0]["id"]],
              f"left unanswered: nothing recorded, uploaded or switched ({'Personal' if want_other else 'prop'} trade)")
        ctx.close()
    log["puts"].clear()

    # ── On a phone: the three tabs fit beside the logo; the names sit above the tab bar ──
    for w, h in ((390, 844), (360, 740)):
        ctx, pg = context(b, viewport={"width": w, "height": h}, is_mobile=True, has_touch=True)
        pg.evaluate("""p => { localStorage.setItem('nsf_cloud', JSON.stringify({ enabled: true, passcode: p, version: null, syncedAt: null, etag: null }));
          localStorage.setItem('nsf_cloud_info', JSON.stringify({ role: 'owner', members: ['bhai', 'gf'] })); }""", PASSCODE)
        pg.reload(); ready(pg); pg.wait_for_timeout(900)
        sw = pg.locator(".topbar .world-switch")
        fits = pg.evaluate("""() => { const s = document.querySelector('.topbar .world-switch'), bs = [...s.querySelectorAll('button')];
          return bs.length === 3 && bs.every(b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= innerWidth); }""")
        check(sw.count() == 1 and fits and no_overflow(pg), f"{w}px: Personal · Prop · Members fit in the top bar, nothing cut off or scrolling sideways")
        sw.get_by_role("button", name="Members").click(); pg.wait_for_url(re.compile(r"\?view=")); ready(pg); pg.wait_for_timeout(700)
        box = pg.evaluate("""() => { const r = document.querySelector('[data-viewing]').getBoundingClientRect(), t = document.querySelector('.tabbar').getBoundingClientRect();
          return { l: r.left, r: r.right, b: r.bottom, tab: t.top }; }""")
        back = pg.get_by_role("button", name="Back to mine")
        check(box["l"] >= 0 and box["r"] <= w and box["b"] <= box["tab"] and no_overflow(pg), f"{w}px: the members bar sits above the tab bar, inside the screen ({box})")
        check(pg.locator("[data-member-chip]").count() == 2 and pg.locator("[data-member-chip=gf]").is_visible() and not back.is_visible(),
              f"{w}px: both names one tap away; the top switch is the way back (no extra button)")
        clear = pg.evaluate("""() => { window.scrollTo(0, document.documentElement.scrollHeight); const c = document.querySelector('.content');
          const last = [...c.children].filter(e => e.getBoundingClientRect().height > 0).pop(), v = document.querySelector('[data-viewing]');
          return last.getBoundingClientRect().bottom <= v.getBoundingClientRect().top + 1; }""")
        check(clear, f"{w}px: scrolled to the end, the page clears the bar (nothing stuck behind it)")
        pg.evaluate("window.scrollTo(0, 0)")
        if w == 390: axe(pg, "the Members bar on a phone"); shot(pg, "members-phone.png")
        pg.locator("[data-member-chip=gf]").click(); wait_view(pg, "gf")
        pg.locator(".topbar .world-switch").get_by_role("button", name="Prop").click(); wait_home(pg)
        check(bar(pg).count() == 0 and pg.locator(".shell[data-world=prop]").count() == 1, f"{w}px: Prop up top takes you home")
        ctx.close()

    # ── Your brother's device: his own passcode, his own journal, Prop only, no Members tab ──
    kite_before = log["kite"]
    ctx, pg = device(b, MEMBER_PASS)
    st = pg.get_by_role("dialog").first.inner_text()
    check("Signed in as Bhai" in pg.locator("[data-member-of]").inner_text(), "his Settings say whose app it is")
    check(pg.locator("[data-members]").count() == 0 and "Capital now" not in st and "Weekly loss ceiling" not in st and "Kite" not in st and "₹" not in st and "prop accounts" in st.lower(),
          "his Settings: no members, nothing of your Personal side (capital, weekly ceiling, Kite)")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator(".world-switch").count() == 0, "Prop only for him: no World switch, no Members tab")
    check(ids_now(pg) == ["b1", "b2"], "his own trades")
    pg.reload(); ready(pg); pg.wait_for_timeout(1200)
    check(pg.locator(".world-switch").count() == 0 and log["kite"] == kite_before, "still Prop only after a reload, and no Kite calls")
    # A member's passcode can't look at anyone: even his own name in the link shows as an error, not as a view
    pg.goto(BASE + "?view=bhai"); ready(pg); pg.wait_for_timeout(700)
    check(pg.locator("[data-viewing].err").count() == 1 and "only the owner's app" in note(pg) and ids_now(pg) == [] and pg.locator(".world-switch").count() == 0,
          f"a member opening a view link: told only the owner can, nothing shown ({note(pg)!r})")
    check(pg.get_by_role("button", name="Back to mine").count() == 1, "with a way back")
    # Turned off on his browser, it's an ordinary app again, not stuck on Prop only (D13)
    pg.goto(BASE); ready(pg); pg.wait_for_timeout(600)
    pg.locator("nav").get_by_role("button", name="Settings").click(); pg.wait_for_timeout(300)
    pg.get_by_role("button", name="Turn off on this device").click(); pg.wait_for_timeout(300)
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    check(pg.locator(".world-switch").count() == 1, "sync turned off: Personal and Prop again")
    pg.reload(); ready(pg); pg.wait_for_timeout(600)
    check(pg.locator(".world-switch").count() == 1 and pg.evaluate("JSON.parse(localStorage.getItem('nsf_cloud_info') || 'null')?.role ?? null") is None, "and after a reload (no member role kept)")
    ctx.close()

    # ── Her device (gf, nothing synced yet): her prop accounts are hers, none of your FundingPips or FundedNext ──
    ctx, pg = device(b, registry["gf"])
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    chips = lambda: pg.locator('[aria-label="Account filter"]').first.get_by_role("button").all_inner_texts()
    check(chips() == ["All prop"], f"before she adds one: no FundingPips or FundedNext chips ({chips()})")
    pg.locator("nav.sidebar").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(400)
    first = pg.get_by_role("button", name="Add your prop account")
    check(first.count() == 1, "her empty dashboard leads with adding her prop account")
    first.click(); pg.wait_for_timeout(300)
    dlg = pg.get_by_role("dialog", name="Accounts & capital")
    listed = dlg.locator(".list-row .row-title").all_inner_texts()
    check("FundedNext" not in listed and "FundingPips" not in listed, f"…nor in her Accounts ({listed})")
    dlg.get_by_role("button", name="Add a prop account").click(); pg.wait_for_timeout(200)
    form = dlg.get_by_role("form", name="New account")
    picked = [form.get_by_label("Firm", exact=True).input_value(), form.get_by_label("Program", exact=True).input_value(), form.get_by_label("Server clock", exact=True).input_value()]
    check(picked == ["BrightFunded", "bf-2step", "cet"], f"a new one starts on BrightFunded, 2-Step Bright, its CET clock ({picked})")
    form.get_by_label("Name").fill("BrightFunded 10K"); form.get_by_label("Account size ($)").fill("10000")
    form.get_by_role("button", name="Add account").click(); pg.wait_for_timeout(400)
    acc = [a for a in pg.evaluate("Object.entries(window.__nsf.data().settings.accounts || {})") if a[1].get("name") == "BrightFunded 10K"]
    check(len(acc) == 1 and acc[0][1].get("firm") == "BrightFunded" and acc[0][1].get("program") == "bf-2step" and acc[0][1].get("tz") == "cet", f"saved as BrightFunded ({acc and acc[0][1]})")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.locator("nav.sidebar").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(500)
    check(chips() == ["BrightFunded 10K"], f"her chips: just her account ({chips()})")
    side = pg.inner_text("nav.sidebar [data-prop=side]")
    check("BrightFunded 10K" in side and "FundingPips" not in side, f"the sidebar's active accounts: hers ({side[:160]!r})")
    cockpit = pg.inner_text("main")
    check("$400" in cockpit and "$800" in cockpit and "0 of 5" in cockpit, f"before any trades, her cockpit has BrightFunded's limits: $400 a day (4%), $800 to the max line (8%), 5 trading days ({cockpit[:300]!r})")
    check(re.search(r"resets [34]:30 AM IST", cockpit) is not None and "Kite" not in cockpit, "its day resets at midnight CET (4:30 AM IST in winter, 3:30 in EU summer); nothing about Kite")
    check(pg.get_by_role("button", name="Import trades").count() == 1, "and it asks for her trades")
    # Her trades, copied from BrightFunded's dashboard on her phone and pasted (made-up rows in its layout)
    pg.locator("nav.sidebar").get_by_role("button", name="Import").click(); pg.wait_for_timeout(400)
    check("BrightFunded" in pg.inner_text("main"), "Import names BrightFunded")
    bf_rows = "\n".join([
        "Trade\tAction\tSymbol\tVolume\tOpen Time\tClose Time\tOpen Price\tClose Price\tProfit\tPNL Card",
        "#7700003\tSell\tXAU/USD\t10\t04.11.2026 17:52 PM\t04.11.2026 18:02 PM\t$4,000.00\t$4,010.00\t-$100.40\t", "undefined",
        "#7700002\tBuy\tUSD/CAD\t200000\t03.11.2026 22:58 PM\t04.11.2026 02:54 AM\t$1.40000\t$1.40200\t$279.31\t", "undefined",
        "#7700001\tSell\tUSD/JPY\t100000\t03.11.2026 09:05 AM\t03.11.2026 12:00 PM\t¥150.000\t¥150.150\t-$102.90\t", "undefined"])
    pg.get_by_label("Trade history").fill(bf_rows); pg.wait_for_timeout(400)
    fmt = pg.locator("[data-paste-format]")
    check(fmt.count() == 1 and fmt.get_attribute("data-paste-format") == "bf-table" and "BrightFunded's trade history, into BrightFunded 10K" in fmt.inner_text(), "read as BrightFunded's trade history, into her account")
    clockSeg = pg.get_by_role("group", name="The times on the page are")
    check(clockSeg.get_by_role("button", name="India time").get_attribute("aria-pressed") == "true", "its times read as India time (this phone's)")
    pg.get_by_role("button", name="Save 3 trades to BrightFunded 10K").click(); pg.wait_for_timeout(600)
    check("Pasted into BrightFunded 10K: 3 new" in pg.inner_text("main"), "saved: 3 new")
    mine = pg.evaluate("window.__nsf.data().trades")
    gold = [t for t in mine if t.get("stockName") == "XAUUSD"]
    check(len(mine) == 3 and len(gold) == 1 and gold[0]["entryTime"] == "17:52" and gold[0]["direction"] == "Short" and abs(float(gold[0]["qty"]) - 0.1) < 1e-9 and gold[0].get("tickets") == ["7700003"],
          f"gold: 10 units = 0.1 lots, short at 5:52 PM India time, with its trade number ({gold and {k: gold[0].get(k) for k in ('entryTime', 'direction', 'qty', 'tickets')}})")
    start = [a for a in pg.evaluate("Object.values(window.__nsf.data().settings.accounts)") if a.get("name") == "BrightFunded 10K"][0].get("start")
    check(start == "2026-11-03", f"added today, its trades from the 3rd: the account starts with its first trade ({start})")
    net = sum(t["pnl"] + t.get("commission", 0) + t.get("swap", 0) for t in mine)
    check(abs(net - 76.01) < 0.02, f"the three net to the dashboard's +$76.01 ({net:.2f})")
    pg.get_by_label("Trade history").fill(bf_rows); pg.wait_for_timeout(400)
    check(pg.get_by_role("button", name="Nothing new").count() == 1, "pasted again: nothing new")
    pg.locator("nav.sidebar").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(600)
    cockpit = pg.inner_text("main")
    check("2 of 5" in cockpit, f"two trading days counted toward BrightFunded's five ({cockpit[:200]!r})")
    pg.wait_for_timeout(1500)
    ctx.close()
    b.close()
finish(errs)
