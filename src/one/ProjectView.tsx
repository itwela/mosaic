// One project, as a cover over its photograph: what's happening at a glance,
// its terminals as small live screens, its files and links on a shelf, its chats.
import { ReactNode, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useChats } from "../ai/chats.ts";
import { EXT_COLORS, faviconUrl } from "../components/LauncherPanel";
import { terminalTail } from "../components/Terminal";
import { agentBadge, TabMeta } from "../lib/agents";
import { LaunchItem, Workspace } from "../types";
import { folderName, G, note, Switch, turn } from "./bits";
import { ChatRow } from "./ChatView";
import Composer, { AccessPicker, ChromePicker, AiPicker, FolderPicker } from "./Composer";
import { goTo, habits, past, projects, setProject, usePast, usualFolder } from "./store";
import { begin } from "./starting";
import { IconPicker, ProjectFace, ProjectIcon } from "./ProjectIcon";

export function projectFolder(w: Workspace): string {
  const own = projects.get()[w.id]?.folder;
  if (own) return own;
  const n = new Map<string, number>();
  for (const p of w.panels) for (const t of p.tabs) if (t.cwd && t.cwd !== "~" && !/^\/Users\/[^/]+\/?$/.test(t.cwd)) n.set(t.cwd, (n.get(t.cwd) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? usualFolder(past.get());
}
export const ProjectSide = ({ id, side }: { id: string; side: "overview" | "panes" }) => <Switch label="Project side" className="proj-side" value={side} onChange={(s) => setProject(id, { side: s })} options={[{ id: "overview", name: "Overview" }, { id: "panes", name: "Terminals" }]} />;

const openItem = (l: LaunchItem) => (l.kind === "url" ? openUrl(/^\w+:/.test(l.path) ? l.path : `https://${l.path}`) : invoke("open_path", { path: l.path })).catch((e: unknown) => note(String(e)));

// A terminal as a small screen: its last few lines, live, and a light for what it's doing.
function Screen({ id, title, m, onOpen }: { id: string; title: string; m?: TabMeta; onOpen: () => void }) {
  const [lines, setLines] = useState<string[] | null>(() => terminalTail(id, 7));
  useEffect(() => { const t = setInterval(() => setLines(terminalTail(id, 7)), 1500); return () => clearInterval(t); }, [id]);
  const a = m?.agent ? agentBadge(m.agent) : null;
  const state = m?.status === "attention" ? "needs" : m?.status === "running" ? "busy" : m?.status === "ready" ? "done" : "quiet";
  const say = { needs: "Needs your answer", busy: "Working", done: "Finished", quiet: "Quiet" }[state];
  return <button className="screen" data-state={state} onClick={onOpen} aria-label={`${title}, ${say}. Open the terminals`}>
    <span className="screen-glass"><pre>{lines === null ? "Opens when you go to Terminals" : lines.length ? lines.join("\n") : " "}</pre></span>
    <span className="screen-foot"><span className="screen-mark">{a?.logo ? <img src={a.logo} alt="" /> : <G n="term" s={16} />}</span><b className="clip-text">{title}</b><i className="led" data-s={state} /><small>{say}</small></span>
  </button>;
}

function ShelfIcon({ l }: { l: LaunchItem }) {
  const [src, setSrc] = useState<string | null>(() => (l.kind === "url" ? faviconUrl(l.path) : null));
  const [bad, setBad] = useState(false);
  useEffect(() => { if (l.kind !== "url") invoke<string | null>("get_file_preview", { path: l.path }).then(setSrc).catch(() => setSrc(null)); }, [l.path, l.kind]);
  const file = l.path.split("/").pop() ?? "", ext = file.includes(".") ? file.split(".").pop()!.toLowerCase() : "";
  if (src && !src.startsWith("text:") && !bad) return <img src={src} alt="" onError={() => { if (l.kind === "url" && !src.includes("s2/favicons")) { try { setSrc(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(new URL(/^https?:\/\//i.test(l.path) ? l.path : `https://${l.path}`).hostname)}&sz=64`); } catch { setBad(true); } } else setBad(true); }} />;
  if (l.kind === "url") return <span className="shelf-glyph" style={{ background: "#3a6bc9" }}><G n="globe" s={22} /></span>;
  if (!ext || l.path.endsWith("/")) return <span className="shelf-glyph" style={{ background: "#5b6472" }}><G n="folder" s={22} /></span>;
  return <span className="shelf-glyph" style={{ background: EXT_COLORS[ext] ?? "#3d434d" }}>{ext.slice(0, 4).toUpperCase()}</span>;
}

export default function ProjectView({ w, i, side, tabMeta, onPanes }: { w: Workspace; i: number; side: ReactNode; tabMeta: Record<string, TabMeta>; onPanes: () => void }) {
  projects.use(); const old = usePast(), h = habits.use();
  const chats = useChats().filter((c) => c.meta.project === w.id), folder = projectFolder(w);
  const shells = w.panels.filter((p) => (p.type ?? "terminal") === "terminal").flatMap((p) => p.tabs.map((t) => ({ t, m: tabMeta[t.id] })));
  const boards = w.panels.filter((p) => p.type === "launcher" && p.launchItems?.length);
  const need = shells.filter((x) => x.m?.status === "attention").length + chats.filter((c) => c.asks.length).length;
  const busy = shells.filter((x) => x.m?.status === "running").length + chats.filter((c) => c.busy && !c.asks.length).length;
  const facts = [need ? `${need} ${need === 1 ? "needs" : "need"} you` : "", busy ? `${busy} working` : "", `${shells.length} ${shells.length === 1 ? "terminal" : "terminals"}`, chats.length ? `${chats.length} ${chats.length === 1 ? "chat" : "chats"}` : "", folderName(folder)].filter(Boolean);
  return <div className="page project">
    <header className="bar cover-bar" data-tauri-drag-region>{side}<IconPicker id={w.id} i={i} button={(on, t, icon) => <button className="cover-pic cover-icon-btn" aria-expanded={on} onClick={t} title={icon ? "Change the icon" : "Add an icon"} aria-label={icon ? "Change icon" : "Add icon"}><ProjectFace id={w.id} i={i} /><span>{icon ? "Change icon" : "Add icon"}</span></button>} /></header>
    <div className="page-scroll">
      <section className="cover" data-tauri-drag-region>
        <div className="cover-title"><ProjectIcon id={w.id} i={i} /><h1>{turn(w.name)}</h1></div>
        <p className="cover-facts">{facts.map((f, n) => <span key={f} data-needs={(n === 0 && need > 0) || undefined}>{f}</span>)}</p>
        <div className="cover-write"><Composer keep={`project-${w.id}`} autoFocus placeholder={`What's next for ${w.name}?`} onSend={({ text, files }) => void begin({ text, files, folder, project: w.id })}>
          <FolderPicker folder={folder} choices={[...new Set([...w.panels.flatMap((p) => p.tabs.map((t) => t.cwd ?? "")), ...old.map((p) => p.cwd)].filter(Boolean))]} onChange={(f) => setProject(w.id, { folder: f })} />
          <AccessPicker access={h.access} onChange={(access) => habits.set((x) => ({ ...x, access }))} />
          {h.ai === "claude" && <ChromePicker chrome={h.chrome} onChange={(chrome) => habits.set((x) => ({ ...x, chrome }))} />}
          <AiPicker ai={h.ai} models={h.models} depth={h.depth} onAi={(ai) => habits.set((x) => ({ ...x, ai }))} onModel={(a, m) => habits.set((x) => ({ ...x, models: { ...x.models, [a]: m } }))} onDepth={(depth) => habits.set((x) => ({ ...x, depth }))} />
        </Composer></div>
      </section>
      {shells.length > 0 && <section className="screens-wrap"><h2 className="wall-label">Terminals</h2><div className="screens">{shells.map(({ t, m }) => <Screen key={t.id} id={t.id} m={m} title={`${m?.agent ? agentBadge(m.agent)?.name ?? "Terminal" : "Terminal"}${t.title && !/^(shell|zsh|\$ shell)$/.test(t.title) ? `, ${t.title}` : ""}`} onOpen={onPanes} />)}</div></section>}
      {boards.length > 0 && <div className="shelves">{boards.map((b) => <section key={b.id} className="shelf-wrap"><h2 className="wall-label">{b.name || "Files and links"}</h2><div className="shelf">{b.launchItems!.map((l) => <button key={l.id} className="shelf-item" title={l.path} onClick={() => void openItem(l)}><span className="shelf-icon"><ShelfIcon l={l} /></span><span className="shelf-name">{l.name}</span></button>)}</div></section>)}</div>}
      {chats.length > 0 && <section className="tile project-chats"><header><h2>Chats</h2></header><div className="tile-rows">{chats.map((c) => <ChatRow key={c.meta.id} c={c} onOpen={() => goTo({ at: "chat", chat: c.meta.id })} />)}</div></section>}
      {!chats.length && !boards.length && !shells.length && <div className="nothing"><h2>Nothing here yet</h2><p>Chats you start here stay with this project. Add terminals, files and links from the Terminals side.</p><button className="btn" onClick={onPanes}><G n="term" s={18} />Open Terminals</button></div>}
    </div>
  </div>;
}
