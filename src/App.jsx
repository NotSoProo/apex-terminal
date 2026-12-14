import { useIsMobile } from "./ui/hooks.js";
import { cx } from "./ui/theme.js";
import { fmtToday } from "./lib/dates.js";
import { isOpen, platformOf } from "./lib/trades.js";
import { useNewVersion } from "./app/boot.js";
import { useAppData } from "./app/useAppData.js";
import { useNavState } from "./app/useNavState.js";
import { useWorld } from "./app/useWorld.js";
import { useToast } from "./app/useToast.js";
import { useCloudSync } from "./app/useCloudSync.js";
import { useKite } from "./app/useKite.js";
import { useTradeActions } from "./app/useTradeActions.js";
import { useFigures } from "./app/useFigures.js";
import { useNeeds } from "./app/useNeeds.js";
import { useCloses } from "./app/useCloses.js";
import { useNavigation } from "./app/useNavigation.js";
import { useBookActions } from "./app/useBookActions.js";
import { useRoute } from "./app/routes.js";
import { Dock, Rail } from "./app/Rail.jsx";
import { Topbar } from "./app/Topbar.jsx";
import { PageHost } from "./app/PageHost.jsx";
import { Overlays } from "./app/Overlays.jsx";
import { ReviewExtrasProvider } from "./components/ReviewExtras.jsx";

// The app, put together (#84 phase 3a). Each part lives in src/app/: your data and saving it (useAppData), the page
// and sheet in view (useNavState), Personal or Prop (useWorld), cloud sync (useCloudSync), Kite (useKite), edits to
// trades (useTradeActions), the figures every screen shows (useFigures), closing a month and its tripwire (useCloses,
// #84 6), what needs you (useNeeds), moving around
// (useNavigation) and money and accounts (useBookActions); then the sidebar, header, page, phone tabs and what opens on
// top. The parts run in this order on every render, and each takes only what it needs from the ones before it.
// The frame (#84 4a): the rail on a computer and the dock on a phone hold the five tabs (Today, Invest, Kite, Prop,
// Review); More holds Offline, Tools, Students, Data and Settings.
// big = { nsf_trades, nsf_fills, nsf_ignored } read from IndexedDB before the first render (see main.jsx)
export default function App({ big }) {
  const data = useAppData({ big });
  const { init, settings, setSettings, fills, setFills, ignored, setIgnored, trades, setTrades, reviews, setReviews, hideMode, setHideMode, kiteLive, setKiteLive, degraded, saveNow, exportData } = data;
  const isMobile = useIsMobile();
  const navState = useNavState({ init });
  const { page, setPage, setModal, setQuickAdd, reviewAt, setReviewAt, calcTab, setCalcTab, investAt, setInvestAt } = navState;
  const worldState = useWorld({ settings });
  const { cloudInfo, setCloudInfo, movedMember, propOnly, world, setWorld, setViews, hidden, account, setAccount } = worldState;
  useRoute({ page, setPage, world, setWorld, account, setViews, settings, reviewAt, setReviewAt, calcTab, setCalcTab, investAt, setInvestAt }); // the address bar follows the screen, and Back moves between screens
  const toast = useToast();
  const { notify } = toast;
  const update = useNewVersion();
  const cloudSync = useCloudSync({ big, trades, setTrades, fills, setFills, ignored, setIgnored, settings, setSettings, reviews, setReviews,
    kiteLive, setKiteLive, cloudInfo, setCloudInfo, degraded, saveNow, exportData, notify, movedMember });
  const { cloud, latest, syncFns, setSyncFns, pushPolicy, forceNextPush, setForce, push, pull } = cloudSync;
  const kite = useKite({ latest, degraded, propOnly, notify, setModal, pushPolicy, setSyncFns, push, pull, settings, setSettings,
    fills, setFills, setTrades, kiteLive, setKiteLive });
  const { applyKiteFills, kiteLogin, kiteNeedsLogin, kiteSnooze } = kite;
  const actions = useTradeActions({ latest, settings, setSettings, trades, setTrades, fills, setFills, ignored, setIgnored, setReviews,
    kiteLive, notify, syncFns, setQuickAdd, applyKiteFills, exportData, cloud, forceNextPush, setForce });
  const { reflag } = actions;
  const figures = useFigures({ settings, trades, hidden, account, world, kiteLive, hideMode, setHideMode });
  const { tview, capital, propStates } = figures;
  const closes = useCloses({ settings, setSettings, trades, hidden, fills, ignored, kiteLive, mtfBuys: kite.mtfBuys, propOnly, propStates, notify, degraded });
  const needs = useNeeds({ settings, setSettings, tview, world, propOnly, capital, kiteLive, propStates, reviews, trades, fills, ignored,
    hideMode, kiteNeedsLogin, kiteSnooze, setTrades, notify, closeDue: closes.closeDue, drifts: closes.drifts, capHidden: !figures.capShown });
  const { reviewSince, openCapital, capSheet } = needs;
  const nav = useNavigation({ page, setPage, setModal, setReviewAt, setCalcTab, setInvestAt, world, setWorld, account, setAccount, setViews, propOnly, settings, tview, reviewSince,
    kiteLogin, openCapital, recloseNow: closes.recloseNow });
  const { openAccounts } = nav;
  const book = useBookActions({ latest, settings, setSettings, setTrades, tview, fills, kiteLive, capital, capSheet, reflag, setViews, setWorld,
    setAccount, account, notify, openAccounts });
  const dateLabel = fmtToday();
  const offlineOpen = nav.offlineOn ? tview.filter(t => isOpen(t) && platformOf(t) === "Offline").length : 0;
  // Everything the screen parts below read, by name
  const a = { ...data, ...navState, ...worldState, ...toast, ...cloudSync, ...kite, ...actions, ...figures, ...closes, ...needs, ...nav, ...book, isMobile, update, dateLabel, offlineOpen };

  return (
    <ReviewExtrasProvider reviews={reviews} setReviews={setReviews} settings={settings} notify={notify}>
    <div className={cx("shell", world === "prop" && "prop")} data-world={world}>
      <a href="#main" className="skip">Skip to content</a>

      {!isMobile && <Rail a={a} />}

      <div className="main">
        <Topbar a={a} />
        <PageHost a={a} />
      </div>

      {isMobile && <Dock a={a} />}

      <Overlays a={a} />
    </div>
    </ReviewExtrasProvider>
  );
}
