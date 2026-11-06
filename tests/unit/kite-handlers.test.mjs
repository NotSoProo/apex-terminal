// Kite login and sync endpoints with a fake Zerodha API and an in-memory store.
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import { handleStart, handleCallback, makeSyncHandler, _resetCallbackForTests } from "../../api/_lib/kite-handlers.js";
import { makeLoginState, loginStateValid, SESSION_PATH } from "../../api/_lib/kite.js";
import { resetPasscodeLimiter } from "../../api/_lib/http.js";

const env = { APP_PASSCODE: "a-long-test-passphrase", KITE_API_KEY: "key123", KITE_API_SECRET: "secret456" };
const NOW = Date.parse("2026-10-13T04:00:00Z"); // 09:30 IST
let store, kiteCalls;
const mkStore = () => {
  const mem = new Map(), ops = { reads: 0, writes: 0 };
  return { mem, ops,
    async readText(p) { ops.reads++; return mem.has(p) ? mem.get(p) : null; },
    async write(p, text) { ops.writes++; mem.set(p, String(text)); return { etag: '"x"' }; } };
};
const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
// Fake Zerodha: one valid access token at a time
let validToken = "tok-1", loginUser = "AB1234", chargesMode = "ok", chargesAsked = null;
const fakeKite = async (url, init = {}) => {
  kiteCalls.push(url);
  if (url.endsWith("/charges/orders")) {
    chargesAsked = JSON.parse(init.body);
    if (chargesMode === "down") return res(500, { message: "Something broke" });
    if (chargesMode === "denied") return res(403, { error_type: "PermissionException", message: "Not enabled for this app" });
    return res(200, { status: "success", data: chargesAsked.map(o => ({ tradingsymbol: o.tradingsymbol, quantity: o.quantity, price: o.average_price,
      charges: { transaction_tax: 30, transaction_tax_type: "stt", exchange_turnover_charge: 12.34, sebi_turnover_charge: 0.6, brokerage: 20, stamp_duty: 9, gst: { igst: 5.95, cgst: 0, sgst: 0, total: 5.95 }, total: 77.89 } })) });
  }
  if (url.endsWith("/session/token")) return res(200, { data: { access_token: validToken, user_id: loginUser } });
  const auth = (init.headers || {}).Authorization || "";
  if (!auth.endsWith(":" + validToken)) return res(403, { error_type: "TokenException", message: "Incorrect api_key or access_token." });
  if (url.endsWith("/trades")) return res(200, { data: [
    { trade_id: "1", order_id: "o1", exchange: "NFO", tradingsymbol: "INFY26OCTFUT", product: "NRML", transaction_type: "BUY", quantity: 300, average_price: 1500, fill_timestamp: "2026-10-13 09:20:00" },
    { trade_id: "2", order_id: "o1", exchange: "NFO", tradingsymbol: "INFY26OCTFUT", product: "NRML", transaction_type: "BUY", quantity: 100, average_price: 1504, fill_timestamp: "2026-10-13 09:20:01" },
  ] });
  if (url.endsWith("/portfolio/positions")) return res(200, { data: { day: [], net: [] } });
  return res(404, {});
};
const get = (path, headers = {}) => new Request("https://nsf.example" + path, { headers });
const withPass = { "x-nsf-passcode": env.APP_PASSCODE };
const ctx = (o = {}) => ({ store, env, now: () => NOW, fetchImpl: fakeKite, denyDelayMs: 0, ...o });
const hashOf = (r) => decodeURIComponent(r.headers.get("location"));

beforeEach(() => { store = mkStore(); kiteCalls = []; validToken = "tok-1"; loginUser = "AB1234"; chargesMode = "ok"; chargesAsked = null; resetPasscodeLimiter(); _resetCallbackForTests(); });

