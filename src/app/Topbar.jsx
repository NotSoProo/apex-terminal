import { RiskStrip } from "../components/RiskBar.jsx";
import { Bell } from "../components/Notify.jsx";
import { SYNC_LABELS } from "../lib/cloud.js";
import { PROP, viewOf } from "../lib/accounts.js";
import { DISPLAY_MODES, DISPLAY_NAMES } from "../lib/constants.js";
import { amt } from "../lib/money.js";
import { Btn, Icon, IconBtn, Segmented } from "../ui/kit.jsx";
import { C, cx, tone, syncColor } from "../ui/theme.js";
import { currentTab, isBookPage, isLearnToday, isTodayPage } from "./tabs.js";
import { INVEST_SUBS } from "./routes.js";
import { fmtClock, fmtTodayShort } from "../lib/dates.js";

// Each screen's name, as the tabs and the rail call it (#84 4a)
const TITLES = { today: "Today", invest: "Invest", kite: "Kite", offline: "Offline", prop: "Prop", "prop-trades": "Trades", review: "Review", tools: "Tools", data: "Data" };
// Gold for your books, silver for the firms'
const TONE = { invest: "gold", kite: "gold", offline: "gold", prop: "silver", "prop-trades": "silver" };
// The screens that are a book: a dashboard and a journal, and a + to add a trade
const BOOKS = ["today", "kite", "offline", "prop", "prop-trades"];
// Invest's pages a step down from it (#84 5)
const INVEST_TITLES = { activity: "Activity", ledger: "Ledger", insights: "All insights" };

