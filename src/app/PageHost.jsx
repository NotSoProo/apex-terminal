import { AccountBar } from "../components/AccountBar.jsx";
import { BiasReminder, ReviewBar } from "../components/Notify.jsx";
import { today, fmtClock } from "../lib/dates.js";
import { MovedNotice } from "../components/Members.jsx";
import { Calculator } from "../pages/Calculator.jsx";
import { PropCalc } from "../pages/PropCalc.jsx";
import { Dashboard } from "../pages/Dashboard.jsx";
import { Import } from "../pages/Import.jsx";
import { Journal } from "../pages/Trades.jsx";
import { Btn, Alert } from "../ui/kit.jsx";
import { C, cx } from "../ui/theme.js";
import { InsightsHead, ReviewPage } from "../pages/Review.jsx";
import { kiteBookActionsOf } from "./kiteBookActions.js";
import { InvestPage } from "../pages/Invest.jsx";
import { InvestMorePage } from "../pages/InvestMore.jsx";
import { INVEST_SUBS } from "./routes.js";
import { BookPage } from "../pages/Book.jsx";
import { PropDash, PropPage } from "../pages/PropPage.jsx";
import { allProp, isBookPage, isLearnToday, isTodayPage } from "./tabs.js";
import { StrategyPool } from "../components/StrategyPool.jsx";
import { TodayPage } from "../pages/TodayPage.jsx";
import { store } from "../lib/storage.js";
import { ToolsPage } from "../pages/Tools.jsx";

