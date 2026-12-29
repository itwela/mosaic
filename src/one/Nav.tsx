// Getting around: down the side of the one pane of glass, or along the bottom
// when the window is narrow.
import { useEffect, useRef, useState } from "react";
import { version } from "../../src-tauri/tauri.conf.json";
import { useChats } from "../ai/chats.ts";
import { TabMeta } from "../lib/agents";
import { setTheme, useTheme } from "../lib/theme";
import { useNarrow } from "../lib/useNarrow";
import { makeWorkspace } from "../store/workspaces";
import { Workspace } from "../types";
import { G, note, Pop, turn } from "./bits";
import { hueOf } from "./colours";
import { goTo, habits, isReady, left, loadLeft, Place, ready, setProject, spot } from "./store";
import { PROVIDERS, provider } from "../ai/providers.ts";
import { Dial, until } from "./Home";
import { teamNeeds } from "./team";
import { projectArt, useLooks } from "./photos";
import { projects as prefs } from "./store";
import { projectOf } from "./ProjectPicker";
import { IconChoices, ProjectFace, ProjectIcon, projectIcon } from "./ProjectIcon";

interface Props {
  workspaces: Workspace[]; tabMeta: Record<string, TabMeta>;
  onOpen: (id: string) => void; onAdd: (w: Workspace) => void; onRename: (id: string, name: string) => void; onDelete: (id: string) => void;
  onReorder: (next: Workspace[]) => void; onExport: (w: Workspace) => void; onImport: (f: File) => void; onFind: () => void; onTuck: () => void;
}
const MORE: [Place, string, string, string][] = [
  ["meetings", "Meetings", "mic", "Record a call and keep the notes"],
  ["activity", "Activity", "chart", "Words you've said and tokens used"], ["all", "Running", "grid", "Every terminal in one view"],
  ["fieldnotes", "Field notes", "list", "Client checklists"], ["commands", "Commands", "term", "Saved commands and task lists"],
  ["settings", "Settings", "gear", "Your AIs, text size, day and night"], ["help", "Help", "help", "How to do things here"],
];