// The header (#84 4a): the screen's name and the day; on a book, Dashboard · Trades; the one ₹ / R / Hide switch on
// every screen, the bell, + where trades are added, and on a phone More (⋯). Your ₹ books keep the strip under it.
export function Topbar({ a }) {
  const { hideMode, setHideMode, sync, capShown, setCapShown, view, ownUsdView, pdisp, cycleDisplay, shell, atRisk, ownToday, risk, room, kiteFresh, propShell, propDisp, setModal, setQuickAdd, openDay, bellItems, propOnly, world, page, go, isMobile, dateLabel, setWorld,
    kiteLive, kiteBusy, kiteSync, kiteLogin, kiteToday, cloud, setAccount } = a;
  // A book's All insights sits under Review's tab (#84 4f), with the book's own header: its name and the way back
  const tab = currentTab(a.page === "insights" ? { ...a, page: "dashboard" } : a);
  const title = propOnly && tab === "prop" ? "Today" : TITLES[tab] || "NSF²";
  const book = BOOKS.includes(tab);
  const adds = ["kite", "offline", "prop", "prop-trades"].includes(tab);
  const prop = world === "prop";
  const amountsOpts = propOnly || prop ? DISPLAY_MODES.map(([k, l]) => [k, k === "numbers" ? "$" : l]) : DISPLAY_MODES;
  // Data picks a world for its imports; Review covers every book (#84 4f)
  const pickWorld = !propOnly && page === "import";
  // Kite and Offline are one page each (#84 4b): its status sits on the page, its journal and insights a step down
  const ownPage = (tab === "kite" || tab === "offline" || tab === "prop") && isBookPage(a);
  // a step down from the book's page: its journal, its insights; on Prop one account's page too (#84 4c)
  // (with one live prop account, all of Prop is that account: no step back to make)
  // NSF² Learn (4g): Today is all of Prop, so an account's page is always a step down from it
  const oneProp = tab === "prop" && ownPage && view.accounts?.length === 1 && view.id !== PROP && (propOnly ? a.account !== PROP : viewOf(a.settings, PROP, "prop").id !== view.id);
  // Invest (#84 5): its activity, ledger and insights a step down, with the way back; Bring in opens its own sheet
  const investSub = tab === "invest" && INVEST_SUBS.includes(a.investAt) ? a.investAt : null;
  const investHome = tab === "invest" && !investSub;
  const sub = investSub ? INVEST_TITLES[investSub] : !ownPage ? null : page !== "dashboard" ? `${page === "insights" ? "All insights" : "Trades"}${oneProp ? ` · ${view.label}` : ""}` : oneProp ? view.label : null;
  const back = () => investSub ? (a.setInvestAt("home"), window.scrollTo({ top: 0 })) : page !== "dashboard" ? go("dashboard") : setAccount(PROP);
  const syncedAt = kiteLive?.syncedAt ? fmtClock(typeof kiteLive.syncedAt === "number" ? kiteLive.syncedAt : Date.parse(kiteLive.syncedAt)) : null;
  const investLine = !investHome ? null : isMobile ? (syncedAt ? `Synced ${syncedAt}` : "Holdings and MTF") : `Holdings and MTF${syncedAt ? ` · synced ${syncedAt} with Kite` : ""}`;
  // Today (#84 4d) has every book's figures on it: no strip, no switch, the markets open beside the date
  const todayPage = isTodayPage(a);
  const strip = world === "personal" && ["dashboard", "trades", "calculator", "insights"].includes(page) && !(ownPage && page === "dashboard") && !todayPage;
  const hasSwitch = (book && !propOnly && !ownPage && !todayPage) || pickWorld;
  const switches = hasSwitch ? <>
    {book && !propOnly && !ownPage && !todayPage && <Segmented label="Book view" className="book-switch" options={[["dashboard", "Dashboard"], ["trades", "Trades"]]} value={page === "trades" ? "trades" : "dashboard"} onChange={go} />}
    {pickWorld && <Segmented label="Books" className="book-switch" options={[["personal", "Your books"], ["prop", "Prop"]]} value={world} onChange={setWorld} />}
  </> : null;
  return (
    <header className={cx("topbar", strip && "has-strip")}>
      <div className="topbar-title">
        {sub && <IconBtn icon="chevL" label={page !== "dashboard" && oneProp ? `Back to ${view.label}` : `Back to ${title}`} className="topbar-back" onClick={back} data-book-back />}
        <div style={{ minWidth: 0 }}>
          <h1 className={cx("page-title", TONE[tab])}>{title}</h1>
          {/* a book's page on a phone has its tools beside the name: the short date, so it isn't cut off */}
          <div className="page-date">{sub || investLine || (todayPage ? <>{dateLabel}<span className="today-markets"><span className="sep"> · </span>{a.marketLine}</span></> : isMobile && (ownPage || adds) ? fmtTodayShort() : dateLabel)}</div>
        </div>
        {/* on a computer the switches sit beside the name, so the page starts higher */}
        {!isMobile && switches}
      </div>
      <div className="topbar-tools">
        {tab === "kite" && ownPage && <KiteChip live={kiteLive} fresh={kiteFresh} busy={kiteBusy} login={kiteToday} onSync={cloud?.enabled ? kiteSync : null} onLogin={kiteLogin} compact={isMobile} />}
        {investHome && (isMobile
          ? <IconBtn icon="upload" label="Bring in holdings files" onClick={() => a.setInvestBring(true)} data-bring-in data-invest-bring-open />
          : <Btn variant="quiet" icon="upload" onClick={() => a.setInvestBring(true)} data-bring-in data-invest-bring-open>Bring in</Btn>)}
        {/* on a phone, a step down (All insights, Trades) leaves Bring in to the book's page: room for its name */}
        {(ownPage || (propOnly && (isLearnToday(a) || tab === "prop-trades"))) && !(isMobile && sub && page !== "dashboard") && (isMobile
          ? <IconBtn icon="upload" label="Bring in trades" onClick={() => go("import")} data-bring-in />
          : <Btn variant="quiet" icon="upload" onClick={() => go("import")} data-bring-in>Bring in</Btn>)}
        {adds && (isMobile
          ? <IconBtn icon="plus" label="Add a trade" onClick={() => setQuickAdd({ prefill: null })} data-add-trade />
          : <Btn variant={prop ? "silver" : "primary"} icon="plus" onClick={() => setQuickAdd({ prefill: null })} data-add-trade>New trade <kbd style={{ marginLeft: 6 }}>N</kbd></Btn>)}
        {isMobile ? (
          <button type="button" className="nsf-icon-btn" onClick={cycleDisplay} aria-label={`Amounts shown as ${DISPLAY_NAMES[hideMode]}. Tap to change.`} title={`Amounts: ${DISPLAY_NAMES[hideMode]}`} data-amounts>
            {hideMode === "hidden" ? <Icon name="eyeOff" /> : <span className="tnum" style={{ fontSize: 15, fontWeight: 700, color: hideMode === "numbers" ? C.textM : C.accent }}>{(propOnly || prop) && hideMode === "numbers" ? "$" : DISPLAY_MODES.find(([k]) => k === hideMode)[1]}</span>}
          </button>
        ) : <Segmented label="Show amounts as" className="header-amounts" options={amountsOpts} value={hideMode} onChange={setHideMode} />}
        {isMobile && ["error", "auth", "conflict"].includes(sync.state) && (
          <button type="button" className="nsf-icon-btn" onClick={() => setModal("settings")} aria-label={`${SYNC_LABELS[sync.state]}. Open settings.`} style={{ color: syncColor(sync.state) }}><Icon name="cloud" /></button>
        )}
        <Bell count={bellItems.length} onOpen={() => setModal("notifications")} />
        {/* NSF² Learn (#84 4g): More in the header on a computer too (its accounts, sync, Tools, Data, Settings) */}
        {(isMobile || propOnly) && <IconBtn icon="more" label="More" onClick={() => setModal("more")} aria-haspopup="dialog" data-more-btn />}
      </div>
      {((isMobile && hasSwitch) || (!isMobile && book && !ownPage && !todayPage && !propOnly && (shell.resultRun || prop))) && (
        <div className="row topbar-sub" style={{ flexBasis: "100%", gap: 12, flexWrap: "wrap" }}>
          {isMobile && switches}
          {!isMobile && (
            <div className="row" style={{ gap: 28, marginLeft: "auto" }}>
              {shell.resultRun && book && (
                // A fact about your last trades, said plainly and in a neutral colour: a run only once there is one (DB9)
                <div className="header-kpi" data-result-run={`${shell.resultRun.n}${shell.resultRun.win ? "W" : "L"}`}>
                  <div className="k">{shell.resultRun.n > 1 ? "Last results" : "Last trade"}</div>
                  <div className="v tnum">{shell.resultRun.n > 1 ? `${shell.resultRun.n} ${shell.resultRun.win ? "wins" : "losses"} in a row` : shell.resultRun.win ? "A win" : "A loss"}</div>
                </div>
              )}
              {prop && book && (
                <div className="header-kpi">
                  <div className="k">Today · {view.id === PROP ? "prop" : view.label}{propShell.todayCount ? ` · ${propShell.todayCount} closed` : ""}</div>
                  <div className="v tnum" style={{ color: tone(propShell.today) }}>{propShell.todayCount ? amt(propShell.today, propDisp, { signed: true }) : "—"}</div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {strip && <RiskStrip risk={risk} capital={risk.capital} shown={capShown} setShown={setCapShown} hideMode={hideMode} atRisk={atRisk}
        today={ownUsdView ? ownToday : { net: shell.todayNet, count: shell.todayCount }} room={ownUsdView ? null : room} fresh={ownUsdView ? null : kiteFresh} rCap={ownUsdView ? null : pdisp.cap} onOpenDay={openDay} />}
    </header>
  );
}

// Kite's sync on its page (#84 4b): when it last synced (amber once it's stale in market hours), a tap to sync now; the
// day's login when it's needed
function KiteChip({ live, fresh, busy, login, onSync, onLogin, compact }) {
  if (login) return <Btn variant="primary" size={compact ? "sm" : "md"} icon="refresh" onClick={onLogin} data-kite-login>Log in{compact ? "" : " to Kite"}</Btn>;
  if (!onSync && !live?.syncedAt) return null;
  const at = fresh?.asOf ? new Date(fresh.asOf).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" }) : null;
  return (
    <button type="button" className={cx("kite-chip", fresh?.stale && "stale")} onClick={onSync || undefined} disabled={!onSync || busy} data-kite-chip
      aria-label={`Kite ${at ? `last synced ${at}${fresh?.stale ? ", stale" : ""}` : "not synced yet"}${onSync ? ". Sync now" : ""}`}>
      <span className="pip" aria-hidden="true" />{!compact && <span className="tnum">{busy ? "Syncing…" : at || "Not synced"}</span>}<Icon name="refresh" size={14} />
    </button>
  );
}
