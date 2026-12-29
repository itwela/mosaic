// ⌘K: go anywhere, open anything, or just ask.
import { ProjectIcon, projectIcon } from "./ProjectIcon";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { adoptPast, useChats } from "../ai/chats.ts";
import type { Workspace } from "../types";
import { useCommandDb } from "../store/commands";
import { AiMark, ago, G, note } from "./bits";
import { GLASS } from "./colours";
import { goTo, habits, Place, usePast } from "./store";
import { begin } from "./starting";
import { projectOf } from "./ProjectPicker";

interface Hit { id: string; name: string; sub: string; kind: string; mark: React.ReactNode; run: () => void; words?: string; weight?: number }
const PAGES: [Place, string, string, string][] = [["home", "Home", "home", "start new chat"], ["studio", "Studio", "studio", "picture image video make zen fal"], ["team", "Team", "team", "paperclip agents tasks company"], ["library", "Library", "library", "pictures videos made gallery"], ["meetings", "Meetings", "mic", "calls notes transcript"], ["activity", "Activity", "chart", "stats words spoken tokens usage models wrapped"], ["all", "Everything running", "term", "terminals servers agents all running"], ["fieldnotes", "Field notes", "list", "clients checklists"], ["commands", "Saved commands", "term", "scripts tasks"], ["settings", "Settings", "gear", "theme text size sign in ai connections permissions"], ["help", "Help", "help", "how shortcuts"]];

function score(h: Hit, terms: string[]): number {
  const name = h.name.toLowerCase(), all = `${name} ${h.sub} ${h.words ?? ""}`.toLowerCase();
  let s = h.weight ?? 0;
  for (const t of terms) { if (!all.includes(t)) return -1; s += name.startsWith(t) ? 6 : name.includes(` ${t}`) ? 4 : name.includes(t) ? 3 : 1; }
  return s;
}

export default function Finder({ workspaces, onOpenProject, onClose }: { workspaces: Workspace[]; onOpenProject: (id: string) => void; onClose: () => void }) {
  const [q, setQ] = useState(""), [i, setI] = useState(0);
  const chats = useChats(), old = usePast(), saved = useCommandDb(), list = useRef<HTMLDivElement>(null);
  const all = useMemo<Hit[]>(() => [
    ...PAGES.map(([at, name, icon, words]) => ({ id: `p-${at}`, name, sub: "", kind: "Go to", mark: <G n={icon} />, words, weight: 3, run: () => goTo({ at }) })),
    ...workspaces.map((w, n) => ({ id: `w-${w.id}`, name: w.name, sub: "Project", kind: "Projects", mark: projectIcon(w.id) ? <ProjectIcon id={w.id} i={n} /> : <span className="proj-dot" data-glass={GLASS[n % GLASS.length]} />, weight: 3, run: () => onOpenProject(w.id) })),
    ...chats.map((c) => ({ id: `c-${c.meta.id}`, name: c.meta.title, sub: [projectOf(workspaces, c.meta.project)?.name, c.meta.preview].filter(Boolean).join(": "), kind: "Chats", mark: <AiMark ai={c.meta.ai} size={26} />, weight: 2, run: () => goTo({ at: "chat", chat: c.meta.id }) })),
    ...workspaces.flatMap((w) => w.panels.flatMap((p) => (p.launchItems ?? []).map((l) => ({ id: `l-${l.id}`, name: l.name, sub: `${p.name ? `${p.name}, ` : ""}${w.name}`, kind: "Files and links", mark: <G n={l.kind === "url" ? "globe" : "file"} />, words: l.path, weight: 1, run: () => { (l.kind === "url" ? openUrl(/^\w+:/.test(l.path) ? l.path : `https://${l.path}`) : invoke("open_path", { path: l.path })).catch((e: unknown) => note(String(e))); } })))),
    ...old.map((p) => ({ id: `o-${p.id}`, name: p.title, sub: `From a terminal, ${ago(p.at)}`, kind: "Older chats", mark: <AiMark ai={p.provider} size={26} />, words: p.cwd, run: () => void adoptPast(p, habits.get().access).then((id) => goTo({ at: "chat", chat: id }), (e) => note(String(e))) })),
    ...saved.map((c) => ({ id: `k-${c.id}`, name: c.label || c.text, sub: c.text, kind: "Saved commands", mark: <G n="term" />, run: () => void navigator.clipboard.writeText(c.text).then(() => note("Command copied")) })),
  ], [workspaces, chats, old, saved]);
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = useMemo(() => {
    const ranked = terms.length ? all.map((h) => ({ h, s: score(h, terms) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).map((x) => x.h).slice(0, 40) : [...all.filter((h) => h.kind === "Chats").slice(0, 5), ...all.filter((h) => h.kind === "Projects"), ...all.filter((h) => h.kind === "Go to")];
    const kinds = [...new Set(ranked.map((h) => h.kind))];
    const out = kinds.flatMap((k) => ranked.filter((h) => h.kind === k));
    if (q.trim()) out.push({ id: "ask", name: `Ask: ${q.trim()}`, sub: "", kind: "Ask", mark: <AiMark ai={habits.get().ai} size={26} />, run: () => void begin({ text: q.trim() }) });
    return out;
  }, [all, q]);
  useEffect(() => { setI(0); }, [q]);
  useEffect(() => { list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [i]);
  const run = (h?: Hit) => { if (!h) return; onClose(); h.run(); };
  return createPortal(<div className="one sheet-back finder-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="finder" role="dialog" aria-modal="true" aria-label="Find anything">
    <label className="finder-in"><G n="search" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a chat, project, file or page" role="combobox" aria-expanded="true" aria-controls="finder-list" aria-activedescendant={hits[i] ? `f-${hits[i].id}` : undefined} onKeyDown={(e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(hits.length - 1, x + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } else if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); run(hits[i]); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
    }} /></label>
    <div className="finder-list" id="finder-list" role="listbox" ref={list}>{hits.map((h, n) => <div key={h.id}>{(n === 0 || hits[n - 1].kind !== h.kind) && <p className="finder-kind">{h.kind}</p>}<button id={`f-${h.id}`} role="option" aria-selected={n === i} tabIndex={-1} className="finder-hit" onPointerMove={() => { if (i !== n) setI(n); }} onClick={() => run(h)}><span className="finder-mark">{h.mark}</span><b>{h.name}</b><small>{h.sub}</small></button></div>)}</div>
  </div></div>, document.body);
}
