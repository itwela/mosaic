// The first thing you see: say what you want, see what needs you, carry on.
import { useEffect, useMemo, useState } from "react";
import { adoptPast, useChats } from "../ai/chats.ts";
import { lightWords, projectLights, type Lights } from "../ai/light.ts";
import { BRAND, PROVIDERS, provider } from "../ai/providers.ts";
import type { ProviderId } from "../ai/types.ts";
import type { Workspace } from "../types";
import { agentBadge, TabMeta } from "../lib/agents";
import { AiMark, ago, folderName, G, LightRow, note, Roll, Switch, turn } from "./bits";
import { hueOf } from "./colours";
import { ChatRow } from "./ChatView";
import Composer, { AccessPicker, AiPicker, ChromePicker, FolderPicker, GroupPicker } from "./Composer";
import { draft, freshSeed, goTo, habits, isReady, left, loadLeft, projects, ready, usePast, usualFolder } from "./store";
import { begin } from "./starting";
import { projectArt, useLooks } from "./photos";
import { ProjectIcon } from "./ProjectIcon";
import ProjectPicker, { projectOf } from "./ProjectPicker";
import { projectFolder } from "./ProjectView";
import { teamNeeds, useTeamPulse } from "./team";

type Mode = "ask" | "everyone" | "picture" | "video";

