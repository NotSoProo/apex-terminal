// Real addresses for each screen (#84 phase 3b, src/app/routes.js) and what serves them (vercel.json).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { ACCOUNT_PAGES, applyRouteToStore, parsePath, pathOf, ROUTE_PAGES, ROUTE_WORLDS } from "../../src/app/routes.js";

const fakeStorage = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), get length() { return m.size; }, key: i => [...m.keys()][i], m };
};

test("a screen's address: /<world>/<page>, plus the account on the dashboard and journal unless it's the overview", () => {
  assert.equal(pathOf({ world: "personal", page: "dashboard", account: "All" }), "/personal/dashboard");
  assert.equal(pathOf({ world: "prop", page: "trades", account: "Prop" }), "/prop/trades");
  assert.equal(pathOf({ world: "personal", page: "trades", account: "Kite" }), "/personal/trades/Kite");
  assert.equal(pathOf({ world: "prop", page: "dashboard", account: "a_x y" }), "/prop/dashboard/a_x%20y", "escaped");
  assert.equal(pathOf({ world: "personal", page: "calculator", account: "Kite" }), "/personal/calculator", "pages without the chips: no account part");
  assert.equal(pathOf({ world: "prop", page: "review", account: "FundingPips" }), "/prop/review");
  for (const world of ROUTE_WORLDS) for (const page of ROUTE_PAGES) for (const account of [null, "FundingPips", "a_1b2c"]) {
    const back = parsePath(pathOf({ world, page, account }));
    assert.deepEqual(back, { world, page, account: ACCOUNT_PAGES.includes(page) ? account : null }, `${world}/${page}/${account} reads back`);
  }
});

test("an address that names no screen is ignored", () => {
  for (const p of ["/", "", "/personal", "/settings", "/prop/nope", "/members/trades", "/personal/trades/Kite/extra", "/prop/trades/%E0%A4", "/api/data", "/personal/import/Kite"]) {
    assert.equal(parsePath(p), null, p);
  }
  assert.deepEqual(parsePath("/prop/import/"), { world: "prop", page: "import", account: null }, "a trailing slash is fine");
});

test("opening an address sets the screen the app opens on; '/' leaves where you were", () => {
  globalThis.localStorage = fakeStorage({ nsf_page: "import", nsf_world: "personal", nsf_views: { personal: "Kite", prop: "Prop" } });
  assert.equal(applyRouteToStore("/"), null);
  assert.equal(JSON.parse(localStorage.getItem("nsf_page")), "import", "'/' changes nothing");
  assert.deepEqual(applyRouteToStore("/prop/trades/FundingPips"), { world: "prop", page: "trades", account: "FundingPips" });
  assert.equal(JSON.parse(localStorage.getItem("nsf_page")), "trades");
  assert.equal(JSON.parse(localStorage.getItem("nsf_world")), "prop");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "Kite", prop: "FundingPips" }, "the other world keeps its account");
  applyRouteToStore("/personal/dashboard");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "All", prop: "FundingPips" }, "no account part: the world's overview");
  applyRouteToStore("/prop/calculator");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "All", prop: "FundingPips" }, "a page without the chips leaves the accounts as they were");
  assert.equal(JSON.parse(localStorage.getItem("nsf_page")), "calculator");
  globalThis.localStorage = fakeStorage();
  applyRouteToStore("/prop/dashboard");
  assert.deepEqual(JSON.parse(localStorage.getItem("nsf_views")), { personal: "All", prop: "Prop" }, "a fresh device starts from both overviews");
  delete globalThis.localStorage;
});

test("Vercel serves the app at every screen's address, and nothing else changes", () => {
  const v = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url)));
  const rw = v.rewrites || [];
  for (const w of ROUTE_WORLDS) assert.ok(rw.some(r => r.source === `/${w}/:path*` && r.destination === "/index.html"), `/${w}/…`);
  assert.equal(rw.length, ROUTE_WORLDS.length, "only the screens' addresses: /api, files and the rest are untouched");
  assert.ok(!rw.some(r => r.source.startsWith("/api")), "never the API");
});
