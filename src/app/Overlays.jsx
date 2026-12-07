import { AccountsModal } from "../components/Accounts.jsx";
import { PlanEditor } from "../components/Plans.jsx";
import { QuickAdd } from "../components/QuickAdd.jsx";
import { MonthlyReviewModal, WeeklyReviewModal } from "../components/Reviews.jsx";
import { NotificationsModal } from "../components/Notify.jsx";
import { SettingsModal } from "../components/Settings.jsx";
import { STUDENT } from "../lib/edition.js";
import { accountById } from "../lib/accounts.js";
import { dayBaseOf, ledgerOf } from "../lib/capital.js";
import { weekBaseOf } from "../lib/figures.js";
import { today, weekStart } from "../lib/dates.js";
import { reflagAll } from "../lib/flags.js";
import { CapitalSheet } from "../components/KiteBook.jsx";
import { linkPlan } from "../lib/plans.js";
import { store } from "../lib/storage.js";
import { MoreMenu } from "../components/MoreMenu.jsx";
import { Icon, Btn, IconBtn } from "../ui/kit.jsx";
import { ReviewMode } from "../components/ReviewMode.jsx";
import { KeysModal } from "../components/Keys.jsx";

// What opens on top: quick add, review mode, every sheet, the new-version bar and the message at the bottom (from App.jsx, #84 3a)
export function Overlays({ a }) {
  const { settings, setSettings, fills, ignored, trades, setTrades, reviews, setReviews, hideMode, setHideMode, kiteLive, exportData, sortLedger, capSug, setCapFromSheet, propActions, cloudCtl, capShown, setCapShown, tview, capital, pdisp, tradeDisp, risk, mtfBuys, modal, setModal, quickAdd, closeQuickAdd, go, moreItems, settingsAt, setSettingsAt, reviewMode, setReviewMode, accFocus, setAccFocus, openAccounts, onNeed, kiteBookOn, capSheet, setCapSheet, openCapital, bellItems, toast, setToast, notify, reflag, settingsRef, setPlanEditing, restoreDeletedKite, clearKite, clearAll, backup, updateTrade, updateTradeAndReflag, editingPlan, savePlanEdit, cloudInfo, world, isMobile, update } = a;
  return (
    <>
      {quickAdd && <QuickAdd key={quickAdd.editing?.id || "new"} world={world} trades={trades} settings={settings} prefill={quickAdd.prefill} editing={quickAdd.editing} fromPlan={!!quickAdd.planId} isMobile={isMobile} onClose={closeQuickAdd} onImport={() => { closeQuickAdd(); go("import"); }} onSave={(t) => {
        if (quickAdd.editing) reflag(prev => prev.map(x => x.id === t.id ? { ...x, ...t } : x));
        else if (quickAdd.planId) reflag(prev => linkPlan([t, ...prev], quickAdd.planId, t.id));
        else reflag(prev => [t, ...prev]);
        closeQuickAdd();
        notify(quickAdd.editing ? `${t.stockName} updated` : t.status === "Open" ? `${t.stockName} saved as open` : `${t.stockName} saved`);
      }} />}
      {reviewMode && <ReviewMode ids={reviewMode.ids} start={reviewMode.start} trades={tview} settings={settings} setSettings={setSettings} capital={capital} dispOf={tradeDisp} update={updateTrade} updateAndReflag={updateTradeAndReflag}
        onClose={() => setReviewMode(null)} onWeekly={reviewMode.world === "prop" ? null : () => { setReviewMode(null); setModal("weekly"); }} />}
      {modal === "keys" && <KeysModal onClose={() => setModal(null)} />}
      {capSheet && <CapitalSheet sug={capSug} title={capSheet.title} eyebrow="Kite" onSet={setCapFromSheet} onClose={() => setCapSheet(null)} hidden={hideMode === "hidden"} />}
      {modal === "settings" && <SettingsModal at={settingsAt} member={STUDENT || cloudInfo?.role === "member"} capShown={capShown} setCapShown={setCapShown} cloudCtl={cloudCtl} settings={settings} capitalNow={capital.now()} oneR={world === "personal" && risk.cur !== "$" ? { amount: risk.oneR, name: risk.name } : null} weekCapital={weekBaseOf(capital, weekStart())} dayCapital={dayBaseOf(capital, today())} onSave={(patch) => {
        if (!Object.keys(patch).length) return;
        setSettings(prev => ({ ...prev, ...patch }));
        // a new daily limit: the overtrading flags follow it now, not at the next load
        if ("maxTradesDay" in patch || "propMaxTradesDay" in patch) setTrades(prev => reflagAll(prev, { ...settingsRef.current, ...patch }));
        notify("Settings saved");
      }} hideMode={hideMode} setHideMode={setHideMode} onClose={() => { setModal(null); setSettingsAt(null); }} onExport={() => exportData()} backup={backup} notify={notify} openAccounts={openAccounts}
        data={{ trades, fills, ignored, onImport: () => { setModal(null); setSettingsAt(null); go("import"); }, onReflag: () => { reflag(trades); notify("Behaviour flags re-analysed"); }, onRestore: restoreDeletedKite, onClearKite: clearKite, onClearAll: clearAll }} />}
      {modal === "accounts" && <AccountsModal focus={accFocus} world={world} settings={settings} trades={tview} capital={capital} kiteLive={kiteLive} mtfBuys={mtfBuys} propActions={propActions}
        kiteBook={kiteBookOn || ledgerOf(settings).some(e => e.type === "capital-set") ? { onSort: sortLedger, onRecalculate: () => openCapital("now"), hidden: hideMode === "hidden" } : null} onChange={(fn) => setSettings(prev => fn(prev))} onClose={() => { setModal(null); setAccFocus(null); }} notify={notify} />}
      {editingPlan && <PlanEditor key={editingPlan.id} plan={editingPlan} account={accountById(settings, editingPlan.platform)} onSave={savePlanEdit} onClose={() => setPlanEditing(null)} />}
      {modal === "monthly" && <MonthlyReviewModal trades={tview} settings={settings} disp={pdisp} capital={capital} reviews={reviews} onSave={(key, form) => { setReviews(r => ({ ...r, [key]: { ...form, completedAt: new Date().toISOString() } })); notify("Monthly review saved"); }} onClose={() => { setSettings(s => ({ ...s, reviewShownDate: today() })); setModal(null); }} />}
      {modal === "more" && <MoreMenu items={moreItems} onClose={() => setModal(null)} />}
      {modal === "notifications" && <NotificationsModal items={bellItems} onAction={onNeed} onClose={() => setModal(null)} onOpen={(m) => setModal(m)} />}
      {modal === "weekly" && <WeeklyReviewModal trades={tview} settings={settings} setSettings={setSettings} disp={pdisp} capital={capital} reviews={reviews} onSave={(key, form) => { setReviews(r => ({ ...r, [key]: { ...form, completedAt: new Date().toISOString() } })); notify("Weekly review saved"); }} onClose={() => { store.set("nsf_weekly_snooze", today()); setModal(null); }} onOpenTrades={() => { setModal(null); go("trades"); }} />}
      {update.ready && (
        <div className="update-bar" role="status" data-update>
          <span>A new version is ready</span>
          <Btn size="sm" variant="primary" onClick={() => window.location.reload()}>Reload</Btn>
          <IconBtn icon="x" label="Later" className="sm" onClick={update.later} />
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">{toast?.msg || ""}</div>
      {toast && (
        <div className="toast" key={toast.key}>
          <Icon name="check" size={17} /><span>{toast.msg}</span>
          {toast.action ? <Btn size="sm" variant="accent" onClick={() => { toast.action.fn(); setToast(null); }}>{toast.action.label}</Btn> : <span style={{ width: 6 }} />}
        </div>
      )}
    </>
  );
}
