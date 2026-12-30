// Your AI team: what each one is doing, what is waiting for you, and one place
// to hand them something new.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { provider } from "../ai/providers.ts";
import type { ProviderId } from "../ai/types.ts";
import { AiMark, ago, G, note, Pop, Roll, Sheet, span, Switch, useTick } from "./bits";
import { Markdown } from "./markdown";
import { MARKS, markFor } from "./marks";
import { Comment, Company, GROUPS, LiveRun, Task, team, Worker } from "./team";
import { Hands } from "./Hands";

const ADAPTER: Record<string, ProviderId> = { claude_local: "claude", codex_local: "gpt", gemini_local: "gemini", opencode_local: "open", grok_local: "grok" };
// Some teammates run through Paperclip's own runner: then the model's name says which AI it is.
const MODEL: [ProviderId, RegExp][] = [["claude", /claude/], ["gpt", /gpt|codex/], ["gemini", /gemini/], ["grok", /grok/], ["open", /deepseek/]];
const who = (w?: Worker): ProviderId | null => (w && (ADAPTER[w.adapterType] ?? MODEL.find(([, re]) => re.test(w.adapterConfig?.model?.toLowerCase() ?? ""))?.[0])) || null;
const runsOn = (w: Worker) => { const ai = who(w); return ai ? provider(ai).name : w.adapterType === "cursor" ? "Cursor" : ""; };

// A teammate: a picture of their job in their own colour, with the real logo of the AI they run on in the corner.
function Face({ w, size = 32, working }: { w?: Worker; size?: number; working?: boolean }) {
  if (!w) return <span className="face" style={{ width: `${size / 16}rem`, height: `${size / 16}rem` }}><G n="team" s={18} /></span>;
  const ai = who(w), [colour, art] = MARKS[markFor(w)], small = Math.max(16, Math.round(size * 0.38));
  return <span className="mate" style={{ "--s": `${size / 16}rem` } as React.CSSProperties} data-working={working || undefined}>
    <svg viewBox="0 0 48 48" aria-hidden="true" style={{ background: colour }} dangerouslySetInnerHTML={{ __html: art }} />
    {size >= 30 && (ai ? <AiMark ai={ai} size={small} /> : w.adapterType === "cursor" && <span className="ai-mark" data-lit style={{ "--s": `${small / 16}rem`, "--tile": "#ffffff" } as React.CSSProperties}><img src="/agent-logos/cursor-black.svg" alt="" draggable={false} /></span>)}
  </span>;
}