export default function Nav(p: Props) {
  const bar = useNarrow("(max-width: 619px)");
  useEffect(() => { document.documentElement.dataset.nav = bar ? "bar" : "top"; }, [bar]);
  const here = spot.use(), at = here.at, chats = useChats(), needs = teamNeeds.use(), theme = useTheme();
  const wants = chats.filter((c) => c.asks.length || c.meta.unread).length, busy = chats.filter((c) => c.busy).length;
  const running = Object.values(p.tabMeta).filter((m) => m.status === "running" || m.status === "attention" || m.status === "terminal").length;
  // A chat lights up the project it belongs to, and Home only when it has none.
  const within = at === "project" ? here.project : at === "chat" ? projectOf(p.workspaces, chats.find((c) => c.meta.id === here.chat)?.meta.project)?.id : undefined;
  const file = useRef<HTMLInputElement>(null);
  const tabs = useRef<HTMLDivElement>(null);

  const item = (to: Place, name: string, icon: string, n = 0, needy = false) => <button className="nav-item" aria-current={at === to || (to === "home" && at === "chat" && !within) ? "page" : undefined} onClick={() => goTo({ at: to })}><G n={icon} /><span className="nav-name">{name}</span>{n > 0 && <i className="nav-n" data-needs={needy || undefined} aria-label={needy ? `${n} need you` : `${n} working`}>{n}</i>}</button>;
  const add = () => { const w = makeWorkspace(`Project ${p.workspaces.length + 1}`); setProject(w.id, { side: "overview" }); p.onAdd(w); };
  const projects = <Pop label="Projects" className="proj-sheet" width={900} button={(on, t) => <button className="nav-item" aria-expanded={on} aria-current={within ? "page" : undefined} onClick={t}><G n="panes" /><span className="nav-name">Projects</span><G n="down" s={16} className="nav-chev" /></button>}>{(close) => <Projects {...p} here={within} onOpen={(id) => { p.onOpen(id); close(); }} onNew={() => { close(); add(); }} onFile={() => file.current?.click()} />}</Pop>;
  const inMore = MORE.some((m) => m[0] === at) || at === "about" || (bar && at === "library");
  const more = <Pop label="More" align="end" className="more-sheet" width={380} button={(on, t) => <button className="nav-item" aria-expanded={on} aria-current={inMore ? "page" : undefined} onClick={t}><G n="more" /><span className="nav-name">{!bar && inMore ? MORE.find((m) => m[0] === at)?.[1] ?? "About" : "More"}</span>{!bar && <G n="down" s={16} className="nav-chev" />}</button>}>{(close) => <>
    {bar && <><button className="row" onClick={() => { close(); p.onFind(); }}><G n="search" /><span className="row-text"><b>Find anything</b></span></button><button className="row" aria-pressed={at === "library"} onClick={() => { close(); goTo({ at: "library" }); }}><G n="library" /><span className="row-text"><b>Library</b><small>Everything your AIs have made</small></span></button></>}
    {MORE.map(([to, name, icon, what]) => <button key={to} className="row" aria-pressed={at === to} onClick={() => { close(); goTo({ at: to }); }}><G n={icon} /><span className="row-text"><b>{name}</b><small>{to === "all" && running ? `${running} open now` : what}</small></span></button>)}
    <div className="pop-foot"><button className="row" onClick={() => { close(); p.onTuck(); }}><G n="tuck" /><span className="row-text"><b>Tuck into the corner</b><small>⌘⇧S brings it back</small></span></button><button className="row" onClick={() => { close(); goTo({ at: "about" }); }}><G n="file" /><span className="row-text"><b>About Mosaic</b><small>Version {version}</small></span></button></div>
  </>}</Pop>;
  const drops = <div className="nav-drops" aria-hidden="true"><b>Move it to</b>{p.workspaces.map((w, i) => <span key={w.id} data-workspace-id={w.id} data-glass={hueOf(i)} style={projectArt(w.id, i)}>{projectIcon(w.id) ? <ProjectIcon id={w.id} i={i} /> : <span className="proj-tile" />}<span className="nav-name">{w.name}</span></span>)}</div>;
  const importer = <input ref={file} type="file" hidden accept=".zip,.mosaic.zip,.json,.mosaic.json,application/zip,application/json" onChange={(e) => { const f = e.target.files?.[0]; if (f) p.onImport(f); e.target.value = ""; }} />;

  if (bar) return <nav className="one nav nav-bar" aria-label="Main">
    {item("home", "Home", "home", wants || busy, wants > 0)}{projects}{item("studio", "Studio", "studio")}{item("team", "Team", "team", needs.length, true)}{more}{drops}{importer}
  </nav>;
  // The side of the one pane of glass: where you can go, your projects, and how much each AI has left.
  return <nav className="one nav nav-rail" aria-label="Main">
    <div className="rail-top" data-tauri-drag-region>
      <button className="rail-icon" onClick={() => { goTo({ at: "settings" }); setTimeout(() => document.getElementById("prints")?.scrollIntoView({ behavior: "smooth", block: "start" }), 120); }} aria-label="Change the print" title="Change the print"><G n="blossom" s={18} /></button>
      <button className="rail-icon" onClick={() => setTheme(theme === "day" ? "night" : "day")} aria-label={theme === "day" ? "Switch to Night" : "Switch to Day"} title={theme === "day" ? "Night" : "Day"}><G n={theme === "day" ? "moon" : "sun"} s={18} /></button>
    </div>
    <button className="rail-new" onClick={() => { goTo({ at: "home" }); setTimeout(() => document.querySelector<HTMLTextAreaElement>(".hero textarea")?.focus(), 60); }}><G n="plus" s={19} /><span>Ask for something</span></button>
    <button className="nav-item rail-find" onClick={p.onFind} title="Find anything (⌘K)"><G n="search" /><span className="nav-name">Find</span><kbd>⌘K</kbd></button>
    <div className="rail-places" ref={tabs}>{item("home", "Home", "home", wants || busy, wants > 0)}{item("studio", "Studio", "studio")}{item("team", "Team", "team", needs.length, true)}{item("library", "Library", "library")}{more}</div>
    <RailProjects {...p} here={within} onNew={add} onFile={() => file.current?.click()} />
    <RailLeft />
    {drops}{importer}
  </nav>;
}

