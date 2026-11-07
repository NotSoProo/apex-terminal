import { Component } from "react";
import { BIG_KEYS, loadBig, store } from "../lib/storage.js";

// If anything ever throws while drawing the app, show a way out instead of a blank screen:
// your data is still on this device, so offer it as a backup file and a reload. It's always this device's own journal,
// even while a member's is on screen: their settings and reviews never go into your file.
const downloadBackup = async () => {
  let big = {};
  try { big = await loadBig(); } catch { /* fall through with what localStorage has */ }
  const pick = (k) => big[k] ?? store.own(k, []);
  const data = {
    trades: pick(BIG_KEYS[0]), fills: pick(BIG_KEYS[1]), ignored: pick(BIG_KEYS[2]),
    settings: store.own("nsf_settings", {}), reviews: store.own("nsf_reviews", {}), kiteLive: store.own("nsf_kite_live", null),
    exportedAt: new Date().toISOString(), version: 40, note: "Saved from the recovery screen",
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a"); a.href = url; a.download = `nsf-backup-recovery-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error("NSF² crashed:", error, info?.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main className="crash" role="alert">
        <h1>Something broke on this screen</h1>
        <p>Your trades are safe on this device{store.own("nsf_cloud", {})?.enabled ? " and in your cloud copy" : ""}. Download a backup, then reload. If it happens again, send the error below.</p>
        <div className="crash-actions">
          <button type="button" className="nsf-btn v-primary s-lg" onClick={downloadBackup}>Download a backup</button>
          <button type="button" className="nsf-btn v-default s-lg" onClick={() => window.location.reload()}>Reload</button>
        </div>
        <details><summary>Error details</summary><pre>{String(this.state.error?.stack || this.state.error)}</pre></details>
      </main>
    );
  }
}