export default function TeamView() {
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [off, setOff] = useState("");
  const [cid, setCid] = useState(() => localStorage.getItem("mosaic-team") ?? "");
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [live, setLive] = useState<LiveRun[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [giving, setGiving] = useState<string | true | null>(null);
  const [side, setSide] = useState<"tasks" | "people">("tasks");
  const [starting, setStarting] = useState(false);
  const [all, setAll] = useState(false);
  const [hiring, setHiring] = useState(false);
  const want = useRef(cid); want.current = cid;

  const loadCompanies = useCallback(async () => {
    try {
      const cs = (await team<Company[]>("/companies")) ?? [];
      setCompanies(cs); setOff("");
      let jump: { company?: string; id?: string } = {};
      try { jump = JSON.parse(sessionStorage.getItem("team-open") ?? "{}"); sessionStorage.removeItem("team-open"); } catch { /* nothing to open */ }
      if (jump.id) setOpen(jump.id);
      setCid((c) => jump.company ?? (cs.some((x) => x.id === c) ? c : cs[0]?.id ?? ""));
    } catch (e) { setOff(String(e)); }
  }, []);
  useEffect(() => { void loadCompanies(); }, [loadCompanies]);
  useEffect(() => { if (!off) return; const t = setInterval(() => void loadCompanies(), 4000); return () => clearInterval(t); }, [off, loadCompanies]);
  useEffect(() => { if (companies) setStarting(false); }, [companies]);

  const load = useCallback(async () => {
    const id = want.current;
    if (!id || document.hidden) return;
    try {
      const [w, t, l] = await Promise.all([team<Worker[]>(`/companies/${id}/agents`), team<Task[]>(`/companies/${id}/issues`), team<LiveRun[]>(`/companies/${id}/live-runs`)]);
      if (want.current !== id) return;
      setWorkers((w ?? []).filter((x) => x.status !== "terminated")); setTasks(t ?? []); setLive((l ?? []).filter((r) => r.status === "running" || r.status === "queued"));
    } catch (e) { setOff(String(e)); }
  }, []);
  useEffect(() => { if (!cid) return; localStorage.setItem("mosaic-team", cid); setTasks(null); setWorkers([]); setLive([]); void load(); const t = setInterval(() => void load(), 8000); return () => clearInterval(t); }, [cid, load]);

  const byId = useMemo(() => new Map(workers.map((w) => [w.id, w])), [workers]);
  const sorted = useMemo(() => GROUPS.map((g) => ({ ...g, list: (tasks ?? []).filter((t) => (g.on as readonly string[]).includes(t.status)).sort((a, b) => Date.parse(b.lastActivityAt ?? b.updatedAt) - Date.parse(a.lastActivityAt ?? a.updatedAt)) })), [tasks]);
  const company = companies?.find((c) => c.id === cid);
  const task = tasks?.find((t) => t.id === open) ?? null;
  const busy = new Set(live.filter((r) => r.status === "running").map((r) => r.agentId));

  const column = (g: (typeof sorted)[number]) => { const n = g.id === "done" && !all ? 12 : 400; return <section key={g.id} className={`block task-col${g.id === "done" ? " task-done" : ""}`} data-kind={g.id === "check" ? "needs" : g.id === "doing" ? "busy" : undefined}><h2>{g.name} <Roll n={g.list.length} /></h2><div className="rows">{g.list.slice(0, n).map((t) => <button key={t.id} className="task" onClick={() => setOpen(t.id)}><span className="task-stub" aria-hidden="true">{t.identifier}</span><span className="task-title">{t.title}</span><span className="task-foot"><Face w={byId.get(t.assigneeAgentId ?? "")} size={22} /><span className="clip-text">{byId.get(t.assigneeAgentId ?? "")?.name ?? "Nobody yet"}</span><time>{ago(t.lastActivityAt ?? t.updatedAt)}</time></span></button>)}{g.list.length > n && <button className="btn btn-quiet" onClick={() => setAll(true)}>Show all {g.list.length}</button>}</div></section>; };

  if (off && !companies) return <div className="page page-empty"><h1>{starting ? "Waking the team up" : "Your AI team isn't running"}</h1><p>{starting ? "This takes up to a minute. It will appear here by itself." : "Your team is a group of AIs that share tasks and talk to each other while you do something else. Paperclip runs it on this computer."}</p>{!starting && <button className="btn btn-main" onClick={() => setStarting(true)}>Start the team</button>}{starting && <Hands title="Starting your team" command="npx paperclipai run" onClose={() => setStarting(false)} inline />}</div>;
  return <div className="page team">
    <header className="bar" data-tauri-drag-region>
      <h1 className="bar-title">Team</h1>
      {companies && companies.length > 1 && <Pop label="Choose a team" width={300} button={(on, toggle) => <button className="btn" aria-expanded={on} onClick={toggle}><span className="clip-text">{company?.name ?? "Choose a team"}</span><G n="down" s={16} /></button>}>{(close) => <>{companies.map((c) => <button key={c.id} className="row" aria-pressed={c.id === cid} onClick={() => { setCid(c.id); setOpen(null); setAll(false); close(); }}><span className="row-text"><b>{c.name}</b></span>{c.id === cid && <G n="check" s={18} />}</button>)}</>}</Pop>}
      <div className="bar-do"><Switch label="What to show" className="team-side" value={side} onChange={setSide} options={[{ id: "tasks", name: "Tasks" }, { id: "people", name: "Who's who" }]} /><button className="btn" onClick={() => setHiring(true)}><G n="team" s={18} />Add a teammate</button><button className="btn btn-main" disabled={!workers.length} onClick={() => setGiving(true)}><G n="plus" s={18} />Give them a task</button></div>
    </header>
    <div className="page-scroll">
      {live.length > 0 && <section className="block live"><h2>Working now <Roll n={live.length} /></h2><div className="live-row">{live.map((r) => <LiveCard key={r.id} r={r} w={byId.get(r.agentId)} t={tasks?.find((t) => t.id === r.issueId)} onOpen={() => r.issueId && setOpen(r.issueId)} />)}</div></section>}
      {side === "people" ? <div className="staff">{workers.map((w) => { const on = busy.has(w.id), boss = byId.get(w.reportsTo ?? ""); return <article key={w.id} className="staff-card" data-state={on ? "busy" : w.status}><Face w={w} size={84} working={on} /><div className="staff-text"><h3>{w.name}</h3><p className="staff-job">{w.title || ROLE[w.role] || w.role}</p>{w.capabilities && <p className="staff-can">{w.capabilities}</p>}<p className="staff-now"><i className="led" data-s={on ? "busy" : w.status === "error" ? "needs" : "quiet"} />{on ? "Working now" : w.status === "error" ? `Hit a problem${w.errorReason ? `: ${w.errorReason}` : ""}` : w.status === "paused" ? "Paused" : "Ready"}{runsOn(w) ? `, runs on ${runsOn(w)}` : ""}{boss ? `. Reports to ${boss.name}` : ""}</p></div><button className="btn btn-quiet" onClick={() => setGiving(w.id)}>Give a task</button></article>; })}<button className="hire-slot" onClick={() => setHiring(true)}><span className="hire-plus"><G n="plus" s={26} /></span><b>Add a teammate</b><small>Pick what they do and which AI runs them</small></button></div>
        : tasks === null ? <div className="chat-wait"><span className="tiles"><i /><i /><i /><i /></span></div>
        : !tasks.length ? <div className="nothing"><h2>No tasks yet</h2><p>Describe something and pick who should do it. They'll work on it here while you get on with your day.</p><button className="btn btn-main" onClick={() => setGiving(true)}>Give them a task</button></div>
        : <><div className="task-cols">{sorted.filter((g) => g.id !== "done" && g.list.length).map(column)}</div>{sorted.filter((g) => g.id === "done" && g.list.length).map(column)}</>}
    </div>
    {task && <TaskSheet key={task.id} t={task} workers={byId} running={live.some((r) => r.issueId === task.id)} onClose={() => setOpen(null)} onChanged={load} />}
    {hiring && <Hire company={cid} workers={workers} onClose={() => setHiring(false)} onDone={() => { setHiring(false); setSide("people"); void load(); }} />}
    {giving && <Give workers={workers} first={typeof giving === "string" ? giving : undefined} company={cid} onClose={() => setGiving(null)} onDone={(id) => { setGiving(null); void load().then(() => setOpen(id)); }} />}
  </div>;
}

function LiveCard({ r, w, t, onOpen }: { r: LiveRun; w?: Worker; t?: Task; onOpen: () => void }) {
  useTick(true);
  return <button className="live-card" onClick={onOpen}><Face w={w} size={36} working /><span className="row-text"><b>{r.agentName}</b><small>{r.currentStatusMessage || t?.title || "Working"}</small></span><span className="working-time">{r.startedAt ? span(Date.now() - Date.parse(r.startedAt)) : "Next"}</span></button>;
}

function TaskSheet({ t, workers, running, onClose, onChanged }: { t: Task; workers: Map<string, Worker>; running: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const [full, setFull] = useState<Task>(t);
  const [talk, setTalk] = useState<Comment[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => Promise.all([team<Task>(`/issues/${t.id}`).then(setFull), team<Comment[]>(`/issues/${t.id}/comments`).then((c) => setTalk([...(c ?? [])].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))))]).catch((e) => note(String(e))), [t.id]);
  useEffect(() => { void load(); const x = setInterval(() => void load(), 6000); return () => clearInterval(x); }, [load]);
  const going = useRef(false);
  const act = async (f: () => Promise<unknown>, done: string, after?: () => void) => { if (going.current) return false; going.current = true; setBusy(true); try { await f(); after?.(); note(done); await Promise.all([load(), onChanged()]); return true; } catch (e) { note(String(e)); return false; } finally { going.current = false; setBusy(false); } };
  const w = workers.get(full.assigneeAgentId ?? "");
  const state = running ? "Being worked on right now" : GROUPS.find((g) => (g.on as readonly string[]).includes(full.status))?.name ?? full.status.replace(/_/g, " ");
  const open = !["done", "cancelled"].includes(full.status);
  return <Sheet title={t.title} onClose={onClose} wide>
    <div className="task-top"><Face w={w} size={36} working={running} /><div><b>{w?.name ?? "Nobody yet"}</b><p>{state} · {t.identifier}</p></div>{open && <button className="btn" disabled={busy} onClick={() => void act(() => team(`/issues/${t.id}`, "PATCH", { status: "done" }), "Marked as done")}><G n="check" s={18} />{full.status === "in_review" ? "Looks good" : "Mark as done"}</button>}</div>
    {full.description && <section className="task-brief"><Markdown text={full.description} /></section>}
    <section className="talk">{talk === null ? <div className="chat-wait"><span className="tiles"><i /><i /><i /><i /></span></div> : talk.map((c) => { const a = workers.get(c.authorAgentId ?? ""); return <article key={c.id} className="said" data-you={!c.authorAgentId || undefined}><header>{a && <Face w={a} size={26} />}<b>{a?.name ?? (c.authorAgentId ? "Teammate" : "You")}</b><time>{ago(c.createdAt)}</time></header><Markdown text={c.body} /></article>; })}{talk && !talk.length && <p className="turn-note">Nothing said yet.</p>}</section>
    <form className="reply" onSubmit={(e) => { e.preventDefault(); const body = text.trim(); if (body) void act(() => team(`/issues/${t.id}/comments`, "POST", { body }), "Sent", () => setText("")); }}><textarea className="field" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={w ? `Tell ${w.name} something` : "Add a note"} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} /><button className="btn btn-main" disabled={busy || !text.trim()}>Send</button></form>
  </Sheet>;
}

