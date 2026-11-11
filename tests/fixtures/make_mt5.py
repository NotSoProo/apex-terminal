"""Writes tests/fixtures/mt5_report.xlsx and mt5_report.html: a made-up MT5 "Trade History Report" laid out the way
MT5 desktop saves it (Report → Open XML / HTML), and the same positions as prop firms' dashboards show them, copied as
text: mt5_paste.txt (FundingPips' table: India time, profit after commission, stops where they ended, a partial close
showing only its last price), fn_paste.txt (FundedNext's table: by day, no times or stops), fn_details.txt
(FundedNext's trade details for two positions: the firm's clock, trade ID) and fn_phone.txt (the same details as the
phone copies them, for four positions) and fn_phone_rows.txt (the same, row by row, as from a screenshot). Invented account and numbers; nobody's real history.

    python3 tests/fixtures/make_mt5.py

What it covers, in server time (UTC+3 in September):
  1001        XAUUSD buy 1, placed with SL/TP, closed at a profit
  1002+1003   EURUSD sell 10 + 5 sent in the same second: one trade, one entry
  1004+1005   NZDUSD buy 5, then 5 more while open: one trade, two entries; the stop is on the first order
  1006        USDCAD buy 10 over a night: profit in CAD converted at the close, swap charged
  1007        XAUUSD sell 2 closed in two parts (16:30 and 17:00, the second at the target)
  1008        XAUUSD buy at 22:30 server time = 01:00 IST the next day, stopped out
  1009        GBPUSD buy held from Friday to Monday
  a payout (withdrawal) of $2,000 on 15 Sep
"""
import os
from openpyxl import Workbook

HERE = os.path.dirname(os.path.abspath(__file__))
LOGIN = "9900123"

