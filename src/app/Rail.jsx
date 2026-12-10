import { SYNC_LABELS } from "../lib/cloud.js";
import { LEARN_URL, STUDENT } from "../lib/edition.js";
import { fmtClock } from "../lib/dates.js";
import { isOpen, platformOf } from "../lib/trades.js";
import { pct } from "../lib/money.js";
import { PropSide } from "../components/Cockpit.jsx";
import { RiskSummary } from "../components/RiskBar.jsx";
import { Icon } from "../ui/kit.jsx";
import { C, cx, syncColor } from "../ui/theme.js";
import { currentTab, isBookPage, isTodayPage, pickTab, reviewCountOf, tabsOf } from "./tabs.js";

// The rail on a computer: the tabs, then Offline, Tools, Students, Data, then sync and Settings at the bottom
export function Rail({ a }) {
  const { propOnly, offlineOn, tview, sync, cloud, kiteLive, kiteNeedsLogin, setModal, openAccounts, biasDue, world, settings, view, propStates, propDisp, shell, setAccount, page, go, risk, capShown, hideMode } = a;
  const here = currentTab(a);
  const count = reviewCountOf(a);
  const offlineOpen = offlineOn ? tview.filter(t => isOpen(t) && platformOf(t) === "Offline").length : 0;
  const item = (id, label, icon, extra = null, onClick = () => a.openTab(id)) => (
    <button key={id} type="button" className="rail-item" aria-current={here === id ? "page" : undefined} onClick={onClick} data-rail={id}>
      <Icon name={icon} size={20} /><span>{label}</span>{extra}
    </button>
  );
  return (
    <nav className="rail sidebar" aria-label="Main">
      <div className="rail-brand">NSF<span className="gold">²</span>{STUDENT && <span className="rail-sub">Learn</span>}</div>
      {tabsOf(propOnly).map(([id, label, icon]) => item(id, label, icon,
        id === "review" ? <>
          {biasDue && <span className="bias-due-dot" role="img" aria-label="bias not set" title="Bias for the week or month not set" data-bias-dot />}
          {count > 0 && <span className="rail-badge tnum" aria-label={`${count} to review`}>{count}</span>}
        </> : null,
        () => pickTab(a, id)))}
      <div className="rail-gap" />
      {/* NSF² Learn (#84 4g): the three tabs only; the rest is under More in the header */}
      {!propOnly && <>
      {offlineOn && item("offline", "Offline", "ledger", offlineOpen ? <span className="rail-x tnum">{offlineOpen} open</span> : null)}
      {item("tools", "Tools", "calc")}
      {!propOnly && (
        <a className="rail-item" href={LEARN_URL} target="_blank" rel="noopener noreferrer" data-rail="students">
          <Icon name="students" size={20} /><span>Students</span><span className="rail-x">NSF² Learn ↗</span>
        </a>
      )}
      {item("data", "Data", "data")}
      <div className="rail-foot">
        {/* Until the book pages carry it (4b, 4c): your risk and limits, or the prop accounts. Focusable, since it scrolls on a
            short screen with many prop accounts */}
        {/* Kite's and Offline's pages carry it in their status (4b); Prop's until 4c */}
        {!(isBookPage(a) && page === "dashboard") && !isTodayPage(a) && <div className="side-summary" tabIndex={0} role="region" aria-label="Summary">
          {world === "prop" ? <PropSide settings={settings} trades={tview} view={view} propStates={propStates} disp={propDisp} adherence={shell.adherence} streak={shell.streak}
            onView={(id) => { setAccount(id); if (!["dashboard", "trades", "insights"].includes(page)) go("dashboard"); }} /> : <>
            <RiskSummary risk={risk} shown={capShown} hideMode={hideMode} />
            {/* One line, and only once there's something to count (ST2, ST5) */}
            {shell.adherence != null && (
              <div className="side-stats" data-side-stats>
                <span title="Clean trades, all time">Adherence<b style={{ color: shell.adherence >= 80 ? C.green : C.amber }}>{pct(shell.adherence)}</b> all time</span>
                <span>Clean streak<b style={{ color: shell.streak >= 5 ? C.green : undefined }}>{shell.streak}</b></span>
              </div>
            )}
          </>}
        </div>}
        <button type="button" className="rail-sync" data-sync-row onClick={() => setModal("settings")} title={sync.msg || undefined}>
          <span className="rail-pip" aria-hidden="true" style={{ background: sync.state === "off" ? "var(--text-3)" : syncColor(sync.state) }} />
          <span>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? <> <span className="tnum">{fmtClock(cloud.syncedAt)}</span></> : ""}
            {kiteLive?.syncedAt && <span className="rail-sub">{kiteNeedsLogin ? "Kite · login needed" : <>Kite <span className="tnum">{fmtClock(kiteLive.syncedAt)}</span></>}</span>}
          </span>
        </button>
        <div className="rail-pair">
          <button type="button" className={cx("rail-item")} onClick={() => openAccounts()} aria-label="Accounts & capital" title="Accounts & capital"><Icon name="layers" size={20} /><span>Accounts</span></button>
          <button type="button" className="rail-item" onClick={() => setModal("settings")}><Icon name="sliders" size={20} /><span>Settings</span></button>
        </div>
      </div>
      </>}
    </nav>
  );
}

// The phone's dock: the five tabs, floating at the bottom
export function Dock({ a }) {
  const here = currentTab(a);
  const count = reviewCountOf(a);
  return (
    <nav className="dock tabbar" aria-label="Main">
      {tabsOf(a.propOnly).map(([id, label, icon]) => (
        <button key={id} type="button" className="dock-tab tab" aria-current={here === id ? "page" : undefined} onClick={() => pickTab(a, id)} data-tab={id}>
          <Icon name={icon} size={22} /><span>{label}</span>
          {id === "review" && count > 0 && <span className="dock-badge tnum" aria-label={`${count} to review`}>{count}</span>}
          {id === "review" && a.biasDue && !count && <span className="bias-due-dot" role="img" aria-label="bias not set" title="Bias for the week or month not set" data-bias-dot />}
        </button>
      ))}
    </nav>
  );
}
