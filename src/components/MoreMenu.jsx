import { Icon, Modal } from "../ui/kit.jsx";

// More (#84): what sits outside the main tabs. Offline lives here, not in Personal's chips; Tools and Data join it when
// the new layout lands (phase 4). On a phone it's the header's ⋯ button; on a computer the same items sit in the rail.
// items: [{ id, label, icon, sub?, current?, onPick }]
export function MoreMenu({ items, onClose }) {
  return (
    <Modal title="More" onClose={onClose} width={420}>
      <div className="more-list" data-more-menu>
        {items.map(it => (
          <button key={it.id} type="button" className="nav-item more-item" data-more={it.id} aria-current={it.current ? "true" : undefined}
            onClick={() => { onClose(); it.onPick(); }}>
            <Icon name={it.icon} />
            <span className="more-text">{it.label}{it.sub && <span className="nav-sub">{it.sub}</span>}</span>
            <Icon name="chevR" size={16} style={{ marginLeft: "auto", opacity: 0.5 }} />
          </button>
        ))}
      </div>
    </Modal>
  );
}