function Give({ workers, first, company, onClose, onDone }: { workers: Worker[]; first?: string; company: string; onClose: () => void; onDone: (id: string) => void }) {
  const able = workers.filter((w) => w.status !== "paused");
  const [to, setTo] = useState(first ?? able.find((w) => w.role === "ceo")?.id ?? able[0]?.id ?? "");
  const [what, setWhat] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  async function give() {
    const all = what.trim(), line = all.split("\n")[0], title = line.length > 90 ? line.slice(0, 87).replace(/\s+\S*$/, "") + "…" : line;
    setBusy(true);
    try { const t = await team<Task>(`/companies/${company}/issues`, "POST", { title, description: all === title ? undefined : all, assigneeAgentId: to, status: "todo", priority: urgent ? "high" : "medium" }); note("They're on it"); onDone(t.id); }
    catch (e) { note(String(e)); setBusy(false); }
  }
  return <Sheet title="Give the team a task" onClose={onClose}>
    <label className="lab" htmlFor="give-what">What needs doing?</label>
    <textarea id="give-what" className="field" autoFocus rows={5} value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Say it the way you'd say it to a person. Include anything they need to know." />
    <p className="lab">Who should do it?</p>
    <div className="give-who">{able.map((w) => <button key={w.id} type="button" className="row row-ai" role="radio" aria-checked={w.id === to} onClick={() => setTo(w.id)}><Face w={w} size={34} /><span className="row-text"><b>{w.name}</b><small>{w.title || w.role}</small></span><span className="tick" data-round data-on={w.id === to || undefined}>{w.id === to && <G n="check" s={15} />}</span></button>)}</div>
    <label className="row row-check"><span className="row-text"><b>Do this before other work</b></span><input type="checkbox" className="toggle-in" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /></label>
    <div className="sheet-do"><p>They start straight away, using the AI plans they run on.</p><button className="btn btn-main" disabled={!what.trim() || !to || busy} onClick={() => void give()}>{busy ? "Handing it over" : "Give them the task"}</button></div>
  </Sheet>;
}

