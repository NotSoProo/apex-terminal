"""A deterministic, made-up journal: 42 manual trades over the last ~75 days, prop trades in USD, one open trade."""
import random, datetime as dt

def build():
    rnd = random.Random(7)
    today = dt.date.today()
    trades = []
    inst = [("Gold Mini", "MCX Gold Mini", 10, 72000, 300), ("Silver Mini", "MCX Silver Mini", 5, 88000, 900),
            ("Crude Oil", "MCX Crude Oil", 100, 6400, 60), ("Nifty", "Nifty 50", 65, 24800, 90)]
    moods = ["Calm", "Hesitant", "Tilt", "Fear-exit", None]
    setups = ["NSS", "Sham", "Gene", "Other", ""]
    for i in range(42):
        d = today - dt.timedelta(days=rnd.randint(0, 75))
        if d.weekday() >= 5: d -= dt.timedelta(days=2)
        name, mkt, mult, px, vol = rnd.choice(inst)
        lng = rnd.random() < 0.55
        entry = round(px + rnd.uniform(-vol, vol), 1)
        stop = round(entry - vol * 0.5 if lng else entry + vol * 0.5, 1)
        r = rnd.choice([-1, -1, -0.6, -1.3, 0.4, 1.2, 2.1, 3.0, 0.8, -0.3])
        exitp = round(entry + (entry - stop) * r, 1)
        qty = rnd.choice([1, 1, 2, 3])
        pnl = round((exitp - entry if lng else entry - exitp) * qty * mult, 2)
        platform = rnd.choice(["Kite", "Kite", "Offline"])
        hh = f"{rnd.randint(9, 22):02d}:{rnd.choice(['05', '20', '35', '50'])}"
        trades.append({"id": f"m_{i}", "source": "manual", "platform": platform, "market": mkt, "stockName": name,
                       "direction": "Long" if lng else "Short", "entry": str(entry), "stopLoss": str(stop) if rnd.random() < .8 else "",
                       "target": str(round(entry + (entry - stop) * 3, 1)), "exitPrice": str(exitp), "qty": str(qty), "multiplier": mult,
                       "pnl": pnl, "status": "Closed", "date": d.isoformat(), "exitDate": d.isoformat(), "entryTime": hh,
                       "segment": "COM" if mkt.startswith("MCX") else "FO", "isOption": False,
                       "setupTag": rnd.choice(setups), "grade": rnd.choice(["A", "B", "C", None, None]), "mood": rnd.choice(moods),
                       "mistakeTag": None, "checklist": {}, "behaviourFlags": rnd.choice([[], [], [], ["Revenge trade"], ["SL not followed"], ["Overtrading (4 trades)"]])})
    for i, p in enumerate(["FundingPips", "FundedNext"]):
        for k in range(4):
            d = today - dt.timedelta(days=rnd.randint(0, 30))
            e = 2650 + rnd.uniform(-20, 20); st = e - 5; x = e + rnd.choice([-5, 10, 15, -4])
            trades.append({"id": f"p_{i}_{k}", "source": "manual", "platform": p, "market": "XAU/USD (Gold)", "stockName": "XAUUSD",
                           "direction": "Long", "entry": f"{e:.2f}", "stopLoss": f"{st:.2f}", "target": "", "exitPrice": f"{x:.2f}", "qty": "1",
                           "multiplier": 100, "pnl": round((x - e) * 100, 2), "status": "Closed", "date": d.isoformat(), "exitDate": d.isoformat(),
                           "entryTime": "14:10", "segment": "", "setupTag": "NSS", "checklist": {}, "behaviourFlags": []})
    trades.append({"id": "o1", "source": "manual", "platform": "Kite", "market": "MCX Gold Mini", "stockName": "Gold Mini", "direction": "Long",
                   "entry": "72150", "stopLoss": "71900", "target": "73000", "exitPrice": "", "qty": "2", "multiplier": 10, "pnl": 0,
                   "status": "Open", "date": today.isoformat(), "exitDate": "", "entryTime": "10:15", "segment": "COM"})
    settings = {"totalCapital": 1200000, "inrCapital": 1200000, "usdCapital": 0, "weeklyCeilingPct": 2,
                "propSizes": {"FundingPips": 100000, "FundedNext": 50000}, "defaultRiskPct": 1, "maxRiskPct": 2.5}
    return {"nsf_trades": trades, "nsf_settings": settings}

def future_contract(base, months_ahead=1, kind="FUT"):
    """A contract symbol that is always in the future, e.g. GOLDM26DECFUT, so tests don't age."""
    t = dt.date.today()
    m = (t.month - 1 + months_ahead) % 12 + 1
    y = t.year + (t.month - 1 + months_ahead) // 12
    return f"{base}{y % 100:02d}{['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][m - 1]}{kind}"
