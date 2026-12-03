import { PropSide } from "../components/Cockpit.jsx";
import { RiskSummary } from "../components/RiskBar.jsx";
import { SYNC_LABELS } from "../lib/cloud.js";
import { STUDENT } from "../lib/edition.js";
import { fmtClock } from "../lib/dates.js";
import { pct } from "../lib/money.js";
import { Logo, Icon, Btn, Segmented } from "../ui/kit.jsx";
import { C, syncColor } from "../ui/theme.js";
import { PAGES, MAIN_NAV } from "./boot.js";

// The sidebar on a computer: the World switch, pages, More, your summary, sync, Accounts and Settings (from App.jsx, #84 3a)
export function Sidebar({ a }) {
  const { settings, hideMode, kiteLive, cloud, sync, capShown, view, tview, propStates, shell, risk, propDisp, kiteNeedsLogin, page, setModal, setQuickAdd, go, offlineOn, onOffline, openOffline, openAccounts, worldTabs, pickWorld, biasDue, reviewItem, barShown, world, setAccount } = a;
  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <Logo size={34} />
        <div><div className="brand-name">NSF<sup>2</sup></div><div className="brand-sub">{STUDENT ? "Learn" : "NotSoFolio Alpha"}</div></div>
      </div>
      {worldTabs && <Segmented label="World" variant="accent" className="world-switch" options={worldTabs} value={world} onChange={pickWorld} />}
      <Btn variant="primary" icon="plus" block onClick={() => setQuickAdd({ prefill: null })} style={{ marginBottom: 14, justifyContent: "flex-start" }}>
        New trade <kbd style={{ marginLeft: "auto" }}>N</kbd>
      </Btn>
      {MAIN_NAV.map(id => [id, PAGES[id]]).map(([id, p]) => (
        <button key={id} type="button" className="nav-item" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}>
          <Icon name={p.icon} />{p.label}
          {id === "trades" && reviewItem && !barShown && <span className="count" aria-label={`${reviewItem.count} to review`}>{reviewItem.count}</span>}
        </button>
      ))}
      <div className="nav-section">Review</div>
      <button type="button" className="nav-item" aria-current={page === "review" ? "page" : undefined} onClick={() => go("review")} data-nav-review><Icon name="check" />Daily review{biasDue && <span className="bias-due-dot" role="img" aria-label="bias not set" title="Bias for the week or month not set" data-bias-dot />}</button>
      <button type="button" className="nav-item" onClick={() => setModal("weekly")}><Icon name="review" />Weekly review</button>
      <button type="button" className="nav-item" onClick={() => setModal("monthly")}><Icon name="calendar" />Monthly review</button>
      {offlineOn && <>
        <div className="nav-section">More</div>
        <button type="button" className="nav-item" aria-current={onOffline ? "true" : undefined} onClick={openOffline} data-nav-offline><Icon name="book" />Offline</button>
      </>}

      <div className="side-foot">
        {/* focusable, since it scrolls on a short screen with many prop accounts */}
        <div className="side-summary" tabIndex={0} role="region" aria-label="Summary">
          {world === "prop" ? <PropSide settings={settings} trades={tview} view={view} propStates={propStates} disp={propDisp} adherence={shell.adherence} streak={shell.streak}
            onView={(id) => { setAccount(id); if (page !== "dashboard" && page !== "trades") go("dashboard"); }} /> : <>
            <RiskSummary risk={risk} shown={capShown} hideMode={hideMode} />
            {/* One line, and only once there's something to count (ST2, ST5) */}
            {shell.adherence != null && (
              <div className="side-stats" data-side-stats>
                <span title="Clean trades, all time">Adherence<b style={{ color: shell.adherence >= 80 ? C.green : C.amber }}>{pct(shell.adherence)}</b> all time</span>
                <span>Clean streak<b style={{ color: shell.streak >= 5 ? C.green : undefined }}>{shell.streak}</b></span>
              </div>
            )}
          </>}
        </div>
        <button type="button" className="nav-item" data-sync-row onClick={() => setModal("settings")} title={sync.msg || undefined}>
          <span style={{ position: "relative", display: "flex" }}><Icon name={sync.state === "off" ? "cloudOff" : "cloud"} />{sync.state !== "off" && <span aria-hidden="true" style={{ position: "absolute", right: -2, bottom: -1, width: 8, height: 8, borderRadius: 8, background: syncColor(sync.state), boxShadow: `0 0 0 2px ${C.surface}` }} />}</span>
          <span style={{ fontSize: 13, lineHeight: 1.3 }}>{SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? ` · ${fmtClock(cloud.syncedAt)}` : ""}
            {kiteLive?.syncedAt && <span className="nav-sub">{kiteNeedsLogin ? "Kite · login needed" : `Kite synced ${fmtClock(kiteLive.syncedAt)}`}</span>}
          </span>
        </button>
        {/* Two short rows side by side, so the sidebar fits a laptop screen; the amounts switch is in the header (ST2) */}
        <div className="nav-pair">
          <button type="button" className="nav-item" onClick={() => openAccounts()} aria-label="Accounts & capital" title="Accounts & capital"><Icon name="layers" />Accounts</button>
          <button type="button" className="nav-item" onClick={() => setModal("settings")}><Icon name="sliders" />Settings</button>
        </div>
      </div>
    </nav>
  );
}