POSITIONS = [  # time, id, symbol, type, volume, price, sl, tp, close time, close price, commission, swap, profit
    ("2026.09.02 10:00:00", 1001, "XAUUSD", "buy", "1", 2500.00, 2490.00, 2530.00, "2026.09.02 12:00:00", 2520.00, -5.0, 0.0, 2000.0),
    ("2026.09.03 15:00:00", 1003, "EURUSD", "sell", "5", 1.10000, 1.10100, 1.09700, "2026.09.03 15:30:00", 1.10100, -25.0, 0.0, -500.0),
    ("2026.09.03 15:00:00", 1002, "EURUSD", "sell", "10", 1.10000, 1.10100, 1.09700, "2026.09.03 15:30:00", 1.10100, -50.0, 0.0, -1000.0),
    ("2026.09.04 09:00:00", 1004, "NZDUSD", "buy", "5", 0.60000, None, None, "2026.09.04 11:00:00", 0.60200, -25.0, 0.0, 1000.0),
    ("2026.09.04 09:30:00", 1005, "NZDUSD", "buy", "5", 0.60050, 0.60100, None, "2026.09.04 11:00:00", 0.60200, -25.0, 0.0, 750.0),
    ("2026.09.07 14:00:00", 1006, "USDCAD", "buy", "10", 1.35000, None, 1.35500, "2026.09.08 10:00:00", 1.35270, -50.0, -12.5, 1996.01),
    ("2026.09.09 16:00:00", 1007, "XAUUSD", "sell", "2", 2550.00, 2560.00, 2530.00, "2026.09.09 17:00:00", 2535.00, -10.0, 0.0, 3000.0),
    ("2026.09.10 22:30:00", 1008, "XAUUSD", "buy", "1", 2540.00, 2535.00, None, "2026.09.10 23:10:00", 2535.00, -5.0, 0.0, -500.0),
    ("2026.09.11 20:00:00", 1009, "GBPUSD", "buy", "2", 1.30000, None, None, "2026.09.14 09:00:00", 1.30100, -10.0, -6.0, 200.0),
]
ORDERS = [  # open time, order, symbol, type, volume, price, sl, tp, time, state, comment
    ("2026.09.02 09:40:00", 1001, "XAUUSD", "buy limit", "1 / 1", 2500.00, 2490.00, 2530.00, "2026.09.02 10:00:00", "filled", ""),
    ("2026.09.02 12:00:00", 2001, "XAUUSD", "sell", "1 / 1", "market", None, None, "2026.09.02 12:00:00", "filled", ""),
    ("2026.09.03 14:10:00", 1002, "EURUSD", "sell limit", "10 / 10", 1.10000, 1.10100, 1.09700, "2026.09.03 15:00:00", "filled", ""),
    ("2026.09.03 14:12:00", 1003, "EURUSD", "sell limit", "5 / 5", 1.10000, 1.10100, 1.09700, "2026.09.03 15:00:00", "filled", ""),
    ("2026.09.03 15:30:00", 2002, "EURUSD", "buy", "10 / 10", 1.10100, None, None, "2026.09.03 15:30:00", "filled", "[sl 1.10100]"),
    ("2026.09.03 15:30:00", 2003, "EURUSD", "buy", "5 / 5", 1.10100, None, None, "2026.09.03 15:30:00", "filled", "[sl 1.10100]"),
    ("2026.09.04 08:50:00", 1004, "NZDUSD", "buy limit", "5 / 5", 0.60000, 0.59900, 0.60400, "2026.09.04 09:00:00", "filled", ""),
    ("2026.09.04 09:30:00", 1005, "NZDUSD", "buy", "5 / 5", "market", None, None, "2026.09.04 09:30:00", "filled", ""),
    ("2026.09.04 11:00:00", 2004, "NZDUSD", "sell", "5 / 5", "market", None, None, "2026.09.04 11:00:00", "filled", ""),
    ("2026.09.04 11:00:00", 2005, "NZDUSD", "sell", "5 / 5", "market", None, None, "2026.09.04 11:00:00", "filled", ""),
    ("2026.09.07 14:00:00", 1006, "USDCAD", "buy", "10 / 10", "market", None, None, "2026.09.07 14:00:00", "filled", ""),
    ("2026.09.08 10:00:00", 2006, "USDCAD", "sell", "10 / 10", "market", None, None, "2026.09.08 10:00:00", "filled", ""),
    ("2026.09.09 16:00:00", 1007, "XAUUSD", "sell", "2 / 2", "market", 2560.00, 2530.00, "2026.09.09 16:00:00", "filled", ""),
    ("2026.09.09 16:30:00", 2007, "XAUUSD", "buy", "1 / 1", "market", None, None, "2026.09.09 16:30:00", "filled", ""),
    ("2026.09.09 17:00:00", 2008, "XAUUSD", "buy", "1 / 1", 2530.00, None, None, "2026.09.09 17:00:00", "filled", "[tp 2530.00]"),
    ("2026.09.10 18:00:00", 3001, "XAGUSD", "sell limit", "0.5 / 0", 31.500, 31.800, 30.900, "2026.09.10 19:00:00", "canceled", ""),
    ("2026.09.10 22:30:00", 1008, "XAUUSD", "buy", "1 / 1", "market", 2535.00, None, "2026.09.10 22:30:00", "filled", ""),
    ("2026.09.10 23:10:00", 2009, "XAUUSD", "sell", "1 / 1", 2535.00, None, None, "2026.09.10 23:10:00", "filled", "[sl 2535.00]"),
    ("2026.09.11 20:00:00", 1009, "GBPUSD", "buy", "2 / 2", "market", None, None, "2026.09.11 20:00:00", "filled", ""),
    ("2026.09.14 09:00:00", 2010, "GBPUSD", "sell", "2 / 2", "market", None, None, "2026.09.14 09:00:00", "filled", ""),
]
DEALS = [  # time, deal, symbol, type, direction, volume, price, order, commission, fee, swap, profit, comment
    ("2026.09.01 08:00:00", 5000, "", "balance", "", "", "", "", 0, 0, 0, 100000.0, "Initial deposit"),
    ("2026.09.02 10:00:00", 5001, "XAUUSD", "buy", "in", "1", 2500.00, 1001, -5.0, 0, 0, 0, ""),
    ("2026.09.02 12:00:00", 5002, "XAUUSD", "sell", "out", "1", 2520.00, 2001, 0, 0, 0, 2000.0, ""),
    ("2026.09.03 15:00:00", 5003, "EURUSD", "sell", "in", "10", 1.10000, 1002, -50.0, 0, 0, 0, ""),
    ("2026.09.03 15:00:00", 5004, "EURUSD", "sell", "in", "5", 1.10000, 1003, -25.0, 0, 0, 0, ""),
    ("2026.09.03 15:30:00", 5005, "EURUSD", "buy", "out", "10", 1.10100, 2002, 0, 0, 0, -1000.0, "[sl 1.10100]"),
    ("2026.09.03 15:30:00", 5006, "EURUSD", "buy", "out", "5", 1.10100, 2003, 0, 0, 0, -500.0, "[sl 1.10100]"),
    ("2026.09.04 09:00:00", 5007, "NZDUSD", "buy", "in", "5", 0.60000, 1004, -25.0, 0, 0, 0, ""),
    ("2026.09.04 09:30:00", 5008, "NZDUSD", "buy", "in", "5", 0.60050, 1005, -25.0, 0, 0, 0, ""),
    ("2026.09.04 11:00:00", 5009, "NZDUSD", "sell", "out", "5", 0.60200, 2004, 0, 0, 0, 1000.0, ""),
    ("2026.09.04 11:00:00", 5010, "NZDUSD", "sell", "out", "5", 0.60200, 2005, 0, 0, 0, 750.0, ""),
    ("2026.09.07 14:00:00", 5011, "USDCAD", "buy", "in", "10", 1.35000, 1006, -50.0, 0, 0, 0, ""),
    ("2026.09.08 10:00:00", 5012, "USDCAD", "sell", "out", "10", 1.35270, 2006, 0, 0, -12.5, 1996.01, ""),
    ("2026.09.09 16:00:00", 5013, "XAUUSD", "sell", "in", "2", 2550.00, 1007, -10.0, 0, 0, 0, ""),
    ("2026.09.09 16:30:00", 5014, "XAUUSD", "buy", "out", "1", 2540.00, 2007, 0, 0, 0, 1000.0, ""),
    ("2026.09.09 17:00:00", 5015, "XAUUSD", "buy", "out", "1", 2530.00, 2008, 0, 0, 0, 2000.0, "[tp 2530.00]"),
    ("2026.09.10 22:30:00", 5016, "XAUUSD", "buy", "in", "1", 2540.00, 1008, -5.0, 0, 0, 0, ""),
    ("2026.09.10 23:10:00", 5017, "XAUUSD", "sell", "out", "1", 2535.00, 2009, 0, 0, 0, -500.0, "[sl 2535.00]"),
    ("2026.09.11 20:00:00", 5018, "GBPUSD", "buy", "in", "2", 1.30000, 1009, -10.0, 0, 0, 0, ""),
    ("2026.09.14 09:00:00", 5019, "GBPUSD", "sell", "out", "2", 1.30100, 2010, 0, 0, -6.0, 200.0, ""),
    ("2026.09.15 10:00:00", 5020, "", "balance", "", "", "", "", 0, 0, 0, -2000.0, "Withdrawal"),
]
NET = sum(p[10] + p[11] + p[12] for p in POSITIONS)
BALANCE = round(100000 + NET - 2000, 2)