test("start: needs the passcode and returns a login URL carrying a signed state", async () => {
  assert.equal((await handleStart(get("/api/kite/start"), ctx())).status, 401);
  assert.equal((await handleStart(get("/api/kite/start", withPass), ctx({ env: { APP_PASSCODE: env.APP_PASSCODE } }))).status, 503);
  const r = await handleStart(get("/api/kite/start", withPass), ctx());
  const { url } = await r.json();
  const u = new URL(url);
  assert.equal(u.host, "kite.zerodha.com"); assert.equal(u.searchParams.get("api_key"), "key123");
  const state = new URLSearchParams(u.searchParams.get("redirect_params")).get("state");
  assert.ok(loginStateValid(env.KITE_API_SECRET, state, NOW));
});

test("login state: expires after 10 minutes and can't be forged", () => {
  const s = makeLoginState("secret456", NOW);
  assert.ok(loginStateValid("secret456", s, NOW + 9 * 60e3));
  assert.ok(!loginStateValid("secret456", s, NOW + 11 * 60e3), "expired");
  assert.ok(!loginStateValid("other-secret", s, NOW), "wrong key");
  const [exp] = s.split(".");
  assert.ok(!loginStateValid("secret456", `${+exp + 1e9}.${s.split(".")[1]}`, NOW), "tampered expiry");
  assert.ok(!loginStateValid("secret456", "", NOW) && !loginStateValid("secret456", "abc", NOW));
});

const callback = (q) => handleCallback(get("/api/kite/callback?" + new URLSearchParams(q)), ctx());

test("callback: only logins started from the app are accepted", async () => {
  let r = await callback({ status: "success", request_token: "rt" });
  assert.match(hashOf(r), /kite=error:.*didn't start from NSF/);
  r = await callback({ status: "success", request_token: "rt", state: makeLoginState("secret456", NOW - 20 * 60e3) });
  assert.match(hashOf(r), /kite=error/, "stale state refused");
  r = await callback({ status: "cancelled", state: makeLoginState("secret456", NOW) });
  assert.match(hashOf(r), /cancelled/);
  assert.equal(store.ops.writes, 0);
  assert.equal(kiteCalls.length, 0, "Zerodha never asked");
  r = await callback({ status: "success", request_token: "rt", state: makeLoginState("secret456", NOW) });
  assert.equal(r.headers.get("location"), "/#kite=ok");
  assert.deepEqual(JSON.parse(store.mem.get(SESSION_PATH)), { accessToken: "tok-1", userId: "AB1234", loginAt: NOW });
  // Once an account is linked, a login that comes back without any state still works for that account…
  validToken = "tok-2";
  r = await callback({ status: "success", request_token: "rt2" });
  assert.equal(r.headers.get("location"), "/#kite=ok");
  assert.equal(JSON.parse(store.mem.get(SESSION_PATH)).accessToken, "tok-2");
  // …and the state is also read when Zerodha hands redirect_params back as one parameter
  r = await callback({ status: "success", request_token: "rt3", redirect_params: "state=" + makeLoginState("secret456", NOW) });
  assert.equal(r.headers.get("location"), "/#kite=ok");
  // but a state that is present and wrong is always refused
  r = await callback({ status: "success", request_token: "rt4", state: "123.forged" });
  assert.match(hashOf(r), /kite=error/);
});

test("callback: strangers can't make it read storage or call Zerodha", async () => {
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "old", userId: "AB1234", loginAt: NOW - 864e5 }));
  // a forged or stale state: refused before anything is read or asked
  for (const state of ["123.forged", makeLoginState("secret456", NOW - 20 * 60e3), makeLoginState("other", NOW)]) {
    const r = await callback({ status: "success", request_token: "rt", state });
    assert.match(hashOf(r), /kite=error/);
  }
  assert.equal(store.ops.reads, 0, "no storage read for a bad state");
  assert.equal(kiteCalls.length, 0, "no Zerodha call for a bad state");
  // no state at all, over and over: storage read at most once per 15 minutes, Zerodha at most 10 times a minute
  for (let i = 0; i < 50; i++) await callback({ status: "success", request_token: "x" + i });
  assert.equal(store.ops.reads, 1, `one read for 50 stateless calls (${store.ops.reads})`);
  assert.equal(kiteCalls.length, 10, `10 Zerodha calls, not 50 (${kiteCalls.length})`);
});