const ROLE: Record<string, string> = { ceo: "Runs the team", cto: "Leads the tech", cmo: "Leads marketing", cfo: "Looks after money", security: "Keeps things safe", engineer: "Builds things", designer: "Designs things", pm: "Plans the work", qa: "Checks the work", devops: "Keeps it running", researcher: "Finds things out", general: "Helps with anything" };
const RUNS: { id: string; ai: ProviderId; name: string }[] = [{ id: "claude_local", ai: "claude", name: "Claude" }, { id: "codex_local", ai: "gpt", name: "GPT" }, { id: "gemini_local", ai: "gemini", name: "Gemini" }, { id: "grok_local", ai: "grok", name: "Grok" }, { id: "opencode_local", ai: "open", name: "DeepSeek and others" }];

function Hire({ company, workers, onClose, onDone }: { company: string; workers: Worker[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("general");
  const [title, setTitle] = useState("");
  const [can, setCan] = useState("");
  const [runs, setRuns] = useState("claude_local");
  const [boss, setBoss] = useState(() => workers.find((w) => w.role === "ceo")?.id ?? "");
  const [busy, setBusy] = useState(false);
  async function hire() {
    const body = { name: name.trim(), role, title: title.trim() || ROLE[role], capabilities: can.trim() || null, adapterType: runs, reportsTo: boss || null, runtimeConfig: { heartbeat: { enabled: false, wakeOnDemand: true } } };
    setBusy(true);
    try {
      try { await team(`/companies/${company}/agents`, "POST", body); }
      catch (e) {
        if (!/approval|agent-hires/i.test(String(e))) throw e;
        const r = await team<{ approval?: { id: string } }>(`/companies/${company}/agent-hires`, "POST", body);
        if (r?.approval?.id) await team(`/approvals/${r.approval.id}/approve`, "POST", { decisionNote: "Hired in Mosaic" });
      }
      note(`${body.name} joined the team`); onDone();
    } catch (e) { note(String(e)); setBusy(false); }
  }
  return <Sheet title="Add a teammate" onClose={onClose}>
    <label className="lab" htmlFor="hire-name">What should we call them?</label>
    <input id="hire-name" className="field" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="A name, like Nova or Research" />
    <p className="lab">What do they do?</p>
    <div className="role-grid">{Object.entries(ROLE).map(([id, say]) => <button key={id} type="button" className="role-pick" role="radio" aria-checked={role === id} onClick={() => setRole(id)}>{say}</button>)}</div>
    <label className="lab" htmlFor="hire-can">What are they good at? <small>Optional</small></label>
    <textarea id="hire-can" className="field" rows={3} value={can} onChange={(e) => setCan(e.target.value)} placeholder="Say it the way you'd describe a new hire. The team reads this when deciding who does what." />
    <p className="lab">Which AI runs them?</p>
    <div className="runs-grid">{RUNS.map((x) => <button key={x.id} type="button" className="row row-ai" role="radio" aria-checked={runs === x.id} onClick={() => setRuns(x.id)}><AiMark ai={x.ai} size={30} /><span className="row-text"><b>{x.name}</b></span><span className="tick" data-round data-on={runs === x.id || undefined}>{runs === x.id && <G n="check" s={15} />}</span></button>)}</div>
    {workers.length > 0 && <><label className="lab" htmlFor="hire-boss">Who do they report to?</label>
    <select id="hire-boss" className="field" value={boss} onChange={(e) => setBoss(e.target.value)}><option value="">Nobody, they report to you</option>{workers.map((w) => <option key={w.id} value={w.id}>{w.name}{w.title ? `, ${w.title}` : ""}</option>)}</select></>}
    <label className="lab" htmlFor="hire-title">Job title <small>Optional</small></label>
    <input id="hire-title" className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={ROLE[role]} />
    <div className="sheet-do"><p>They wait for work. Nothing runs until you give them a task.</p><button className="btn btn-main" disabled={!name.trim() || busy} onClick={() => void hire()}>{busy ? "Adding them" : `Add ${name.trim() || "them"} to the team`}</button></div>
  </Sheet>;
}