export default function Home({ workspaces, tabMeta, onOpenProject }: { workspaces: Workspace[]; tabMeta: Record<string, TabMeta>; onOpenProject: (id: string, panes?: boolean) => void }) {
  const chats = useChats(), list = ready.use(), h = habits.use(), old = usePast(), seed = draft.use();
  useTeamPulse();
  const needs = teamNeeds.use();
  const [mode, setMode] = useState<Mode>("ask");
  useEffect(() => { if (seed.mode && freshSeed(seed.n)) setMode(seed.mode); }, [seed.n]);
  useEffect(() => { void loadLeft(); const t = setInterval(() => void loadLeft(), 5 * 60000); return () => clearInterval(t); }, []);
  const on = PROVIDERS.filter((p) => isReady(list, p.id)).map((p) => p.id);
  const ai: ProviderId = list && !isReady(list, h.ai) && on.length ? on[0] : h.ai;
  const group = h.everyone.filter((a) => !list || on.includes(a));
  const everyone = group.length > 1 ? group : on.slice(0, 3);
  // Picked fresh each time, so nothing lands in a project you chose days ago.
  const [forId, setForId] = useState<string>(), [elsewhere, setElsewhere] = useState<string>();
  const inside = projectOf(workspaces, forId);
  const folder = inside ? elsewhere ?? projectFolder(inside) : h.folder ?? usualFolder(old);

  // Terminals that want something, from every project.
  const terms = useMemo(() => workspaces.flatMap((w) => w.panels.flatMap((p) => p.tabs.map((t) => ({ w, t, m: tabMeta[t.id] })))).filter((x) => x.m?.status === "attention" || x.m?.status === "running" || x.m?.light === "done"), [workspaces, tabMeta]);
  const asking = chats.filter((c) => c.asks.length), busy = chats.filter((c) => c.busy && !c.asks.length), fresh = chats.filter((c) => c.meta.unread && !c.busy && !c.asks.length);
  const waiting = terms.filter((x) => x.m.status === "attention"), running = terms.filter((x) => x.m.status === "running"), finished = terms.filter((x) => x.m.light === "done");
  const rest = chats.filter((c) => !c.busy && !c.asks.length && !c.meta.unread).sort((a, b) => +!!b.meta.pinned - +!!a.meta.pinned || b.meta.at - a.meta.at);
  const mine = new Set(chats.flatMap((c) => Object.values(c.meta.sessions)));
  const before = old.filter((p) => !mine.has(p.id));
  const open = (id: string) => goTo({ at: "chat", chat: id });
  const termRow = (x: (typeof terms)[number]) => <button key={x.t.id} className="chat-row" data-busy={x.m.status === "running" || undefined} data-needs={x.m.light === "needs" || undefined} data-unread={x.m.light === "done" || undefined} onClick={() => onOpenProject(x.w.id, true)}><span className="marks"><span className="term-mark">{agentBadge(x.m.agent)?.logo ? <img src={agentBadge(x.m.agent)!.logo} alt="" /> : <G n="term" />}</span></span><span className="row-text"><b>{agentBadge(x.m.agent)?.name ?? "Terminal"} in {x.w.name}</b><small>{x.m.status === "attention" ? "Needs your answer, in a terminal" : x.m.light === "done" ? "Finished in a terminal" : "Working in a terminal"}</small></span><span className="chat-row-when"><G n="right" s={18} /></span></button>;

  function go({ text, files }: { text: string; files: string[] }) {
    if (mode === "picture" || mode === "video") { draft.set((d) => ({ n: d.n + 1, text, files, mode })); goTo({ at: "studio" }); return; }
    habits.set((x) => ({ ...x, ai, everyone }));
    begin({ text, files, folder, ai, group: mode === "everyone", project: inside?.id });
  }

  const choose = (id: ProviderId) => { if (!on.includes(id)) { goTo({ at: "settings" }); return; } habits.set((x) => ({ ...x, ai: id })); if (mode !== "everyone") setMode("ask"); document.querySelector<HTMLTextAreaElement>(".hero textarea")?.focus(); };
  const needRows = [...asking.map((c) => <ChatRow key={c.meta.id} c={c} where={projectOf(workspaces, c.meta.project)?.name} onOpen={() => open(c.meta.id)} />), ...waiting.map(termRow), ...finished.map(termRow), ...fresh.map((c) => <ChatRow key={c.meta.id} c={c} where={projectOf(workspaces, c.meta.project)?.name} onOpen={() => open(c.meta.id)} />), ...needs.map((n) => <button key={n.id} className="chat-row" data-needs onClick={() => { sessionStorage.setItem("team-open", JSON.stringify({ company: n.company, id: n.id })); goTo({ at: "team" }); }}><span className="marks"><span className="term-mark"><G n="team" /></span></span><span className="row-text"><b>{n.title}</b><small>{n.why}, {n.companyName}</small></span><G n="right" s={18} /></button>)];
  // Chats here and chats left behind in a terminal, newest first: one list to carry on from.
  const later = [...rest.map((c) => ({ at: c.meta.pinned ? Infinity : c.meta.at, row: <ChatRow key={c.meta.id} c={c} where={projectOf(workspaces, c.meta.project)?.name} onOpen={() => open(c.meta.id)} /> })), ...before.slice(0, 20).map((p) => ({ at: p.at, row: <button key={p.id} className="chat-row" onClick={() => adoptPast(p, h.access).then(open, (e) => note(String(e)))}><AiMark ai={p.provider} size={34} /><span className="row-text"><b>{p.title}</b><small>{provider(p.provider).name} in {folderName(p.cwd)}</small></span><time>{ago(p.at)}</time></button> }))].sort((a, b) => b.at - a.at).slice(0, 24).map((x) => x.row);
  const recent = [...busy.map((c) => <ChatRow key={c.meta.id} c={c} where={projectOf(workspaces, c.meta.project)?.name} onOpen={() => open(c.meta.id)} />), ...running.map(termRow), ...later];

  return <div className="page home">
    <div className="home-scroll">
      <section className="hero">
        <div className="hero-words" data-tauri-drag-region><h1>What do you <br />want done?</h1></div>
        <div className="hero-write">
          <Switch label="What kind of help" className="hero-mode" value={mode} onChange={setMode} options={[{ id: "ask", name: "Ask", icon: "ask" }, { id: "everyone", name: "Ask several", icon: "group" }, { id: "picture", name: "Picture", icon: "library" }, { id: "video", name: "Video", icon: "video" }]} />
          <Composer keep="home" above={(mode === "ask" || mode === "everyone") && <ProjectPicker className="btn-quiet" workspaces={workspaces} project={forId} onChange={(id) => { setForId(id); setElsewhere(undefined); }} />} autoFocus seed={seed.mode === "picture" || seed.mode === "video" ? undefined : seed} onSend={go} sendLabel={mode === "picture" || mode === "video" ? "Next" : "Send"}
            placeholder={mode === "ask" ? (inside ? `What's next for ${inside.name}?` : `Ask ${provider(ai).name} anything`) : mode === "everyone" ? "Ask once, get one final answer" : mode === "picture" ? "Describe the picture you want" : "Describe the video you want"}>
            {(mode === "ask" || mode === "everyone") && <>
              <FolderPicker folder={folder} choices={[...new Set(old.map((p) => p.cwd).filter(Boolean))]} onChange={(f) => (inside ? setElsewhere(f) : habits.set((x) => ({ ...x, folder: f })))} />
              {mode === "ask" && <AccessPicker access={h.access} onChange={(access) => habits.set((x) => ({ ...x, access }))} />}
              {mode === "ask" && ai === "claude" && <ChromePicker chrome={h.chrome} onChange={(chrome) => habits.set((x) => ({ ...x, chrome }))} />}
              {mode === "ask" ? <AiPicker ai={ai} models={h.models} depth={h.depth} onAi={(v) => habits.set((x) => ({ ...x, ai: v }))} onModel={(a, m) => habits.set((x) => ({ ...x, models: { ...x.models, [a]: m } }))} onDepth={(depth) => habits.set((x) => ({ ...x, depth }))} />
                : <GroupPicker models={h.models} onModel={(a, m) => habits.set((x) => ({ ...x, models: { ...x.models, [a]: m } }))} everyone={everyone} lead={everyone.includes(ai) ? ai : everyone[0]} discuss={h.discuss} onChange={(p) => habits.set((x) => ({ ...x, everyone: p.everyone ?? everyone, ai: p.lead ?? x.ai, discuss: p.discuss ?? x.discuss }))} />}
            </>}
          </Composer>
        </div>
      </section>

      {list && !on.length ? <button className="callout" onClick={() => goTo({ at: "settings" })}><span className="marks">{PROVIDERS.slice(0, 3).map((p) => <AiMark key={p.id} ai={p.id} size={44} />)}</span><span className="row-text"><b>Connect your first AI</b><small>Sign in with an account you already have. It takes about a minute.</small></span><G n="right" /></button>
        : <section className="who meters" role="radiogroup" aria-label="Who answers, and how much of each plan is left">{PROVIDERS.map((p) => <Who key={p.id} id={p.id} on={on.includes(p.id)} chosen={p.id === ai} onPick={() => choose(p.id)} />)}</section>}

      <div className="board" data-calm>
        <div className="board-stack">
        {needRows.length > 0 && <section className="tile tile-needs"><header><h2>Needs you</h2><span className="tile-count"><Roll n={needRows.length} /></span></header><div className="tile-rows">{needRows}</div></section>}
        {recent.length > 0 && <section className="tile tile-chats"><header><h2>{busy.length + running.length ? "Working now" : "Carry on"}</h2></header><div className="tile-rows">{recent}</div></section>}
        </div>
        <section className="tile tile-projects"><header><h2>Projects</h2></header><div className="proj-grid">{workspaces.map((w, i) => <ProjectTile key={w.id} w={w} i={i} n={projectLights(w, tabMeta, chats)} onOpen={() => onOpenProject(w.id)} />)}</div></section>
      </div>
    </div>
  </div>;
}

