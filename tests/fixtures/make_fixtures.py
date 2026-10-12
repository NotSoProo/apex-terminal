"""Deterministic synthetic Kite tradebooks for the test suite. No real trades.

fo_tradebook.csv  — NSE + segment FO rows (the format Kite's tradebook export uses today): stock futures and
                    index options, multi-fill orders, longs and shorts, scaling in and out, and trades on both
                    sides of the 1 Apr 2026 STT change (one position bought before it and sold after it).
                    Every position ends flat, and no order ever spans two positions.
mcx_tradebook.csv — MCX + segment COM rows: a few commodity round trips, one with multi-fill orders.

Run: python3 tests/fixtures/make_fixtures.py   (rewrites both CSVs; output is byte-for-byte reproducible)
"""
import csv, os, random, datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
HEADER = ["symbol", "isin", "trade_date", "exchange", "segment", "series", "trade_type", "auction", "quantity", "price",
          "trade_id", "order_id", "order_execution_time", "expiry_date"]
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]

def last_thursday(y, m):
    d = dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)
    while d.weekday() != 3: d -= dt.timedelta(days=1)
    return d

def biz_day(rng, start, span):
    d = start + dt.timedelta(days=rng.randint(0, span))
    while d.weekday() >= 5: d += dt.timedelta(days=1)
    return d

