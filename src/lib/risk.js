// Your risk per trade, set per account, and when it changed.
//
// Each account has its own risk %: Kite and Offline (and each add on them), every prop account (one per phase: Phase 1,
// Phase 2, Funded). Changing it is dated: trades are judged by the % of the day they were entered, so changing your
// risk today never rewrites whether an old trade was over its risk.
//
// Stored on the account (settings.accounts[id]): risk and add as typed ("" = your default), and riskLog, the changes:
// [{ from: "YYYY-MM-DD" ("0000" for everything before the first change), risk, add }] with the numbers in force.
// Accounts that never changed theirs have no log and use risk/add (or the defaults) for every day.
import { today } from "./dates.js";

const num = (v) => v === "" || v == null || !isFinite(+v) ? null : +v;
const isProp = (a) => a?.kind === "prop" || (a?.cur === "$" && a?.world !== "personal"); // Exness ($, Personal) is yours

/** Your defaults when an account has no % of its own: personal from Settings (1% unless set), prop 1% */
export const riskDefaults = (settings, acct) => {
  if (isProp(acct)) return { per: num(settings?.propRiskPct) > 0 ? +settings.propRiskPct : 1, add: 0 };
  const per = num(settings?.defaultRiskPct) > 0 ? +settings.defaultRiskPct : 1;
  const add = num(settings?.addRiskPct);
  return { per, add: add != null && add >= 0 ? add : per };
};

/** { per, add }: your risk per trade and per add, in % of the capital behind the trade, for an account on a day */
export const riskOn = (settings, acct, day = today()) => {
  const d = riskDefaults(settings, acct);
  const log = acct?.riskLog || [];
  let e = null;
  for (const x of log) if (x.from <= day) e = x;
  if (!e && log.length) e = log[0]; // a day before the first entry: the earliest numbers known
  const per = num(e ? e.risk : acct?.risk);
  const add = num(e ? e.add : acct?.add);
  const p = per > 0 ? per : d.per;
  return { per: p, add: isProp(acct) ? 0 : add != null && add >= 0 ? add : num(acct?.risk) > 0 && !e ? p : d.add };
};

/**
 * The fields to save when you set an account's risk: { risk, add, riskLog? }. A change that moves the numbers in force
 * is logged from `day` on (a second change the same day replaces the first), with what applied before kept for older
 * trades. next: { risk, add } as typed ("" = default).
 */
export const riskChange = (settings, acct, next, day = today()) => {
  const fields = { risk: num(next.risk) > 0 ? +next.risk : "", ...(isProp(acct) ? {} : { add: num(next.add) != null && +next.add >= 0 ? +next.add : "" }) };
  const was = riskOn(settings, acct, day);
  const now = riskOn(settings, { ...acct, ...fields, riskLog: [] }, day);
  if (now.per === was.per && now.add === was.add) return fields;
  const log = acct?.riskLog?.length ? acct.riskLog : [{ from: "0000", risk: was.per, add: was.add }];
  const kept = log.filter(x => x.from < day);
  const last = kept[kept.length - 1];
  const riskLog = last && last.risk === now.per && last.add === now.add ? kept : [...kept, { from: day, risk: now.per, add: now.add }];
  return { ...fields, riskLog };
};

/** The changes, for showing: [{ from, to, per, add }] oldest first ("0000" from = always; "" to = still in force) */
export const riskHistory = (acct) => (acct?.riskLog || []).map((x, i, l) => ({ from: x.from, to: l[i + 1]?.from || "", per: x.risk, add: x.add }));

/** Saved riskLog, cleaned: sorted, valid days, numbers */
export const cleanRiskLog = (raw) => !Array.isArray(raw) ? [] : raw
  .filter(x => x && (x.from === "0000" || /^\d{4}-\d{2}-\d{2}$/.test(x.from)) && num(x.risk) > 0)
  .map(x => ({ from: x.from, risk: +x.risk, add: num(x.add) != null && +x.add >= 0 ? +x.add : 0 }))
  .sort((a, b) => a.from.localeCompare(b.from));
