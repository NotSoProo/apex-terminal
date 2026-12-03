import { useMemo, useCallback } from "react";
import { WHOSE_KEY } from "../lib/cloud.js";
import { STUDENT } from "../lib/edition.js";
import { hiddenAccountIds, PERSONAL, PROP, setMemberApp } from "../lib/accounts.js";
import { store } from "../lib/storage.js";
import { usePersisted } from "../ui/hooks.js";

// Personal or Prop, the account each is on, and who the app is for (from App.jsx, #84 3a)
export function useWorld({ settings }) {
  // Two worlds: Personal (your own money, ₹) and Prop (the firms' money, $). Each remembers the account you were
  // looking at; the dashboard, the journal, the calculator and the import screen all follow the world you're in.
  const [cloudInfo, setCloudInfo] = usePersisted("nsf_cloud_info", null); // { usage: { writes30, allowance, slow, stopped }, role, member, members }
  const [worldRaw, setWorld] = usePersisted("nsf_world", "personal");
  // NSF² Learn (lib/edition.js) is Prop only for everyone on it, its admin too. In your app, a device that was a member's
  // before the students moved to NSF² Learn (#84) stays Prop only, with a note saying where to go (Members.jsx MovedNotice)
  const movedMember = !STUDENT && (cloudInfo?.role === "member" || String(store.get(WHOSE_KEY, "") || "").startsWith("member:"));
  const propOnly = STUDENT || movedMember;
  setMemberApp(propOnly); // before anything lists accounts: your built-in prop firms aren't a member's (lib/accounts.js)
  const world = propOnly || worldRaw === "prop" ? "prop" : "personal";
  const [views, setViews] = usePersisted("nsf_views", { personal: PERSONAL, prop: PROP });
  // Exness while it's archived (#84, lib/accounts.js hiddenAccountIds): its trades are kept but nothing on screen sees
  // them, and a view left on it opens the world's overview instead. Keyed on the ids, not settings, so other settings
  // changes don't rebuild every trade list. Prop-only apps (NSF² Learn, members) have no Restore, so nothing is hidden.
  const hiddenKey = propOnly ? "" : hiddenAccountIds(settings).join(",");
  const hidden = useMemo(() => new Set(hiddenKey ? hiddenKey.split(",") : []), [hiddenKey]);
  const savedView = views?.[world];
  const account = savedView && !hidden.has(savedView) ? savedView : (world === "prop" ? PROP : PERSONAL);
  const setAccount = useCallback((id) => setViews(v => ({ ...(v && typeof v === "object" ? v : {}), [world]: id })), [world, setViews]);
  return { cloudInfo, setCloudInfo, movedMember, propOnly, world, setWorld, views, setViews, hidden, account, setAccount };
}
