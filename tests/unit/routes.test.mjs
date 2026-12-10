// Real addresses for each screen (#84 phase 3b; the new layout's, 4a: src/app/routes.js) and what serves them (vercel.json).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { ACCOUNT_PAGES, applyRouteToStore, parsePath, pathOf, ROUTE_ROOTS, tabOf } from "../../src/app/routes.js";

const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), get length() { return m.size; }, key: i => [...m.keys()][i], m };
};

test("a screen's address names it the way the tabs do", () => {
  const P = (world, page, account) => pathOf({ world, page, account });
  assert.equal(P("personal", "dashboard", "All"), "/today");
  assert.equal(P("personal", "trades", "All"), "/today/trades");
  assert.equal(P("personal", "dashboard", "Kite"), "/kite");
  assert.equal(P("personal", "trades", "Kite"), "/kite/trades");
  assert.equal(P("personal", "dashboard", "Offline"), "/offline");
  assert.equal(P("personal", "trades", "Offline"), "/offline/trades");
  assert.equal(P("prop", "dashboard", "Prop"), "/prop");
  assert.equal(P("prop", "dashboard", "a_x y"), "/prop/a_x%20y", "escaped");
  assert.equal(P("prop", "trades", "Prop"), "/prop/trades");
  assert.equal(P("prop", "trades", "FundingPips"), "/prop/trades/FundingPips");
  assert.equal(P("personal", "invest", "Kite"), "/invest");
  assert.equal(P("prop", "review", "FundingPips"), "/review", "Review and Data aren't a world's");
  assert.equal(P("personal", "import", "All"), "/data");
  assert.equal(P("personal", "tools", "All"), "/tools");
  assert.equal(P("personal", "calculator", "Kite"), "/tools/calculator");
  assert.equal(P("prop", "calculator", "Prop"), "/tools/prop");
  // every screen reads back as itself
  const screens = [["personal", "dashboard", null], ["personal", "trades", null], ["personal", "dashboard", "Kite"], ["personal", "trades", "Offline"],
    ["prop", "dashboard", null], ["prop", "dashboard", "a_1b2c"], ["prop", "trades", "FundingPips"], ["personal", "invest", null], ["personal", "calculator", null], ["prop", "calculator", null]];
  for (const [world, page, account] of screens) {
    const back = parsePath(pathOf({ world, page, account: account || (world === "prop" ? "Prop" : "All") }));
    assert.deepEqual(back, { world, page, account, ...(world === "personal" && page === "calculator" ? { calcTab: "size" } : {}), ...(page === "invest" ? { investAt: "home" } : {}) }, `${world}/${page}/${account}`);
  }
  // Invest's pages a step down (#84 5): each reads back as itself; one it doesn't have names no screen
  for (const at of ["activity", "ledger", "insights"]) {
    assert.equal(pathOf({ world: "personal", page: "invest", account: "All", investAt: at }), `/invest/${at}`);
    assert.deepEqual(parsePath(`/invest/${at}`), { world: "personal", page: "invest", account: null, investAt: at });
  }
  assert.equal(pathOf({ world: "personal", page: "invest", account: "All", investAt: "nope" }), "/invest");
  assert.equal(parsePath("/invest/nope"), null);
  assert.deepEqual(parsePath("/review"), { world: null, page: "review", account: null, review: { tab: "day", at: null } });
  assert.deepEqual(parsePath("/data"), { world: null, page: "import", account: null });
  assert.deepEqual(parsePath("/tools"), { world: null, page: "tools", account: null });
});

test("the addresses before the new layout still open their screen", () => {
  assert.deepEqual(parsePath("/personal/dashboard"), { world: "personal", page: "dashboard", account: null });
  assert.deepEqual(parsePath("/personal/trades/Kite"), { world: "personal", page: "trades", account: "Kite" });
  assert.deepEqual(parsePath("/prop/dashboard/a_x%20y"), { world: "prop", page: "dashboard", account: "a_x y" });
  assert.deepEqual(parsePath("/prop/trades/FundingPips"), { world: "prop", page: "trades", account: "FundingPips" }, "the same on both");
  assert.deepEqual(parsePath("/prop/calculator"), { world: "prop", page: "calculator", account: null });
  assert.deepEqual(parsePath("/personal/import"), { world: "personal", page: "import", account: null });
  assert.deepEqual(parsePath("/prop/review"), { world: "prop", page: "review", account: null });
  // and each now lives at its new address
  assert.equal(pathOf({ world: "personal", page: "trades", account: "Kite" }), "/kite/trades");
  assert.equal(pathOf({ world: "prop", page: "dashboard", account: "a_x y" }), "/prop/a_x%20y");
});

test("an address that names no screen is ignored", () => {
  for (const p of ["/", "", "/personal", "/settings", "/members/trades", "/personal/trades/Kite/extra", "/prop/trades/%E0%A4", "/prop/%E0%A4", "/api/data",
    "/personal/import/Kite", "/kite/nope", "/today/trades/x", "/invest/x", "/tools/nope", "/review/x", "/prop/a/b"]) {
    assert.equal(parsePath(p), null, p);
  }
  assert.deepEqual(parsePath("/kite/trades/"), { world: "personal", page: "trades", account: "Kite" }, "a trailing slash is fine");
});