class Book:
    def __init__(self, exchange, segment, trade_id0, order_id0):
        self.rows, self.exchange, self.segment = [], exchange, segment
        self.tid, self.oid = trade_id0, order_id0
    def order(self, rng, sym, expiry, side, lots, lot, price, day, hh, mm, fills, tick):
        """One order of `lots` lots, executed in up to `fills` pieces (whole lots each) at slightly different prices."""
        assert lots >= 1
        self.oid += rng.randint(3, 40)
        fills = max(1, min(fills, lots))
        parts = [lots // fills] * fills; parts[-1] += lots - sum(parts)
        for i, n in enumerate(parts):
            q = n * lot
            self.tid += rng.randint(1, 9)
            px = round(round((price + rng.randint(-2, 2) * tick) / tick) * tick, 2)
            ts = dt.datetime(day.year, day.month, day.day, hh, mm, min(59, 5 + i * 3))
            self.rows.append([sym, "", day.isoformat(), self.exchange, self.segment, "", side, "false", f"{q:.6f}", f"{px:.6f}",
                              str(self.tid), str(self.oid), ts.isoformat(), expiry.isoformat()])
    def write(self, name):
        rows = sorted(self.rows, key=lambda r: (r[12], r[10]))
        with open(os.path.join(HERE, name), "w", newline="") as fh:
            w = csv.writer(fh, lineterminator="\n"); w.writerow(HEADER); w.writerows(rows)
        return len(rows)

def round_trip(book, rng, sym, expiry, lot, lots, price, move, entry_day, exit_day, short, tick, legs_in=1, legs_out=1):
    """Open with `legs_in` orders, close with `legs_out` orders; always ends flat."""
    qty = lot * lots
    open_side, close_side = ("sell", "buy") if short else ("buy", "sell")
    legs_in, legs_out = max(1, min(legs_in, lots)), max(1, min(legs_out, lots))
    ins = [lots // legs_in] * legs_in; ins[-1] += lots - sum(ins)
    t = 9 * 60 + 20 + rng.randint(0, 120)
    for k, n in enumerate(ins):
        book.order(rng, sym, expiry, open_side, n, lot, price + k * tick * 4, entry_day, t // 60, t % 60, rng.randint(1, 3), tick); t += 7
    outs = [lots // legs_out] * legs_out; outs[-1] += lots - sum(outs)
    exit_px = price * (1 + move)
    t = 12 * 60 + rng.randint(0, 180)
    for k, n in enumerate(outs):
        book.order(rng, sym, expiry, close_side, n, lot, exit_px + k * tick * 3, exit_day, t // 60, t % 60, rng.randint(1, 3), tick); t += 5
    return qty

def fo():
    rng = random.Random(42)
    book = Book("NSE", "FO", 700000, 1200000013600000)
    stocks = [("ALPHA", 500, 1840), ("BRAVO", 1250, 512), ("CHARLIE", 250, 4675), ("DELTA", 2000, 296), ("ECHO", 125, 13110)]
    # Before the April 2026 STT change: March round trips, plus one bought before and sold after it.
    exp_mar = last_thursday(2026, 3)
    for name, lot, px in stocks[:2]:
        d = biz_day(rng, dt.date(2026, 3, 2), 8)
        round_trip(book, rng, f"{name}26MARFUT", exp_mar, lot, rng.randint(1, 4), px, rng.uniform(-0.03, 0.04), d, d + dt.timedelta(days=rng.randint(0, 3)), rng.random() < 0.3, 0.05)
    exp_apr = last_thursday(2026, 4)
    round_trip(book, rng, "CHARLIE26APRFUT", exp_apr, 250, 2, 4675, 0.021, dt.date(2026, 3, 30), dt.date(2026, 4, 1), False, 0.05)
    # April–September: monthly stock futures, longs and shorts, scaling in and out
    day = dt.date(2026, 4, 6)
    for i in range(22):
        name, lot, px = stocks[i % len(stocks)]
        m = day.month
        expiry = last_thursday(2026, m)
        if (expiry - day).days < 6:
            m += 1; expiry = last_thursday(2026, m)
        sym = f"{name}26{MONTHS[m - 1]}FUT"
        hold = rng.randint(0, 4)
        exit_day = min(day + dt.timedelta(days=hold), expiry - dt.timedelta(days=1))
        while exit_day.weekday() >= 5: exit_day -= dt.timedelta(days=1)
        exit_day = max(exit_day, day)
        round_trip(book, rng, sym, expiry, lot, rng.randint(1, 6), px * rng.uniform(0.9, 1.1), rng.uniform(-0.035, 0.05), day, exit_day,
                   rng.random() < 0.35, 0.05, legs_in=rng.randint(1, 3), legs_out=rng.randint(1, 2))
        day = biz_day(rng, exit_day + dt.timedelta(days=1), 4)
    # Index options: premiums above and below ₹100
    for i, (strike, prem) in enumerate([(24000, 182.4), (24200, 96.15), (24500, 41.7), (23800, 265.0), (24100, 12.35), (24300, 64.8)]):
        d = biz_day(rng, dt.date(2026, 5, 4) + dt.timedelta(days=21 * i), 3)
        m = d.month; expiry = last_thursday(2026, m)
        if (expiry - d).days < 3: m += 1; expiry = last_thursday(2026, m)
        kind = "CE" if i % 2 == 0 else "PE"
        round_trip(book, rng, f"NIFTY26{MONTHS[m - 1]}{strike}{kind}", expiry, 65, rng.randint(2, 10), prem, rng.uniform(-0.45, 0.6), d, d, False, 0.05, legs_out=rng.randint(1, 2))
    return book.write("fo_tradebook.csv")

def mcx():
    rng = random.Random(7)
    book = Book("MCX", "COM", 240000100, 613900000000000)
    jun = dt.date(2026, 6, 30)
    round_trip(book, rng, "SILVERM26JUNFUT", jun, 5, 2, 88150, -0.012, dt.date(2026, 5, 18), dt.date(2026, 5, 19), False, 1, legs_in=2)
    round_trip(book, rng, "CRUDEOIL26JUNFUT", dt.date(2026, 6, 18), 100, 3, 6412, 0.018, dt.date(2026, 5, 20), dt.date(2026, 5, 20), True, 1)
    round_trip(book, rng, "GOLDM26JUNFUT", dt.date(2026, 6, 5), 10, 2, 72180, 0.009, dt.date(2026, 5, 21), dt.date(2026, 5, 22), False, 1, legs_out=2)
    round_trip(book, rng, "SILVERM26JUNFUT", jun, 5, 1, 87900, 0.015, dt.date(2026, 5, 26), dt.date(2026, 5, 27), True, 1)
    return book.write("mcx_tradebook.csv")

if __name__ == "__main__":
    print("fo_tradebook.csv:", fo(), "fills")
    print("mcx_tradebook.csv:", mcx(), "fills")
