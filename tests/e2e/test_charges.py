"""Charges & taxes, after-tax figures and the custom date range, checked against an independent calculation
straight from the tradebook rows. Uses the synthetic fixture; point NSF_TRADEBOOK at a real Kite tradebook to
run the same checks on it locally (never commit real tradebooks: this repo is public)."""
import datetime as dt, os, re
from playwright.sync_api import sync_playwright
from _nsf import (BASE, FIXTURES, amt, check, finish, fmt_abs, launch, axe, read_tradebook, round_trips,
                  tradebook_totals, window_totals)

CSV = os.environ.get("NSF_TRADEBOOK") or os.path.join(FIXTURES, "fo_tradebook.csv")
rows = read_tradebook(CSV)
trips = round_trips(rows)
gross, charges, parts = tradebook_totals(rows)
net = gross - charges
print(f"tradebook: {len(rows)} fills, {len(trips)} positions; gross {gross:,.2f} charges {charges:,.2f} net {net:,.2f}")

def fy(back=0):
    t = dt.date.today(); y = t.year - (1 if t.month < 4 else 0) - back
    return f"{y}-04-01", f"{y + 1}-03-31"

def hero(pg):
    pg.wait_for_timeout(1000)  # count-up animation
    return pg.inner_text(".hero")

errs = []
with sync_playwright() as p:
    b = launch(p)
    pg = b.new_page(viewport={"width": 1440, "height": 1000})
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(BASE); pg.evaluate("localStorage.clear()")
    pg.evaluate("localStorage.setItem('nsf_settings', JSON.stringify({totalCapital: 5000000}))")
    pg.reload(); pg.wait_for_timeout(400)
    pg.locator("nav").get_by_role("button", name="Import").click()
    pg.set_input_files("input[type=file][accept*=csv]", CSV); pg.wait_for_timeout(500)
    pg.get_by_role("button", name="Import all").click(); pg.wait_for_timeout(800)
    tr = pg.evaluate("JSON.parse(localStorage.getItem('nsf_trades'))")
    check(len(tr) == len(trips) and all(t["status"] == "Closed" for t in tr), f"{len(tr)} positions, all closed (expected {len(trips)})")
    check(abs(sum(t["pnl"] for t in tr) - gross) < 1, f"engine gross {sum(t['pnl'] for t in tr):,.2f} = tradebook {gross:,.2f}")
    fills = pg.evaluate("JSON.parse(localStorage.getItem('nsf_fills'))")
    check(all(":NSE:" not in f["key"] for f in fills), "F&O fills keyed by NFO, the same as the Kite API")

    # ── All time: hero and charge breakdown ──
    pg.locator("nav").get_by_role("button", name="Dashboard").click(); pg.wait_for_timeout(400)
    pg.locator('[aria-label="Period"]').get_by_role("button", name="All", exact=True).click()
    h = hero(pg); print(h.replace("\n", " | "))
    check("after charges & taxes" in h, "hero is labelled after charges & taxes")
    check(pg.inner_text(".hero-value").strip() == amt(net, signed=True), f"hero net {pg.inner_text('.hero-value').strip()} = {amt(net, signed=True)}")
    check(f"Gross {amt(gross, signed=True)}" in h, f"hero gross {amt(gross, signed=True)}")
    check(f"Charges & taxes {amt(-charges)}" in h, f"hero charges {amt(-charges)}")
    pg.get_by_role("button", name="Breakdown", exact=True).click(); pg.wait_for_timeout(400)
    card = pg.locator(".nsf-card").filter(has_text="Zerodha rate card").inner_text()
    print(card.replace("\n", " | "))
    for key, label in [("stt", "STT"), ("exchange", "Exchange charges"), ("gst", "GST"), ("stamp", "Stamp duty"), ("brokerage", "Brokerage"), ("sebi", "SEBI fee")]:
        check(f"{label}\n{fmt_abs(parts[key])}" in card, f"{label} {fmt_abs(parts[key])}")
    # The March trades use the pre-April-2026 STT; charging everything at today's rates would read higher
    all_new = sum(float(r["quantity"]) * float(r["price"]) * (0.0015 if r["symbol"][-2:] in ("CE", "PE") else 0.0005)
                  for r in rows if r["trade_type"] == "sell")
    if any(r["trade_date"] < "2026-04-01" for r in rows):
        check(parts["stt"] < all_new - 1, f"STT follows the trade date ({parts['stt']:,.0f} < {all_new:,.0f} at today's rates)")

    # ── Custom range ──
    pg.get_by_role("button", name="Overview", exact=True).click()
    pg.locator('[aria-label="Period"]').get_by_role("button", name="Custom").click(); pg.wait_for_timeout(300)
    for start, end in [("2026-06-01", "2026-06-30"), ("2026-03-01", "2026-04-01"), ("2025-04-01", "2026-03-31")]:
        pg.get_by_label("From", exact=True).fill(start); pg.get_by_label("To", exact=True).fill(end)
        h = hero(pg)
        g, c, n = window_totals(trips, start, end)
        if n == 0:
            check("No closed trades" in h, f"{start}..{end}: empty"); continue
        check(pg.inner_text(".hero-value").strip() == amt(g - c, signed=True), f"{start}..{end}: net {amt(g - c, signed=True)} ({n} trades)")
        check(f"Gross {amt(g, signed=True)}" in h, f"{start}..{end}: gross {amt(g, signed=True)}")
        check(pg.inner_text('[data-stat="Trades"] .tile-value').strip() == str(n), f"{start}..{end}: {n} trades in tiles")
    check("1 Mar 2026 – 1 Apr 2026" in pg.inner_text(".hero") or "Mar 2026" in pg.inner_text(".hero"), "hero names the custom range")
    # FY chips set April–March
    for chip, (f0, t0) in [("This FY", fy(0)), ("Last FY", fy(1))]:
        pg.get_by_role("button", name=chip).click(); pg.wait_for_timeout(300)
        check(pg.get_by_label("From", exact=True).input_value() == f0 and pg.get_by_label("To", exact=True).input_value() == t0, f"{chip} = {f0} → {t0}")
    # Reversed range still works
    pg.get_by_label("From", exact=True).fill("2026-06-30"); pg.wait_for_timeout(150); pg.get_by_label("To", exact=True).fill("2026-06-01")
    g, c, n = window_totals(trips, "2026-06-01", "2026-06-30")
    h = hero(pg)
    check(pg.inner_text(".hero-value").strip() == amt(g - c, signed=True) if n else "No closed trades" in h, "reversed range reads the same as the forward one")
    axe(pg, "custom range")
    pg.set_viewport_size({"width": 360, "height": 800}); pg.wait_for_timeout(600)
    sw = pg.evaluate("document.documentElement.scrollWidth")
    check(sw <= 360, f"no horizontal scroll on a 360px phone ({sw})")
    b.close()
finish(errs)
