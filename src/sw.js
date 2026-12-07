// NSF² service worker: lets the app open with no connection. Your data already lives on the device (IndexedDB);
// this keeps the app itself — page, scripts, styles, fonts, icons — cached as well. The build fills in VERSION and
// SHELL (see vite.config.js). Cloud sync and Kite calls (/api/…) never touch the cache.
const VERSION = "dev";
const SHELL = /*SHELL*/["/"];
const CACHE = `nsf-shell-${VERSION}`;
const NAV_TIMEOUT_MS = 4000;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("nsf-shell-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  if (req.mode === "navigate") {
    // Network first, so a new version shows up as soon as it's deployed; when offline or very slow, the page this
    // service worker installed with (cached together with its own scripts, so the two always match)
    event.respondWith((async () => {
      try {
        const res = await Promise.race([fetch(req), new Promise((_, reject) => setTimeout(() => reject(new Error("slow network")), NAV_TIMEOUT_MS))]);
        // A screen's own address (/today, /kite/trades, /prop/…; #84 3b, 4a) the server doesn't know (an older deploy,
        // rolled back to): the app this service worker installed with, which opens that screen
        if (res.status === 404 && /^\/(today|kite|offline|prop|invest|review|tools|data|personal)(\/|$)/.test(url.pathname)) return (await caches.match("/", { cacheName: CACHE })) || res;
        return res;
      } catch {
        return (await caches.match("/", { cacheName: CACHE })) || Response.error();
      }
    })());
    return;
  }
  // Built files have content hashes in their names and never change: serve from the cache when there
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