// Drag to put projects in order. Pointer-based, because drag and drop is unreliable inside the app's web view.
function useReorder(workspaces: Workspace[], onReorder: (next: Workspace[]) => void) {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const start = useRef<{ i: number; x: number; y: number; id: number } | null>(null), moved = useRef(false), box = useRef<HTMLDivElement>(null);
  const down = (i: number) => (e: React.PointerEvent) => { if (e.button === 0 && !(e.target as Element).closest("input, .proj-more")) { start.current = { i, x: e.clientX, y: e.clientY, id: e.pointerId }; moved.current = false; } };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    if (!moved.current && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 7) return;
    if (!moved.current) { moved.current = true; box.current?.setPointerCapture(s.id); }
    let to = s.i, best = Infinity;
    for (const r of box.current?.querySelectorAll<HTMLElement>("[data-i]") ?? []) { const b = r.getBoundingClientRect(), d = Math.hypot(e.clientX - (b.left + b.width / 2), e.clientY - (b.top + b.height / 2)); if (d < best) { best = d; to = Number(r.dataset.i); } }
    setDrag({ from: s.i, to });
  };
  const end = () => {
    if (moved.current && drag && drag.to !== drag.from) { const next = [...workspaces], [w] = next.splice(drag.from, 1); next.splice(drag.to, 0, w); onReorder(next); }
    start.current = null; setDrag(null);
    setTimeout(() => { moved.current = false; }, 0);
  };
  const marks = (i: number) => ({ "data-i": i, "data-from": drag?.from === i || undefined, "data-drop": drag && drag.to === i && drag.to !== drag.from ? (drag.to > drag.from ? "after" : "before") : undefined, onPointerDown: down(i) });
  return { moved, marks, list: { ref: box, "data-dragging": drag ? "" : undefined, onPointerMove: move, onPointerUp: end, onPointerCancel: end } };
}

// Everything you can do to a project: name it, give it an icon, save it, delete it.
function ProjectMenu({ w, i, only, onRename, onExport, onDelete }: { w: Workspace; i: number; only: boolean } & Pick<Props, "onRename" | "onExport" | "onDelete">) {
  const [at, setAt] = useState<"menu" | "name" | "icon">("menu"), [name, setName] = useState("");
  const save = (close: () => void) => { if (name.trim()) onRename(w.id, name.trim()); close(); };
  return <span className="proj-more"><Pop label={`${w.name} options`} width={at === "icon" ? 400 : 260} align="end" className={at === "icon" ? "icon-pop" : ""} button={(o, t) => <button aria-label={`${w.name} options`} aria-expanded={o} onClick={() => { setAt("menu"); t(); }}><G n="more" s={18} /></button>}>{(close) =>
    at === "icon" ? <IconChoices id={w.id} i={i} close={close} />
    : at === "name" ? <form className="icon-type" onSubmit={(e) => { e.preventDefault(); save(close); }}><input autoFocus aria-label="Project name" value={name} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={!name.trim()}>Save</button></form>
    : <>
      <button className="row" onClick={() => { setName(w.name); setAt("name"); }}><G n="edit" />Rename</button>
      <button className="row" onClick={() => setAt("icon")}><G n="star" />{projectIcon(w.id) ? "Change the icon" : "Add an icon"}</button>
      <button className="row" onClick={() => { close(); onExport(w); note("Saving a project file to Downloads"); }}><G n="out" />Save as a file</button>
      {!only && <button className="row row-danger" onClick={() => { close(); onDelete(w.id); }}><G n="trash" />Delete</button>}
    </>}</Pop></span>;
}

// The narrow window has no side, so its projects open as a sheet of cards.
function Projects({ workspaces, tabMeta, here, onOpen, onRename, onDelete, onReorder, onExport, onNew, onFile }: Props & { here?: string; onNew: () => void; onFile: () => void }) {
  const chats = useChats(); prefs.use(); useLooks();
  const { moved, marks, list } = useReorder(workspaces, onReorder);
  return <>
    <div className="pop-title">Projects<small>Drag to rearrange</small></div>
    <div className="projs" {...list}>
      {workspaces.map((w, i) => {
        const metas = w.panels.flatMap((x) => x.tabs.map((t) => tabMeta[t.id])), mine = chats.filter((c) => c.meta.project === w.id);
        const need = metas.filter((m) => m?.status === "attention").length + mine.filter((c) => c.asks.length).length, busy = metas.filter((m) => m?.status === "running").length + mine.filter((c) => c.busy && !c.asks.length).length;
        return <div key={w.id} className="proj-card" data-workspace-id={w.id} data-glass={hueOf(i)} style={projectArt(w.id, i)} data-on={here === w.id || undefined} {...marks(i)}>
          <button className="proj-go" aria-current={here === w.id ? "page" : undefined} onClick={() => { if (!moved.current) onOpen(w.id); }}><b><ProjectIcon id={w.id} i={i} />{turn(w.name)}</b><small>{need ? `${need} ${need === 1 ? "needs" : "need"} you` : busy ? `${busy} working` : `${w.panels.length} ${w.panels.length === 1 ? "pane" : "panes"}`}</small></button>
          <ProjectMenu w={w} i={i} only={workspaces.length < 2} onRename={onRename} onExport={onExport} onDelete={onDelete} />
        </div>;
      })}
      <button className="proj-new" onClick={onNew}><G n="plus" /><b>New project</b></button>
    </div>
    <div className="pop-foot"><button className="row" onClick={onFile}><G n="imp" /><span className="row-text"><b>Bring in a project file</b><small>One you saved from another computer</small></span></button></div>
  </>;
}

