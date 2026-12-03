import { RiskStrip } from "../components/RiskBar.jsx";
import { Bell } from "../components/Notify.jsx";
import { SYNC_LABELS } from "../lib/cloud.js";
import { PROP } from "../lib/accounts.js";
import { DISPLAY_MODES, DISPLAY_NAMES } from "../lib/constants.js";
import { amt } from "../lib/money.js";
import { Logo, Icon, IconBtn, Segmented } from "../ui/kit.jsx";
import { C, cx, tone, syncColor } from "../ui/theme.js";

// The header: the page's name (a computer) or the World switch (a phone), the amounts switch, the bell, the strip (from App.jsx, #84 3a)
export function Topbar({ a }) {
  const { hideMode, setHideMode, sync, capShown, setCapShown, view, ownUsdView, pdisp, cycleDisplay, shell, atRisk, ownToday, risk, room, kiteFresh, propShell, propDisp, setModal, pageInfo, moreItems, openDay, worldTabs, pickWorld, bellItems, propOnly, world, isMobile, dateLabel } = a;
  return (
    <header className={cx("topbar", world === "personal" && "has-strip")}>
      {isMobile ? (
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
          <Logo size={28} />
          <h1 className="sr-only">{pageInfo.label}</h1>
          {worldTabs && <Segmented label="World" variant="accent" className="world-switch" options={worldTabs} value={world} onChange={pickWorld} />}
        </div>
      ) : (
        <div><h1 className="page-title">{pageInfo.label}</h1><div className="page-date">{dateLabel}</div></div>
      )}
      {isMobile ? (
        <div className="row" style={{ gap: 2 }}>
          <button type="button" className="nsf-icon-btn" onClick={cycleDisplay} aria-label={`Amounts shown as ${DISPLAY_NAMES[hideMode]}. Tap to change.`} title={`Amounts: ${DISPLAY_NAMES[hideMode]}`}>
            {hideMode === "hidden" ? <Icon name="eyeOff" /> : <span className="tnum" style={{ fontSize: 15, fontWeight: 700, color: hideMode === "numbers" ? C.textM : C.accent }}>{(propOnly || world === "prop") && hideMode === "numbers" ? "$" : DISPLAY_MODES.find(([k]) => k === hideMode)[1]}</span>}
          </button>
          {["error", "auth", "conflict"].includes(sync.state) && (
            <button type="button" className="nsf-icon-btn" onClick={() => setModal("settings")} aria-label={`${SYNC_LABELS[sync.state]}. Open settings.`} style={{ color: syncColor(sync.state) }}><Icon name="cloud" /></button>
          )}
          <Bell count={bellItems.length} onOpen={() => setModal("notifications")} />
          {/* More holds Offline and Settings; NSF² Learn (no Offline) keeps the plain Settings button */}
          {moreItems.length > 1 ? <IconBtn icon="more" label="More" onClick={() => setModal("more")} aria-haspopup="dialog" data-more-btn /> : <IconBtn icon="sliders" label="Settings" onClick={() => setModal("settings")} />}
        </div>
      ) : null}
      {world === "personal" && <RiskStrip risk={risk} capital={risk.capital} shown={capShown} setShown={setCapShown} hideMode={hideMode} atRisk={atRisk}
        today={ownUsdView ? ownToday : { net: shell.todayNet, count: shell.todayCount }} room={ownUsdView ? null : room} fresh={ownUsdView ? null : kiteFresh} rCap={ownUsdView ? null : pdisp.cap} onOpenDay={openDay} />}
      {isMobile ? null : (
        <div className="row" style={{ gap: 28 }}>
          {shell.resultRun && (
            // A fact about your last trades, said plainly and in a neutral colour: a run only once there is one (DB9)
            <div className="header-kpi" data-result-run={`${shell.resultRun.n}${shell.resultRun.win ? "W" : "L"}`}>
              <div className="k">{shell.resultRun.n > 1 ? "Last results" : "Last trade"}</div>
              <div className="v tnum">{shell.resultRun.n > 1 ? `${shell.resultRun.n} ${shell.resultRun.win ? "wins" : "losses"} in a row` : shell.resultRun.win ? "A win" : "A loss"}</div>
            </div>
          )}
          {world === "prop" ? (
            <div className="header-kpi">
              <div className="k">Today · {view.id === PROP ? "prop" : view.label}{propShell.todayCount ? ` · ${propShell.todayCount} closed` : ""}</div>
              <div className="v tnum" style={{ color: tone(propShell.today) }}>{propShell.todayCount ? amt(propShell.today, propDisp, { signed: true }) : "—"}</div>
            </div>
          ) : null /* Personal: today is on the strip under the header (#77) */}
          {/* Prop amounts are all in $: the switch says so, as a member's always has (DB10). Here, not the sidebar, so the
              sidebar fits a laptop screen (ST2) */}
          <Segmented label="Show amounts as" className="header-amounts" options={propOnly || world === "prop" ? DISPLAY_MODES.map(([k, l]) => [k, k === "numbers" ? "$" : l]) : DISPLAY_MODES} value={hideMode} onChange={setHideMode} />
          <Bell count={bellItems.length} onOpen={() => setModal("notifications")} />
        </div>
      )}
    </header>
  );
}