def rows():
    out = [["Trade History Report"], ["Name:", None, None, "Test Trader"], ["Account:", None, None, f"{LOGIN} (USD, FundingPips-SIM1, demo, Hedge)"],
           ["Company:", None, None, "FundingPips Corp"], ["Date:", None, None, "2026.09.16 10:00"], ["Positions"],
           ["Time", "Position", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "Price", "Commission", "Swap", "Profit"]]
    out += [list(p) for p in POSITIONS]
    out += [["Orders"], ["Open Time", "Order", "Symbol", "Type", "Volume", "Price", "S / L", "T / P", "Time", "State", None, "Comment"]]
    out += [list(o[:10]) + [None, o[10] or None] for o in ORDERS]
    out += [["Deals"], ["Time", "Deal", "Symbol", "Type", "Direction", "Volume", "Price", "Order", "Commission", "Fee", "Swap", "Profit", "Balance", "Comment"]]
    bal = 0
    for d in DEALS:
        bal += d[8] + d[9] + d[10] + d[11]
        out.append([*(x if x != "" else None for x in d[:12]), round(bal, 2), d[12] or None])
    out += [[None] * 8 + [sum(d[8] for d in DEALS), 0, sum(d[10] for d in DEALS), None, round(bal, 2)]]
    out += [["Balance:", None, None, BALANCE, None, None, "Free Margin:", None, None, BALANCE], ["Equity:", None, None, BALANCE], [], ["Results"],
            ["Total Net Profit:", None, None, round(NET, 2)]]
    return out

def write_xlsx(path):
    wb = Workbook(); ws = wb.active; ws.title = "Sheet1"
    for r in rows(): ws.append(r)
    wb.save(path)

