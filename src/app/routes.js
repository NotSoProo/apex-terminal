import { useEffect, useRef, useState } from "react";
import { PERSONAL, PROP, viewOf } from "../lib/accounts.js";
import { store } from "../lib/storage.js";

// Real addresses for each screen (#84 phase 3b): /<world>/<page>, and on the dashboard and journal (the pages with the
// account chips) /<world>/<page>/<account> when it isn't the world's overview, e.g. /prop/trades/a_fn.
// - Opening one (a link, a refresh, the installed app's back button) opens that screen.
// - Moving to another page or world adds a step to the back button; picking an account on the chips only updates the
//   address, so Back goes to the last screen, not through every chip tapped.
// - "/" opens where you left off, as it always has (the page, world and accounts each world remembers).
// Vercel serves the app for /personal/… and /prop/… (vercel.json); offline, the service worker does (sw.js).
export const ROUTE_WORLDS = ["personal", "prop"];
export const ROUTE_PAGES = ["dashboard", "trades", "calculator", "import", "review"];
// The pages whose address names the account in view; the others leave the account each world remembers as it is
export const ACCOUNT_PAGES = ["dashboard", "trades"];
const overview = (world) => world === "prop" ? PROP : PERSONAL;

/** The address of a screen; the world's overview has no account part */
export const pathOf = ({ world, page, account }) =>
  `/${world}/${page}${ACCOUNT_PAGES.includes(page) && account && account !== overview(world) ? `/${encodeURIComponent(account)}` : ""}`;

/** { world, page, account } from an address, or null when it names no screen */
export function parsePath(pathname) {
  const parts = String(pathname || "").split("/").filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return null;
  const [world, page, acct] = parts;
  if (!ROUTE_WORLDS.includes(world) || !ROUTE_PAGES.includes(page) || (acct && !ACCOUNT_PAGES.includes(page))) return null;
  try { return { world, page, account: acct ? decodeURIComponent(acct) : null }; } catch { return null; } // a broken %-escape
}

/** Before the first render (main.jsx): an address that names a screen becomes the screen the app opens on */
export function applyRouteToStore(pathname = window.location.pathname) {
  const r = parsePath(pathname);
  if (!r) return null;
  store.set("nsf_page", r.page);
  store.set("nsf_world", r.world);
  if (!ACCOUNT_PAGES.includes(r.page)) return r;
  const views = store.get("nsf_views", null);
  store.set("nsf_views", { ...(views && typeof views === "object" ? views : { personal: PERSONAL, prop: PROP }), [r.world]: r.account || overview(r.world) });
  return r;
}

/** Keeps the address bar and the screen in step, both ways */
export function useRoute({ page, setPage, world, setWorld, account, setViews, settings }) {
  // The account the screen really shows (a firm's accounts, or the world's overview when it names none here: archived,
  // removed, another world's), so the address never names one the screen doesn't
  const shown = viewOf(settings, account, world).id === account ? account : overview(world);
  const here = pathOf({ world, page, account: shown });
  const last = useRef(null);         // the screen last written to the address bar
  const [backs, setBacks] = useState(0); // Back or Forward: counted, so the address is put right even when the screen didn't move
  const seen = useRef(0);
  useEffect(() => {
    const prev = last.current;
    last.current = { world, page, path: here };
    const popped = backs !== seen.current;
    seen.current = backs;
    if (window.location.pathname === here) return;
    try {
      // The first screen, a chip, Back or Forward (the step is already there), or a screen the app moved to by itself
      if (!prev || popped || (prev.world === world && prev.page === page)) history.replaceState(history.state, "", here + window.location.hash);
      else history.pushState(null, "", here);
    } catch { /* a sandboxed frame: the screen still works, the address just doesn't follow */ }
  }, [here, world, page, backs]);
  useEffect(() => {
    const onPop = () => {
      const r = parsePath(window.location.pathname);
      // nothing to change: another screen's address only (a hash, e.g. #main, steps history too)
      if (!r || pathOf(r) === last.current?.path) return;
      setBacks(n => n + 1);
      setWorld(r.world);
      setPage(r.page);
      if (ACCOUNT_PAGES.includes(r.page)) setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [r.world]: r.account || overview(r.world) }));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [setWorld, setPage, setViews]);
}
