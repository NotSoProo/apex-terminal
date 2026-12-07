import { ToolTiles } from "../components/MoreMenu.jsx";

// Tools (#84 4a): the calculators, one tap each. On a phone they sit in More; on a computer in the rail.
export function ToolsPage({ propOnly, onTool }) {
  return (
    <section className="tools-box" aria-label="Tools" style={{ maxWidth: 520 }} data-tools-page>
      <p className="more-s">Size a trade on your capital (Calculator), an options position (Options), or a prop account (Prop).</p>
      <ToolTiles propOnly={propOnly} onTool={onTool} />
    </section>
  );
}
