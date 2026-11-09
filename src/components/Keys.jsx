import { Modal } from "../ui/kit.jsx";

// Every keyboard shortcut, by where it works (AX1). ? opens this from anywhere you're not typing.
const GROUPS = [
  ["Anywhere", [["N", "New trade"], ["?", "These shortcuts"]]],
  ["Trades", [["j / k", "Next / previous trade"], ["Enter", "Open or close it"], ["1–4", "Grade it A+ · A · B · C"], ["s", "Its next setup"], ["/", "Search"]]],
  ["Review mode", [["1–4", "Grade"], ["s", "Next setup"], ["y / n", "Clear draw on liquidity"], ["→ or Enter", "Next trade"], ["←", "Back"], ["Esc", "Close"]]],
];

/** A key or keys as you'd press them: <kbd>j</kbd> / <kbd>k</kbd> */
export function KeyCombo({ k }) {
  if (k === "/") return <kbd>/</kbd>;
  return k.split(" ").map((p, i) => p === "/" || p === "or" ? <span key={i} className="faint"> {p} </span> : <kbd key={i}>{p}</kbd>);
}

export function KeysModal({ onClose }) {
  return (
    <Modal title="Keyboard shortcuts" eyebrow="NSF²" onClose={onClose} width={520}>
      <div className="stack" style={{ gap: 18 }} data-keys>
        {GROUPS.map(([title, keys]) => (
          <section key={title}>
            <h3 className="sub-head" style={{ marginTop: 0 }}>{title}</h3>
            <dl className="keys-list">
              {keys.map(([k, what]) => <div key={k} className="between"><dt><KeyCombo k={k} /></dt><dd>{what}</dd></div>)}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
