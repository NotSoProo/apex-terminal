import { test } from "node:test";
import assert from "node:assert/strict";
import { reviewDaysText } from "../../src/lib/needs.js";
import { fmtStamp, istStamp } from "../../src/lib/plans.js";
import { addDays, today } from "../../src/lib/dates.js";

test("the review's days: the two newest, then the rest together", () => {
  const t = today(), y = addDays(t, -1);
  assert.equal(reviewDaysText([[t, 3]]), "today 3");
  assert.equal(reviewDaysText([[t, 3], [y, 4]]), "today 3 · yesterday 4");
  assert.equal(reviewDaysText([[t, 3], [y, 4], [addDays(t, -3), 2], [addDays(t, -9), 3]]), "today 3 · yesterday 4 · 5 older", "not a list of every date");
});

test("a damaged plan time never throws", () => {
  assert.equal(istStamp("garbage"), "");
  assert.equal(istStamp(undefined), "");
  assert.equal(istStamp(NaN), "");
  assert.equal(fmtStamp("garbage"), "—");
  assert.equal(istStamp(Date.UTC(2026, 9, 13, 4, 50)), "2026-10-13T10:20", "a real one still reads in Indian time");
});

import { capitalModel, pledgedOn, PLEDGED_FROM, tradeCapital, withPledgedLog } from "../../src/lib/capital.js";
import { setOwnUsdAccounts } from "../../src/lib/trades.js";

test("pledged margin: recorded by day, and counted in Kite's risk base from 16 Oct 2026", () => {
  let s = { totalCapital: 800000 };
  assert.equal(withPledgedLog(s, "2026-10-29", 0), s, "nothing pledged, nothing recorded");
  s = withPledgedLog(s, "2026-10-29", 900000);
  assert.deepEqual(s.pledgedLog, { [PLEDGED_FROM]: 900000, "2026-10-29": 900000 }, "the first record counts from the day pledged margin started counting");
  assert.equal(withPledgedLog(s, "2026-10-29", 950000), s, "a later sync the same day: the day's figure stays (#84 3d)");
  assert.equal(withPledgedLog(s, "2026-10-30", 900000).pledgedLog["2026-10-30"], 900000, "the next day's first sync is written, even unchanged, so the day is set");
  s = withPledgedLog(s, "2026-11-03", 600000);
  assert.equal(pledgedOn(s, "2026-10-10"), 0, "before it counted: nothing");
  assert.equal(pledgedOn(s, "2026-10-20"), 900000);
  assert.equal(pledgedOn(s, "2026-11-05"), 600000, "the margin of the trade's own day");
  setOwnUsdAccounts([]);
  const T = (platform, date) => ({ id: platform + date, platform, direction: "Long", status: "Closed", entry: "100", exitPrice: "101", qty: "1", pnl: 0, date, exitDate: date });
  const trades = [T("Kite", "2026-10-20"), T("Offline", "2026-10-20"), T("Kite", "2026-10-10")];
  const capOf = tradeCapital(s, capitalModel(trades, s));
  assert.equal(Math.round(capOf(trades[0])), 800000 + 900000, "a Kite trade: capital plus that day's pledged margin");
  assert.equal(Math.round(capOf(trades[1])), 800000, "Offline: no pledged margin");
  assert.equal(Math.round(capOf(trades[2])), 800000, "before 16 Oct: capital alone, as it was sized then");
});