test("which tab a screen sits under", () => {
  assert.equal(tabOf({ world: "personal", page: "dashboard", account: "All" }), "today");
  assert.equal(tabOf({ world: "personal", page: "trades", account: "Kite" }), "kite");
  assert.equal(tabOf({ world: "personal", page: "dashboard", account: "Offline" }), "offline");
  assert.equal(tabOf({ world: "prop", page: "trades", account: "FundingPips" }), "prop");
  assert.equal(tabOf({ world: "personal", page: "invest" }), "invest");
  assert.equal(tabOf({ world: "prop", page: "review" }), "review");
  assert.equal(tabOf({ world: "prop", page: "calculator" }), "tools");
  assert.equal(tabOf({ world: "personal", page: "import" }), "data");
});

test("opening an address sets the screen the app opens on; '/' leaves where you were", () => {
  globalThis.localStorage = fakeStorage({ nsf_page: "import", nsf_world: "personal", nsf_views: { personal: "Kite", prop: "Prop" } });
  assert.equal(applyRouteToStore("/"), null);
  assert.equal(JSON.parse(localStorage.getItem("nsf_page")), "import", "'/' changes nothing");
  assert.deepEqual(applyRouteToStore("/prop/trades/FundingPips"), { world: "prop", page: "trades", account: "FundingPips" });
  assert.equal(JSON.parse(localStorage.getItem("nsf_page")), "trades");
  assert.equal(JSON.parse(localStorage.getItem("nsf_world")), "prop");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "Kite", prop: "FundingPips" }, "the other world keeps its account");
  applyRouteToStore("/today");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "All", prop: "FundingPips" }, "Today: your ₹ books together");
  assert.equal(JSON.parse(localStorage.getItem("nsf_world")), "personal");
  applyRouteToStore("/review");
  assert.equal(JSON.parse(localStorage.getItem("nsf_world")), "personal", "Review keeps the world you were in");
  assert.equal(JSON.parse(localStorage.getItem("nsf_page")), "review");
  applyRouteToStore("/tools/prop");
  assert.deepEqual([JSON.parse(localStorage.getItem("nsf_world")), JSON.parse(localStorage.getItem("nsf_page"))], ["prop", "calculator"]);
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "All", prop: "FundingPips" }, "a page without accounts leaves them as they were");
  globalThis.localStorage = fakeStorage();
  applyRouteToStore("/prop");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "All", prop: "Prop" }, "a fresh device starts from both overviews");
  delete globalThis.localStorage;
  assert.ok(ACCOUNT_PAGES.includes("dashboard") && ACCOUNT_PAGES.includes("trades"));
});

test("Vercel serves the app at every screen's address, and nothing else changes", () => {
  const v = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url)));
  const rw = v.rewrites || [];
  for (const r of ROUTE_ROOTS) {
    assert.ok(rw.some(x => x.source === `/${r}` && x.destination === "/index.html"), `/${r}`);
    assert.ok(rw.some(x => x.source === `/${r}/:path*` && x.destination === "/index.html"), `/${r}/…`);
  }
  assert.equal(rw.length, ROUTE_ROOTS.length * 2, "only the screens' addresses: /api, files and the rest are untouched");
  assert.ok(!rw.some(r => r.source.startsWith("/api")), "never the API");
  // the service worker serves the same addresses offline
  const sw = readFileSync(new URL("../../src/sw.js", import.meta.url), "utf8");
  for (const r of ROUTE_ROOTS) assert.ok(sw.includes(r), `sw.js knows /${r}`);
});

test("Review's tabs and the options calculator have their own addresses (#84 4f)", () => {
  const R = (tab, at = null) => pathOf({ world: "personal", page: "review", account: "All", review: { tab, at } });
  assert.equal(R("day"), "/review");
  assert.equal(R("week"), "/review/week");
  assert.equal(R("week", "2026-W49"), "/review/week/2026-W49");
  assert.equal(R("month", "2026-11"), "/review/month/2026-11");
  assert.equal(R("playbook"), "/review/playbook");
  assert.deepEqual(parsePath("/review/week/2026-W49").review, { tab: "week", at: "2026-W49" });
  assert.deepEqual(parsePath("/review/month/2026-11").review, { tab: "month", at: "2026-11" });
  assert.deepEqual(parsePath("/review/playbook").review, { tab: "playbook", at: null });
  assert.equal(parsePath("/review/week/2026-49"), null, "a week id or nothing");
  assert.equal(parsePath("/review/month/2026-13"), null, "a real month or nothing");
  assert.equal(parsePath("/review/nope"), null);
  assert.equal(pathOf({ world: "personal", page: "calculator", account: "Kite", calcTab: "options" }), "/tools/options");
  assert.deepEqual(parsePath("/tools/options"), { world: "personal", page: "calculator", account: null, calcTab: "options" });
});