// Your projects down the side: open one, drag to reorder, right-click or use the dots for the rest.
function RailProjects({ workspaces, tabMeta, here, onOpen, onRename, onDelete, onReorder, onExport, onNew, onFile }: Props & { here?: string; onNew: () => void; onFile: () => void }) {
  const chats = useChats();
  const { moved, marks, list } = useReorder(workspaces, onReorder);
  // The one you're in is never scrolled out of sight.
  useEffect(() => { if (here) list.ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" }); }, [here]);
  return <section className="rail-projects" aria-label="Projects">
    <header><h2>Projects</h2><button className="rail-icon" onClick={onNew} aria-label="New project" title="New project"><G n="plus" s={17} /></button></header>
    <div className="rail-list" {...list}>{workspaces.map((w, i) => {
      const metas = w.panels.flatMap((x) => x.tabs.map((t) => tabMeta[t.id])), mine = chats.filter((c) => c.meta.project === w.id);
      const need = metas.filter((m) => m?.status === "attention").length + mine.filter((c) => c.asks.length).length, busy = metas.filter((m) => m?.status === "running").length + mine.filter((c) => c.busy && !c.asks.length).length;
      return <div key={w.id} className="rail-row" {...marks(i)} onContextMenu={(e) => { e.preventDefault(); const b = e.currentTarget.querySelector<HTMLElement>(".proj-more button"); if (b?.getAttribute("aria-expanded") !== "true") b?.click(); }}>
        <button className="rail-proj" data-workspace-id={w.id} aria-current={here === w.id ? "page" : undefined} onClick={() => { if (!moved.current) onOpen(w.id); }} title={w.name}>
          <ProjectFace id={w.id} i={i} /><span className="nav-name">{w.name}</span>
          {need > 0 ? <i className="nav-n" data-needs aria-label={`${need} need you`}>{need}</i> : busy > 0 ? <i className="led" data-s="busy" aria-label={`${busy} working`} /> : null}
        </button>
        <ProjectMenu w={w} i={i} only={workspaces.length < 2} onRename={onRename} onExport={onExport} onDelete={onDelete} />
      </div>;
    })}</div>
    <button className="rail-import" onClick={onFile} title="Bring in a project file you saved from another computer"><G n="imp" s={18} /><span className="nav-name">Bring in a project file</span></button>
  </section>;
}

// How much each AI has left, always in view. Pressing one makes it the one that answers.
function RailLeft() {
  const l = left.use(), list = ready.use(), h = habits.use();
  useEffect(() => { void loadLeft(); const t = setInterval(() => void loadLeft(), 5 * 60000); return () => clearInterval(t); }, []);
  return <section className="rail-left" aria-label="How much each AI has left"><div className="rail-left-head"><h2>Left to use</h2><span className="limit-key" aria-hidden="true"><i data-k="week" />Week<i data-k="hour" />5 hr</span></div><div className="rail-dials">{PROVIDERS.map((p) => {
    const x = l[p.id], on = isReady(list, p.id), cash = x?.note?.match(/^(\$[\d.]+)/)?.[1], ws = x?.windows ?? [];
    const five = ws.find((w) => w.name === "5-hour"), week = ws.filter((w) => w.name !== "5-hour").sort((a, b) => a.left - b.left)[0];
    const tight = [five, week].filter(Boolean).sort((a, b) => a!.left - b!.left)[0], low = !!tight && tight.left < 15;
    const say = !on ? "Not set up" : cash ? cash : tight ? `${tight.left}%` : "Ready";
    const long = !on ? `${p.name} isn't set up yet. Press to set it up.` : cash ? `${p.name}: ${cash} credit` : tight ? `${p.name}: ${ws.map((w) => `${w.left}% of the ${w.name.toLowerCase()} left`).join(", ")}${tight.left < 100 && until(tight.resets) ? `. Fills up ${until(tight.resets)}` : ""}` : `${p.name} is ready`;
    return <button key={p.id} className="rail-dial" data-glass={p.glass} data-off={!on || undefined} data-low={low || undefined} aria-pressed={h.ai === p.id} title={long} aria-label={long} onClick={() => { if (!on) { goTo({ at: "settings" }); return; } habits.set((v) => ({ ...v, ai: p.id })); }}>
      <Dial outer={!on ? undefined : week?.left ?? 100} inner={!on ? undefined : five?.left ?? 100} ai={p.id} low={low} /><small>{say}</small>
    </button>;
  })}</div><p className="rail-who">{provider(h.ai).name} answers next</p></section>;
}