test("callback: a different Zerodha account can't replace the linked one", async () => {
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "old", userId: "AB1234", loginAt: NOW - 864e5 }));
  loginUser = "XY9999";
  let r = await callback({ status: "success", request_token: "rt", state: makeLoginState("secret456", NOW) });
  assert.match(hashOf(r), /XY9999 isn't the one linked/);
  assert.equal(JSON.parse(store.mem.get(SESSION_PATH)).accessToken, "old", "session untouched");
  // KITE_USER_ID pins it explicitly
  r = await handleCallback(get("/api/kite/callback?" + new URLSearchParams({ status: "success", request_token: "rt", state: makeLoginState("secret456", NOW) })), ctx({ env: { ...env, KITE_USER_ID: "XY9999" } }));
  assert.equal(r.headers.get("location"), "/#kite=ok");
});

test("sync: asks for a login when there's no session today", async () => {
  const sync = makeSyncHandler();
  assert.equal((await sync(get("/api/kite/sync"), ctx())).status, 401);
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "tok-1", userId: "AB1234", loginAt: NOW - 864e5 })); // yesterday's
  const j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
  assert.deepEqual(j, { needLogin: true });
});

test("sync: today's session is remembered between calls (no storage read)", async () => {
  const sync = makeSyncHandler();
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "tok-1", userId: "AB1234", loginAt: NOW - 3600e3 }));
  let j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
  assert.equal(j.fills.length, 2); assert.equal(j.fills[0].key, "kite:NFO:1");
  assert.equal(store.ops.reads, 1);
  j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
  assert.equal(j.fills.length, 2);
  assert.equal(store.ops.reads, 1, "second sync read nothing from storage");
});

test("sync: a newer login elsewhere is picked up; a dead token asks for a login", async () => {
  const sync = makeSyncHandler();
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "tok-1", userId: "AB1234", loginAt: NOW - 3600e3 }));
  await sync(get("/api/kite/sync", withPass), ctx());
  // Logged in again on the phone: Zerodha now only accepts tok-2, and the store has it
  validToken = "tok-2";
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "tok-2", userId: "AB1234", loginAt: NOW - 60e3 }));
  let j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
  assert.equal(j.fills.length, 2, "retried with the newer token");
  // Token revoked and nothing newer stored
  validToken = "tok-3";
  j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
  assert.deepEqual(j, { needLogin: true });
});

test("sync: exact charges per order from Kite's charges API (one entry per order, at its average price)", async () => {
  const sync = makeSyncHandler();
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "tok-1", userId: "AB1234", loginAt: NOW - 3600e3 }));
  const j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
  assert.deepEqual(chargesAsked, [{ order_id: "o1", exchange: "NFO", tradingsymbol: "INFY26OCTFUT", transaction_type: "BUY", variety: "regular", product: "NRML", order_type: "MARKET", quantity: 400, average_price: 1501 }]);
  assert.deepEqual(j.charges, { o1: { total: 77.89, brokerage: 20, stt: 30, exchange: 12.34, sebi: 0.6, gst: 5.95, stamp: 9 } });
});

test("sync: when Zerodha won't price the orders, the fills still come and no login is asked for", async () => {
  const sync = makeSyncHandler();
  store.mem.set(SESSION_PATH, JSON.stringify({ accessToken: "tok-1", userId: "AB1234", loginAt: NOW - 3600e3 }));
  for (const mode of ["down", "denied"]) {
    chargesMode = mode;
    const j = await (await sync(get("/api/kite/sync", withPass), ctx())).json();
    assert.equal(j.fills.length, 2, mode); assert.equal(j.charges, null, mode); assert.ok(!j.needLogin, mode);
  }
});
