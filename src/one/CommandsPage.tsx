// Commands worth keeping, and sets of them that run in order.
import { FormEvent, useMemo, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { allCategories, CommandRecord, incrementCopy, recordCommand, removeCommand, setCategory, useCommandDb } from "../store/commands";
import { CommandTask, markRun, newStep, parseSteps, removeTask, saveTask, taskScript, TaskStep, useTasks } from "../store/tasks";
import { G, note, Pop, Sheet, Switch } from "./bits";

const copy = (text: string, said = "Copied") => writeText(text).then(() => note(said), (e) => note(String(e)));
const times = (n: number) => (n === 0 ? "Not used yet" : n === 1 ? "Used once" : `Used ${n} times`);

export default function CommandsPage() {
  const db = useCommandDb(), tasks = useTasks();
  const [q, setQ] = useState(""), [sort, setSort] = useState<"hot" | "recent" | "az">("hot"), [kind, setKind] = useState("");
  const [adding, setAdding] = useState(false), [draft, setDraft] = useState<{ id?: string; name: string; steps: TaskStep[] } | null>(null);
  const kinds = useMemo(() => allCategories(db), [db]);
  const shown = useMemo(() => db.filter((c) => (!kind || c.category === kind) && `${c.label ?? ""} ${c.text}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => sort === "hot" ? b.copyCount - a.copyCount || (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) : sort === "recent" ? (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt) : (a.label || a.text).localeCompare(b.label || b.text)), [db, q, kind, sort]);
  const run = (t: CommandTask) => { const data = taskScript(t); window.dispatchEvent(new CustomEvent("mosaic-run-task", { detail: { data, done: (ok: boolean) => { if (ok) markRun(t.id); else void copy(data, "No terminal open yet, so it's copied instead. Click into a terminal, then run it."); } } })); };
  return <div className="page commands">
    <header className="bar" data-tauri-drag-region><h1 className="bar-title">Commands</h1><div className="bar-do"><label className="find"><G n="search" s={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a command" aria-label="Find a command" /></label><button className="btn btn-main" onClick={() => setAdding(true)}><G n="plus" s={18} />Save one</button></div></header>
    <div className="page-scroll">
      <section className="block"><h2>Run in order</h2><div className="macros">
        {tasks.map((t) => <TaskRow key={t.id} t={t} onRun={() => run(t)} onEdit={() => setDraft({ id: t.id, name: t.name, steps: t.steps.map((s) => ({ ...s })) })} />)}
        <button className="row macro-new" onClick={() => setDraft({ name: "", steps: [newStep()] })}><G n="plus" /><span className="row-text"><b>New set of steps</b><small>For anything you always do in the same order</small></span></button>
      </div></section>
      <section className="block cmds"><div className="cmds-head"><h2>Saved commands</h2><Switch label="Order" value={sort} onChange={setSort} options={[{ id: "hot", name: "Most used" }, { id: "recent", name: "Recent" }, { id: "az", name: "A to Z" }]} />
        <Pop label="Show one kind" align="end" width={220} button={(on, t) => <button className="btn" aria-expanded={on} onClick={t}>{kind || "All kinds"}<G n="down" s={16} /></button>}>{(close) => <div className="pop-scroll">{["", ...kinds].map((k) => <button key={k} className="row" aria-pressed={k === kind} onClick={() => { setKind(k); close(); }}><span className="row-text"><b>{k || "All kinds"}</b></span>{k === kind && <G n="check" s={18} />}</button>)}</div>}</Pop></div>
        {shown.length ? <div className="cmd-grid">{shown.map((c, i) => <Saved key={c.id} c={c} kinds={kinds} wide={sort === "hot" && i < 2 && c.copyCount > 2} />)}</div> : <p className="block-say">{db.length ? "Nothing matches that." : "Commands you save here, or from the toolbox in any terminal, are one click to copy."}</p>}
      </section>
    </div>
    {adding && <Add onClose={() => setAdding(false)} />}
    {draft && <Steps first={draft} onClose={() => setDraft(null)} />}
  </div>;
}

function Saved({ c, kinds, wide }: { c: CommandRecord; kinds: string[]; wide?: boolean }) {
  return <article className="cmd keycap" data-wide={wide || undefined}><button className="cmd-go" title="Copy" onClick={() => void copy(c.text).then(() => incrementCopy(c.text))}><b>{c.label || c.text}</b>{c.label && <code>{c.text}</code>}<small>{times(c.copyCount)}</small></button>
    <Pop label="Command options" align="end" width={240} button={(on, t) => <button className="btn-round" aria-label={`Options for ${c.label || c.text}`} aria-expanded={on} onClick={t}><G n="more" s={18} /></button>}>{(close) => <>
      <div className="pop-title">Kind</div><div className="pop-scroll">{[...new Set([...kinds, c.category, "other"])].map((k) => <button key={k} className="row" aria-pressed={k === c.category} onClick={() => { setCategory(c.id, k); close(); }}><span className="row-text"><b>{k}</b></span>{k === c.category && <G n="check" s={18} />}</button>)}</div>
      <div className="pop-foot"><button className="row row-danger" onClick={() => { close(); removeCommand(c.id); note("Command deleted", { label: "Undo", run: () => recordCommand(c.text, c.label) }); }}><G n="trash" />Delete</button></div></>}</Pop></article>;
}

function Add({ onClose }: { onClose: () => void }) {
  const [label, setLabel] = useState(""), [text, setText] = useState("");
  const save = (e: FormEvent) => { e.preventDefault(); if (!text.trim()) return; recordCommand(text, label); note("Saved"); onClose(); };
  return <Sheet title="Save a command" onClose={onClose}><form onSubmit={save}><label className="lab" htmlFor="cmd-text">Command or prompt</label><textarea id="cmd-text" className="field mono" rows={3} autoFocus value={text} onChange={(e) => setText(e.target.value)} /><label className="lab" htmlFor="cmd-name">Name, so you can find it later</label><input id="cmd-name" className="field" value={label} onChange={(e) => setLabel(e.target.value)} /><div className="sheet-do"><span /><button className="btn btn-main" disabled={!text.trim()}>Save</button></div></form></Sheet>;
}

function TaskRow({ t, onRun, onEdit }: { t: CommandTask; onRun: () => void; onEdit: () => void }) {
  const [open, setOpen] = useState(false), [done, setDone] = useState<Set<string>>(new Set());
  return <div className="task-set macro"><div className="task-set-top"><button className="row" aria-expanded={open} onClick={() => setOpen((o) => !o)}><G n="down" s={18} className="turnable" /><span className="row-text"><b>{t.name}</b><small>{t.steps.length} {t.steps.length === 1 ? "step" : "steps"}{t.runCount > 0 ? `. Run ${t.runCount} ${t.runCount === 1 ? "time" : "times"}` : ""}</small></span></button>
    <button className="btn macro-run" onClick={onRun} title="Runs every step in the terminal you last typed in, and stops if one fails"><G n="play" s={17} />Run</button>
    <Pop label={`Options for ${t.name}`} align="end" width={220} button={(on, f) => <button className="btn-round" aria-label={`Options for ${t.name}`} aria-expanded={on} onClick={f}><G n="more" s={18} /></button>}>{(close) => <><button className="row" onClick={() => { close(); void copy(taskScript(t)); }}><G n="copy" />Copy all the steps</button><button className="row" onClick={() => { close(); onEdit(); }}><G n="edit" />Change it</button><button className="row row-danger" onClick={() => { close(); removeTask(t.id); note("Steps deleted", { label: "Undo", run: () => void saveTask({ name: t.name, steps: t.steps }) }); }}><G n="trash" />Delete</button></>}</Pop></div>
    {open && <ol className="task-set-steps">{t.steps.map((s, i) => <li key={s.id} data-done={done.has(s.id) || undefined}><button className="tick" data-round data-on={done.has(s.id) || undefined} aria-label={`Step ${i + 1} done`} aria-pressed={done.has(s.id)} onClick={() => setDone((d) => { const n = new Set(d); if (!n.delete(s.id)) n.add(s.id); return n; })}>{done.has(s.id) ? <G n="check" s={15} /> : i + 1}</button><div>{s.note && <p>{s.note}</p>}<button className="mono" title="Copy" onClick={() => void copy(s.command, `Copied step ${i + 1}`)}>{s.command}</button></div></li>)}</ol>}
  </div>;
}

function Steps({ first, onClose }: { first: { id?: string; name: string; steps: TaskStep[] }; onClose: () => void }) {
  const [d, setD] = useState(first), [paste, setPaste] = useState("");
  const ok = d.steps.some((s) => s.command.trim());
  const step = (i: number, p: Partial<TaskStep>) => setD((x) => ({ ...x, steps: x.steps.map((s, j) => (j === i ? { ...s, ...p } : s)) }));
  const move = (i: number, by: number) => setD((x) => { const j = i + by; if (j < 0 || j >= x.steps.length) return x; const steps = [...x.steps]; [steps[i], steps[j]] = [steps[j], steps[i]]; return { ...x, steps }; });
  return <Sheet title={d.id ? "Change the steps" : "New set of steps"} onClose={onClose} wide><form onSubmit={(e) => { e.preventDefault(); if (ok) { saveTask(d); onClose(); } }}>
    <label className="lab" htmlFor="set-name">Name</label><input id="set-name" className="field" autoFocus value={d.name} placeholder="Publish the website" onChange={(e) => setD({ ...d, name: e.target.value })} />
    <p className="lab">Steps</p><ol className="edit-steps">{d.steps.map((s, i) => <li key={s.id}><div><textarea className="field mono" rows={Math.max(1, s.command.split("\n").length)} value={s.command} placeholder="Command" aria-label={`Step ${i + 1} command`} onChange={(e) => step(i, { command: e.target.value })} /><input className="field" value={s.note ?? ""} placeholder="Reminder for this step, if it needs one" aria-label={`Step ${i + 1} reminder`} onChange={(e) => step(i, { note: e.target.value })} /></div><span><button type="button" className="btn-round" aria-label="Move up" disabled={!i} onClick={() => move(i, -1)}><G n="up" s={17} /></button><button type="button" className="btn-round" aria-label="Move down" disabled={i === d.steps.length - 1} onClick={() => move(i, 1)}><G n="down" s={17} /></button><button type="button" className="btn-round" aria-label="Remove step" onClick={() => setD({ ...d, steps: d.steps.filter((_, j) => j !== i) })}><G n="close" s={16} /></button></span></li>)}</ol>
    <button type="button" className="btn" onClick={() => setD({ ...d, steps: [...d.steps, newStep()] })}><G n="plus" s={18} />Add a step</button>
    <label className="lab" htmlFor="set-paste">Or paste a list of commands</label><textarea id="set-paste" className="field mono" rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} />
    <div className="sheet-do"><button type="button" className="btn btn-quiet" disabled={!paste.trim()} onClick={() => { const more = parseSteps(paste); if (more.length) { setD({ ...d, steps: [...d.steps.filter((s) => s.command.trim()), ...more] }); setPaste(""); } }}>Turn the list into steps</button><button className="btn btn-main" disabled={!ok}>Save</button></div>
  </form></Sheet>;
}
