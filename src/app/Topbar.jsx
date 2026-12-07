import { RiskStrip } from "../components/RiskBar.jsx";
import { Bell } from "../components/Notify.jsx";
import { SYNC_LABELS } from "../lib/cloud.js";
import { PROP } from "../lib/accounts.js";
import { DISPLAY_MODES, DISPLAY_NAMES } from "../lib/constants.js";
import { amt } from "../lib/money.js";
import { Btn, Icon, IconBtn, Segmented } from "../ui/kit.jsx";
import { C, cx, tone, syncColor } from "../ui/theme.js";
import { currentTab } from "./tabs.js";

// Each screen's name, as the tabs and the rail call it (#84 4a)
const TITLES = { today: "Today", invest: "Invest", kite: "Kite", offline: "Offline", prop: "Prop", "prop-trades": "Trades", review: "Review", tools: "Tools", data: "Data" };
// Gold for your books, silver for the firms'
const TONE = { invest: "gold", kite: "gold", offline: "gold", prop: "silver", "prop-trades": "silver" };
// The screens that are a book: a dashboard and a journal, and a + to add a trade
const BOOKS = ["today", "kite", "offline", "prop", "prop-trades"];

// The header (#84 4a): the screen's name and the day; on a book, Dashboard · Trades; the one ₹ / R / Hide switch on
// every screen, the bell, + where trades are added, and on a phone More (⋯). Your ₹ books keep the strip under it.
export function Topbar({ a }) {
  const { hideMode, setHideMode, sync, capShown, setCapShown, view, ownUsdView, pdisp, cycleDisplay, shell, atRisk, ownToday, risk, room, kiteFresh, propShell, propDisp, setModal, setQuickAdd, openDay, bellItems, propOnly, world, page, go, isMobile, dateLabel, setWorld } = a;
  const tab = currentTab(a);
  const title = propOnly && tab === "prop" ? "Today" : TITLES[tab] || "NSF²";
  const book = BOOKS.includes(tab);
  const adds = ["kite", "offline", "prop", "prop-trades"].includes(tab);
  const prop = world === "prop";
  const amountsOpts = propOnly || prop ? DISPLAY_MODES.map(([k, l]) => [k, k === "numbers" ? "$" : l]) : DISPLAY_MODES;
  // Review and Data still work one world at a time until their new screens (4f): which books they show
  const pickWorld = !propOnly && (page === "review" || page === "import");
  const strip = world === "personal" && ["dashboard", "trades", "calculator"].includes(page);
  const hasSwitch = (book && !propOnly) || pickWorld;
  const switches = hasSwitch ? <>
    {book && !propOnly && <Segmented label="Book view" className="book-switch" options={[["dashboard", "Dashboard"], ["trades", "Trades"]]} value={page === "trades" ? "trades" : "dashboard"} onChange={go} />}
    {pickWorld && <Segmented label="Books" className="book-switch" options={[["personal", "Your books"], ["prop", "Prop"]]} value={world} onChange={setWorld} />}
  </> : null;
  return (
    <header className={cx("topbar", strip && "has-strip")}>
      <div className="topbar-title">
        <div style={{ minWidth: 0 }}>
          <h1 className={cx("page-title", TONE[tab])}>{title}</h1>
          <div className="page-date">{dateLabel}</div>
        </div>
        {/* on a computer the switches sit beside the name, so the page starts higher */}
        {!isMobile && switches}
      </div>
      <div className="topbar-tools">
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
        {isMobile && <IconBtn icon="more" label="More" onClick={() => setModal("more")} aria-haspopup="dialog" data-more-btn />}
      </div>
      {((isMobile && hasSwitch) || (!isMobile && book && (shell.resultRun || prop))) && (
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
