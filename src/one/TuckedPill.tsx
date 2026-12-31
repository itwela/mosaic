// Mosaic tucked into the corner: its name, and a light with a number for each thing going on.
import { useChats } from "../ai/chats.ts";
import { chatLight, count, lightWords } from "../ai/light.ts";
import Icon from "../components/Icon";
import { TabMeta } from "../lib/agents";
import { Mark } from "./bits";

export default function TuckedPill({ tabMeta, onBack }: { tabMeta: Record<string, TabMeta>; onBack: () => void }) {
  const n = count([...Object.values(tabMeta).map((m) => m.light), ...useChats().map(chatLight)]), red = n.needs + n.failed;
  return <button className="tucked-pill" data-pane-status={red ? "attention" : n.busy ? "running" : "idle"} onClick={onBack} title={["Bring Mosaic back (⌘⇧S)", ...lightWords(n)].join(". ")}>
    <Mark /><span className="tucked-name">mosaic</span>
    {([["needs", red], ["done", n.done], ["busy", n.busy]] as const).map(([s, x]) => x > 0 && <span key={s} className="tucked-count"><i className="led" data-s={s} />{x}</span>)}
    <Icon name="restore" size={16} />
  </button>;
}