def write_html(path):
    esc = lambda v: "" if v is None else str(v).replace("&", "&amp;").replace("<", "&lt;")
    lines = ['<html><head><meta charset="utf-16"><title>Test Trader</title></head><body><table cellspacing="1" cellpadding="3" border="0">']
    for r in rows():
        if len(r) == 1:
            lines.append(f'<tr align="center"><th colspan="13"><div><b>{esc(r[0])}</b></div></th></tr>'); continue
        if r and r[0] in ("Name:", "Account:", "Company:", "Date:"):
            lines.append(f'<tr align="left"><th colspan="3" nowrap align="right">{esc(r[0])}</th><th colspan="10" nowrap align="left"><b>{esc(r[3])}</b></th></tr>'); continue
        cells = "".join(f"<td>{esc(f'{v:,.2f}'.replace(',', ' ') if isinstance(v, float) and abs(v) >= 1000 else v)}</td>" for v in r)
        lines.append(f'<tr bgcolor="#FFFFFF" align="right">{cells}</tr>')
    lines.append("</table></body></html>")
    with open(path, "wb") as f: f.write("\n".join(lines).encode("utf-16"))  # MT5 saves its HTML as UTF-16 with a BOM

def write_paste(path):
    """The dashboard's trade history table, newest first, as copying it from the browser gives it"""
    from datetime import datetime, timedelta
    ist = lambda t: (datetime.strptime(t, "%Y.%m.%d %H:%M:%S") + timedelta(hours=2, minutes=30))  # server UTC+3 → IST
    fmt = lambda d: f"{d.month}/{d.day}/{d.year}, {d:%H:%M}"
    money = lambda v: ("-" if v < 0 else "") + f"${abs(v):,.2f}"
    last_close = {1007: 2530.00}  # closed in two parts: the table shows the last one
    lines = ["Share\tSymbol\tType\tOpen Date\tOpen\tClosed Date\tClosed\tTP\tSL\tLots\tCommission\tProfit"]
    for p in sorted(POSITIONS, key=lambda p: p[8], reverse=True):
        t, pid, sym, side, vol, price, sl, tp, ct, cp, comm, swap, profit = p
        lines += ["Share trade\t", sym, "\t".join([side.capitalize(), fmt(ist(t)), f"{price}", fmt(ist(ct)), f"{last_close.get(pid, cp)}",
                                               "-" if tp is None else f"{tp}", "-" if sl is None else f"{sl}", vol, money(comm), money(profit + comm + swap)])]
    with open(path, "w") as f: f.write("\n".join(lines) + "\n")

def write_fn_paste(path):
    """FundedNext's trade history table: days newest first (the server's close date), then per position gross P&L,
    % of the 100K, symbol, side, lots, open, close (the last part's for a partial close), commission, net P&L"""
    money = lambda v: ("-" if v < 0 else "") + f"${abs(v):,.2f}"
    lines = ["Overview", "Gross PnL", "Symbol", "Lots", "Open Price", "Close Price", "Commission", "Net PnL"]
    days = {}
    for p in POSITIONS: days.setdefault(p[8][:10].replace(".", "-"), []).append(p)
    for day in sorted(days, reverse=True):
        lines += [day, f"\u2022 Total Trades : {len(days[day])}"]
        for t, pid, sym, side, vol, price, sl, tp, ct, cp, comm, swap, profit in sorted(days[day], key=lambda p: p[8], reverse=True):
            lines += [money(profit), f"{profit / 1000:+.2f}%", sym, side.capitalize(), vol, f"{price:,.5f}", f"{({1007: 2530.00}).get(pid, cp):,.5f}", money(comm), money(profit + comm + swap)]
    with open(path, "w") as f: f.write("\n".join(lines) + "\n")