// The page in view, with the notes above it: storage, sync, Kite login, the review bar (from App.jsx, #84 3a)
export function PageHost({ a }) {
  const { settings, setSettings, fills, ignored, trades, setTrades, hideMode, kiteLive, saveFailed, degraded, exportData,  importMt5, importPaste, propActions, cloud, conflict, resolveConflict, view, tview, capital, propStates, viewTrades, viewCapital, pledgedToday, disp, pdisp, udisp, usdCapOf, shell, propDisp, kiteBusy, setKiteSnooze, applyKiteFills, kiteLogin, kiteSync, mtfBuys, page, setQuickAdd, dashAt, dashStart, go, openSettingsAt, journalPreset, journalReviewing, setJournalReviewing, openReview, openAccounts, onNeed, reviewing, reviewSince, biasDue, missed, kiteQuestions, needs, otherReview, reviewItem, kiteToday, barShown, offBar, skipReview, turnOffReview, notify, reflag, editTrade, plans, deleteTrade, importTradebook, answerKite, settleKitePosition, foldLogged, twins, closeManualTrade, setStop, setDelta, movedMember, world, views, setAccount, isMobile, propOnly, openTool, calcAt } = a;
  // The reminders: the day's review and the bias still to set. On Today they're rows in Do now; on a book's page or the
  // dashboard a slim line each at the top (Review's Day has its own Review button beside the queue: DB1)
  const onToday = isTodayPage(a);
  const reviewBar = reviewing && !(page === "trades" && journalReviewing) && page !== "review"
    ? <ReviewBar compact={onToday} here={reviewItem} other={otherReview} world={world} onReview={(w) => onNeed({ kind: "review", world: w, since: reviewSince })} onSkip={skipReview} onTurnOff={turnOffReview} /> : null;
  const biasBar = page === "dashboard" && !isLearnToday(a) && biasDue ? <BiasReminder compact={onToday} due={biasDue} onOpen={() => go("review")} /> : null;
  return (
    <main id="main" tabIndex={-1} className={cx("content", page === "import" && "narrow")}>
      <div key={page} className="page-enter">
      {movedMember && <div style={{ marginBottom: 16 }}><MovedNotice onExport={() => exportData()} /></div>}
      {degraded && (
        <Alert color={C.red} role="alert" style={{ marginBottom: 16 }}>
          <b>This device couldn't open its saved trades.</b> Nothing has been changed or synced. Reload to try again; if it keeps happening, restart the browser.
          <div className="row" style={{ gap: 8, marginTop: 10 }}><Btn size="sm" variant="accent" icon="refresh" onClick={() => window.location.reload()}>Reload</Btn></div>
        </Alert>
      )}
      {saveFailed && !degraded && (
        <Alert color={C.red} role="alert" style={{ marginBottom: 16 }}>
          <b>This device couldn't save your latest changes.</b> Its storage is full or blocked{cloud.enabled ? ", but they're still going to your cloud copy" : ""}. Export a backup now to be safe.
          <div className="row" style={{ gap: 8, marginTop: 10 }}><Btn size="sm" variant="accent" icon="download" onClick={() => exportData()}>Export backup</Btn></div>
        </Alert>
      )}
      {conflict && (
        <Alert color={C.red} icon="cloud" role="alert" style={{ marginBottom: 16 }}>
          <b>This device and the cloud both changed.</b> The cloud copy was updated{conflict.updatedAt ? ` at ${fmtClock(Date.parse(conflict.updatedAt))}` : ""} with {conflict.data?.trades?.length ?? 0} trades; this device has {trades.length}. Pick which one to keep — the other is overwritten.
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <Btn size="sm" variant="accent" onClick={() => resolveConflict("cloud")}>Use cloud version</Btn>
            <Btn size="sm" variant="ghost" onClick={() => resolveConflict("device")}>Keep this device's</Btn>
          </div>
        </Alert>
      )}
      {kiteToday && !(isBookPage(a) && view.id === "Kite") && !isTodayPage(a) && (
        <Alert color={C.accent} icon="refresh" style={{ marginBottom: 16 }}>
          <b>Log in to Zerodha to sync today.</b> One login keeps Kite syncing by itself on all your devices until 6 AM tomorrow.
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            <Btn size="sm" variant="primary" onClick={kiteLogin}>Log in to Zerodha</Btn>
            <Btn size="sm" variant="quiet" onClick={() => setKiteSnooze(today())}>Not today</Btn>
          </div>
        </Alert>
      )}
      {/* Review's Day has its own Review button beside the queue (DB1: one call to action) */}
      {/* the reminders: on Today they sit in Do now, one row each; elsewhere a slim line at the top */}
      {!isTodayPage(a) && reviewBar}
      {page === "trades" && <AccountBar account={view.id} setAccount={setAccount} settings={settings} world={world} />}
      {/* NSF² Learn's Trades (#84 4g): their dashboard, then the journal */}
      {page === "trades" && propOnly && <div className="bk" style={{ marginBottom: 22 }} data-learn-dash><PropDash a={a} /></div>}
      {!isTodayPage(a) && biasBar}
      {page === "dashboard" && isBookPage(a) && (world === "prop" ? <PropPage a={a} /> : <BookPage a={a} />)}
      {isLearnToday(a) && <PropPage a={a} learnToday />}
      {page === "insights" && isBookPage(a) && <InsightsHead a={a} />}
      {/* The strategy pool (#84 phase 7): Prop's All insights, both apps */}
      {page === "insights" && isBookPage(a) && world === "prop" && allProp(a) && <StrategyPool trades={trades} settings={settings} cloud={cloud} />}
      {page === "insights" && isBookPage(a) && <Dashboard insights key={"i" + view.id} startPeriod={store.get("nsf_book_period", "month")} kiteLive={view.id === "All" || view.id === "Kite" ? kiteLive : null} trades={viewTrades} allTrades={tview} settings={settings} setSettings={setSettings} disp={disp} view={view} capital={viewCapital} allCapital={capital} setAccount={setAccount} plans={plans} missed={missed} twins={twins} mtfBuys={mtfBuys} onNeed={onNeed} go={go} onAdd={() => setQuickAdd({ prefill: null })} openAccounts={openAccounts} propStates={propStates} propActions={propActions} />}
      {isTodayPage(a) && <TodayPage a={a} reminders={reviewBar || biasBar ? <>{reviewBar}{biasBar}</> : null} reminderCount={(reviewBar ? 1 : 0) + (biasBar ? 1 : 0)} />}
      {(page === "dashboard" || page === "insights") && !isBookPage(a) && !isTodayPage(a) && !isLearnToday(a) && <Dashboard key={dashAt} startPeriod={dashStart} kiteLive={view.id === "All" || view.id === "Kite" ? kiteLive : null} onKiteSync={cloud.enabled ? kiteSync : null} kiteBusy={kiteBusy} trades={viewTrades} allTrades={tview} settings={settings} setSettings={setSettings} disp={disp} view={view} capital={viewCapital} allCapital={capital} setAccount={setAccount} needs={offBar(needs)} reviewBar={barShown} plans={plans} onCloseManual={closeManualTrade} onEditManual={editTrade} onSettle={settleKitePosition} missed={missed} kiteQuestions={world === "prop" ? [] : kiteQuestions} onAnswerKite={answerKite} onSetStop={setStop} onSetDelta={setDelta} exposureLive={world === "prop" ? null : kiteLive} twins={twins.filter(p => !p.sure)} onFoldLogged={(p) => foldLogged([p])} onDeleteTrade={deleteTrade} mtfBuys={mtfBuys} onNeed={onNeed} go={go} onAdd={() => setQuickAdd({ prefill: null })} openAccounts={openAccounts} propStates={propStates} propActions={propActions} />}
      {page === "trades" && <Journal key={journalPreset?.at || "j"} preset={journalPreset} trades={tview} view={view} capital={capital} setTrades={setTrades} reflag={reflag} settings={settings} setSettings={setSettings} disp={disp} udisp={udisp} plans={plans} onDelete={deleteTrade} onEdit={editTrade} onAdd={() => setQuickAdd({ prefill: null })} onBias={() => go("review")} go={go}
        onReviewMode={(ids, o) => openReview(world, ids, o)} onReviewFilter={setJournalReviewing} />}
      {page === "import" && <Import world={world} settings={settings} onImportMt5={importMt5} onImportPaste={importPaste} currentAccount={views?.prop} disp={propDisp} capOf={usdCapOf} kite={{ live: kiteLive, busy: kiteBusy, sync: kiteSync, cloudOn: cloud.enabled }} openSettings={(section) => openSettingsAt(section)} trades={trades} fills={fills} ignored={ignored} onImportFills={applyKiteFills} onImportBook={importTradebook} notify={notify} missed={missed} openMonthClose={() => a.openReviewTab("month")}
        book={world === "personal" ? kiteBookActionsOf(a) : null} />}
      {page === "review" && <ReviewPage a={a} />}
      {page === "calculator" && world === "prop" && <PropCalc settings={settings} propStates={propStates} trades={tview} disp={propDisp} isMobile={isMobile} onLogTrade={(pf) => setQuickAdd({ prefill: pf })} openAccounts={openAccounts} go={go} viewIds={view.world === "prop" ? view.accounts.map(a => a.id) : []} />}
      {page === "invest" && (INVEST_SUBS.includes(a.investAt)
        ? <InvestMorePage key={a.investAt} at={a.investAt} settings={settings} kiteLive={kiteLive} mtfBuys={mtfBuys} fills={fills} trades={trades} ignored={ignored} disp={pdisp} hidden={hideMode === "hidden"} />
        : <InvestPage settings={settings} setSettings={setSettings} kiteLive={kiteLive} mtfBuys={mtfBuys} fills={fills} trades={trades} ignored={ignored} importTradebook={importTradebook} disp={pdisp} hidden={hideMode === "hidden"}
          bring={a.investBring} setBring={a.setInvestBring} openInvest={a.openInvest} openSettings={() => openSettingsAt("investments")} />)}
      {page === "tools" && <ToolsPage propOnly={propOnly} onTool={openTool} />}
      {page === "calculator" && world !== "prop" && <Calculator key={calcAt} calcTab={a.calcTab} setCalcTab={a.setCalcTab} settings={settings} setSettings={setSettings} trades={tview} disp={pdisp} capital={capital} pledged={pledgedToday} isMobile={isMobile} ddScale={shell.ddScale} onLogTrade={(pf) => setQuickAdd({ prefill: pf })} openAccounts={openAccounts} onSetStop={setStop} />}
      </div>
    </main>
  );
}
