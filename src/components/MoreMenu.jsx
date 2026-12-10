import { SYNC_LABELS } from "../lib/cloud.js";
import { LEARN_URL } from "../lib/edition.js";
import { fmtClock } from "../lib/dates.js";
import { Icon, Modal } from "../ui/kit.jsx";
import { syncColor } from "../ui/theme.js";

// More (#84 4a): what sits outside the five tabs. On a phone it's the header's ⋯; on a computer the same rows sit in
// the rail. Offline, the tools (Calculator, Options, Prop), Students (NSF² Learn), Data, Accounts and Settings. NSF²
// Learn (4g) has it in the header on a computer too: the Prop calculator, Data, its accounts, Settings and sync.
export function ToolTiles({ propOnly, onTool, onClose = () => {} }) {
  const tiles = propOnly ? [["prop", "Prop", "bank", "silver"]]
    : [["calculator", "Calculator", "calc", "gold"], ["options", "Options", "options", "gold"], ["prop", "Prop", "bank", "silver"]];
  return (
    <div className="tool-grid">
      {tiles.map(([id, label, icon, tone]) => (
        <button key={id} type="button" className="tool-tile" data-tool={id} onClick={() => { onClose(); onTool(id); }}>
          <span className={tone} style={{ display: "flex" }}><Icon name={icon} size={22} /></span>{label}
        </button>
      ))}
    </div>
  );
}

const Row = ({ id, icon, tone, title, sub, onPick, href, onClose }) => {
  const body = <>
    <span className={`more-ic ${tone || ""}`}><Icon name={icon} /></span>
    <span style={{ flex: 1, minWidth: 0 }}><span className="more-t" style={{ display: "block" }}>{title}</span>{sub && <span className="more-s" style={{ display: "block" }}>{sub}</span>}</span>
    <Icon name="chevR" size={18} style={{ flex: "none", color: "var(--text-3)" }} />
  </>;
  return href
    ? <a className="more-row" href={href} target="_blank" rel="noopener noreferrer" data-more={id} onClick={onClose}>{body}</a>
    : <button type="button" className="more-row" data-more={id} onClick={() => { onClose(); onPick(); }}>{body}</button>;
};

export function MoreMenu({ a, onClose }) {
  const { propOnly, offlineOn, openOffline, openTool, openTab, openAccounts, setModal, sync, cloud, offlineOpen = 0 } = a;
  return (
    <Modal title="More" onClose={onClose} width={420}>
      <div className="stack" style={{ gap: 12 }} data-more-menu>
        {offlineOn && (
          <div className="more-rows">
            <Row id="offline" icon="ledger" tone="gold" title={<span className="gold">Offline</span>} sub={offlineOpen ? `${offlineOpen} open` : "Its trades, capital and risk"} onPick={openOffline} onClose={onClose} />
          </div>
        )}
        <section className="tools-box" aria-label="Tools">
          <p className="more-s">Tools</p>
          <ToolTiles propOnly={propOnly} onTool={openTool} onClose={onClose} />
        </section>
        <div className="more-rows">
          {!propOnly && <Row id="students" icon="students" tone="silver" title="Students" sub="Their journals live in NSF² Learn" href={LEARN_URL} onClose={onClose} />}
          <Row id="data" icon="data" title="Data" sub="Imports, statements and backups" onPick={() => openTab("data")} onClose={onClose} />
        </div>
        <div className="more-rows">
          <Row id="accounts" icon="layers" title={propOnly ? "Accounts" : "Accounts & capital"} sub={propOnly ? "Your prop accounts, fees and payouts" : "Capital, deposits, prop accounts, payouts"} onPick={() => openAccounts()} onClose={onClose} />
          <Row id="settings" icon="sliders" title="Settings" sub={propOnly ? "Prop accounts, trades a day, review, sync" : "Risk rules, Kite, cloud sync"} onPick={() => setModal("settings")} onClose={onClose} />
        </div>
        <p className="more-s" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
          <span className="rail-pip" style={{ background: syncColor(sync.state) }} aria-hidden="true" />
          {SYNC_LABELS[sync.state]}{sync.state === "ok" && cloud.syncedAt ? <span className="tnum">{fmtClock(cloud.syncedAt)}</span> : null}
        </p>
      </div>
    </Modal>
  );
}