def write_fn_details(path, ids=(1001, 1004)):
    """FundedNext's trade details (the eye icon) for a few positions, pasted one after another: times on the firm's clock"""
    from datetime import datetime
    when = lambda t: (lambda d: f"{d:%b} {d.day}, {d:%y} ( {d:%H:%M:%S} )")(datetime.strptime(t, "%Y.%m.%d %H:%M:%S"))
    money = lambda v: ("-" if v < 0 else "") + f"${abs(v):.2f}"
    lines = []
    for p in POSITIONS:
        t, pid, sym, side, vol, price, sl, tp, ct, cp, comm, swap, profit = p
        if pid not in ids: continue
        lines += ["Trade Details", "Snapshot", "Symbol", sym, side.capitalize(), "Lots", vol, "Open Price", f"{price:,.5f}", "Close Price", f"{cp:,.5f}",
                  "Open Time", when(t), "Close Time", when(ct), "PnL Summary", "Profit", ":", money(profit), f"{profit / 1000:+.2f}%", "Commission", ":", money(comm),
                  "Swap", ":", f"{swap:g}", "Net PnL", money(profit + comm + swap), "Trade Details", "Trade ID", ":", str(pid), "Trade Duration", ":", "0:00:00"]
    with open(path, "w") as f: f.write("\n".join(lines) + "\n")

def write_fn_phone(path, ids=(1001, 1004, 1006, 1007)):
    """The same trade details as FundedNext's phone layout copies them, one trade after another: each section's labels,
    then their values; the profit at the top unlabelled; amounts with USD after them; the open date with dots and the
    close date with dashes; the firm's clock. Net PnL as the phone shows it: the commission (and swap) added back. A
    partial close (1007) shows its last close price."""
    from datetime import datetime
    money = lambda v: ("-" if v < 0 else "") + f"${abs(v):.2f}"
    def dur(t, ct):
        s = int((datetime.strptime(ct, "%Y.%m.%d %H:%M:%S") - datetime.strptime(t, "%Y.%m.%d %H:%M:%S")).total_seconds())
        return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}"
    lines = []
    for p in POSITIONS:
        t, pid, sym, side, vol, price, sl, tp, ct, cp, comm, swap, profit = p
        if pid not in ids: continue
        last = {1007: 2530.00}.get(pid, cp)
        lines += ["Trading Cycle History", sym, "Swap", "Commission", "Net PnL", side.capitalize(), money(profit), f"{profit / 1000:+.2f}%",
                  f"{swap:.2f} USD", f"{comm:.2f} USD", money(profit - comm - swap), "Trade summary", "Lots", "Open Price", "Close Price", "Open Time", "Close Time",
                  vol, f"{price:.5f}", f"{last:.5f}", t, ct.replace(".", "-"), "Trade details", "Trade ID", "Trade Duration", str(pid), dur(t, ct)]
    with open(path, "w") as f: f.write("\n".join(lines) + "\n")

def write_fn_phone_rows(path, ids=(1001, 1004, 1006, 1007)):
    """The same details copied row by row, as text copied from a screenshot of the phone's page comes out: symbol, side,
    the profit and its %, then each label right before its own value (a blank line after "Trade details")."""
    from datetime import datetime
    money = lambda v: ("-" if v < 0 else "+") + f"${abs(v):,.2f}"
    def dur(t, ct):
        s = int((datetime.strptime(ct, "%Y.%m.%d %H:%M:%S") - datetime.strptime(t, "%Y.%m.%d %H:%M:%S")).total_seconds())
        return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}"
    lines = []
    for p in POSITIONS:
        t, pid, sym, side, vol, price, sl, tp, ct, cp, comm, swap, profit = p
        if pid not in ids: continue
        last = {1007: 2530.00}.get(pid, cp)
        lines += ["Trading Cycle History", sym, side.capitalize(), money(profit), f"{profit / 1000:+.2f}%", "Swap", f"{swap:.2f} USD", "Commission", f"{comm:.2f} USD",
                  "Net PnL", money(profit - comm - swap), "Trade summary", "Lots", vol, "Open Price", f"{price:,.5f}", "Close Price", f"{last:,.5f}",
                  "Open Time", t, "Close Time", ct.replace(".", "-"), "Trade details", "", "Trade ID", str(pid), "Trade Duration", dur(t, ct)]
    with open(path, "w") as f: f.write("\n".join(lines) + "\n")

if __name__ == "__main__":
    write_paste(os.path.join(HERE, "mt5_paste.txt"))
    write_fn_paste(os.path.join(HERE, "fn_paste.txt"))
    write_fn_details(os.path.join(HERE, "fn_details.txt"))
    write_fn_phone(os.path.join(HERE, "fn_phone.txt"))
    write_fn_phone_rows(os.path.join(HERE, "fn_phone_rows.txt"))
    write_xlsx(os.path.join(HERE, "mt5_report.xlsx"))
    write_html(os.path.join(HERE, "mt5_report.html"))
    print("net", round(NET, 2), "balance", BALANCE)