// One AI as a meter: the outer ring is the week, the inner ring the next five hours.
// Pressing it picks who answers, and turns the wall to its photograph.
export const until = (t?: number) => { if (!t || t <= Date.now()) return ""; const d = new Date(t); return t - Date.now() < 864e5 ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString(undefined, { weekday: "long" }); };
export function Dial({ outer, inner, ai, low }: { outer?: number; inner?: number; ai: ProviderId; low?: boolean }) {
  // the outer ring is the week (blue), the inner ring the next five hours (gold); a ring under 15% turns red
  const ring = (r: number, v: number | undefined, k: string) => { const c = 2 * Math.PI * r; return <><circle className="dial-track" r={r} cx="24" cy="24" /><circle className={`dial-${k}`} data-low={(v !== undefined && v < 15) || undefined} r={r} cx="24" cy="24" style={{ strokeDasharray: c, strokeDashoffset: v === undefined ? c : c * (1 - v / 100) }} /></>; };
  const b = BRAND[ai], mono = !b.ring;
  // colour logos are shown as they are; the black-and-white ones take the text colour of wherever the dial sits
  return <span className="dial" data-low={low || undefined} style={{ "--ring": "var(--ink)" } as React.CSSProperties}><svg viewBox="0 0 48 48" aria-hidden="true">{ring(20.5, outer, "outer")}{ring(14, inner, "inner")}</svg><i data-mono={mono || undefined} style={{ "--logo": `url(${b.light})` } as React.CSSProperties} /></span>;
}
function Who({ id, on, chosen, onPick }: { id: ProviderId; on: boolean; chosen: boolean; onPick: () => void }) {
  const l = left.use()[id], p = provider(id);
  const cash = l?.note?.match(/^(\$[\d.]+)/)?.[1];
  const ws = l?.windows ?? [], five = ws.find((w) => w.name === "5-hour"), week = ws.filter((w) => w.name !== "5-hour").sort((a, b) => a.left - b.left)[0];
  const tight = [five, week].filter(Boolean).sort((a, b) => a!.left - b!.left)[0], low = !!tight && tight.left < 15;
  const fills = tight && tight.left < 100 ? until(tight.resets) : "";
  return <button className="meter" role="radio" aria-checked={chosen} data-glass={p.glass} data-off={!on || undefined} data-low={low || undefined} onClick={onPick}>
    <Dial outer={!on ? undefined : week?.left ?? (cash || !ws.length ? 100 : undefined)} inner={!on ? undefined : five?.left ?? (cash || !ws.length ? 100 : undefined)} ai={id} low={low} />
    <span className="meter-text"><b>{p.name}</b>
      {!on ? <small>Not set up. Press to set up</small>
        : cash ? <><span className="meter-line"><span>Credit</span><em>{cash}</em></span><small>Pay as you go</small></>
        : ws.length ? <>{[five, week].filter(Boolean).map((w) => <span key={w!.name} className="meter-line" data-low={w!.left < 15 || undefined}><span>{w!.name}</span><em>{w!.left}%</em></span>)}{fills ? <small>Fills up {fills}</small> : <small>Plenty left</small>}</>
        : <small>Ready to use</small>}
    </span>
  </button>;
}

export function ProjectTile({ w, i, n, onOpen }: { w: Workspace; i: number; n: Lights; onOpen: () => void }) {
  projects.use(); useLooks();
  return <button className="proj" data-glass={hueOf(i)} style={projectArt(w.id, i)} data-needs={n.needs + n.failed > 0 || undefined} onClick={onOpen}><b><ProjectIcon id={w.id} i={i} />{turn(w.name)}</b>{lightWords(n).length > 0 && <small><LightRow n={n} />{lightWords(n)[0]}</small>}</button>;
}
