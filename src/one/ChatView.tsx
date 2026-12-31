// One conversation, with one AI or several, and everything it made.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { joins } from "../ai/protocol.ts";
import { answer, Live, openChat, removeChat, canJoin, retry, send, sendNow, setMeta, stop, unqueue, useChat, view, reconnectChrome, setChrome } from "../ai/chats.ts";
import { chatLight } from "../ai/light.ts";
import { plainError, PROVIDERS, provider } from "../ai/providers.ts";
import { said } from "../ai/story.ts";
import type { Answer, Ask, Block, ProviderId, StepBlock, Turn } from "../ai/types.ts";
import { AiMark, ago, folderName, G, note, Pop, span, tilde, useTick } from "./bits";
import type { Workspace } from "../types";
import { projectFolder } from "./ProjectView";
import ProjectPicker, { projectOf } from "./ProjectPicker";
import Composer, { AccessPicker, ChromePicker, AiPicker, FolderPicker, GroupPicker, isPicture, isVideo, Thumb } from "./Composer";
import { Markdown } from "./markdown";
import { goBack, goTo, habits, isReady, ready } from "./store";

const STEP_ICON: Record<string, string> = { read: "eye", edit: "edit", run: "term", search: "search", web: "globe", picture: "studio", helper: "team", plan: "list", other: "grid" };

function Steps({ steps, live }: { steps: StepBlock[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const now = live ? [...steps].reverse().find((s) => s.state === "working") ?? steps[steps.length - 1] : null;
  const failed = steps.filter((s) => s.state === "failed").length;
  const sum = useMemo(() => {
    const n = (k: string[]) => steps.filter((s) => k.includes(s.what)).length;
    const bits = [[n(["edit"]), "change", "changes"], [n(["run"]), "command", "commands"], [n(["read", "search"]), "lookup", "lookups"], [n(["web"]), "web page", "web pages"], [n(["helper"]), "helper", "helpers"]] as const;
    const s = bits.filter(([c]) => c).map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
    return s.length ? s.join(", ") : `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
  }, [steps]);
  if (steps.length === 1 && !live) return <div className="steps"><Step s={steps[0]} /></div>;
  return <div className="steps" data-open={open || undefined}>
    <button className="steps-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Trail steps={steps} /><G n={now ? STEP_ICON[now.what] : "check"} s={17} /><span className="steps-now" key={now?.id ?? "sum"}>{now ? now.label : sum}</span>{!now && failed > 0 && <span className="steps-failed">{failed} didn't work</span>}{now && steps.length > 1 && <span className="steps-n">{steps.length} steps</span>}<G n="down" s={15} className="turnable" /></button>
    {open && <div className="steps-list">{steps.map((s) => <Step key={s.id} s={s} />)}</div>}
  </div>;
}
// Every step it took, as a row of small tiles: lit while working, red where something didn't work.
function Trail({ steps }: { steps: StepBlock[] }) {
  const show = steps.slice(-14);
  return <span className="trail" aria-hidden="true">{steps.length > show.length && <em>+{steps.length - show.length}</em>}{show.map((s) => <i key={s.id} data-s={s.state} />)}</span>;
}
function Step({ s }: { s: StepBlock }) {
  const [open, setOpen] = useState(false);
  const more = s.detail || s.output;
  return <div className="step" data-state={s.state}>
    <button disabled={!more} aria-expanded={more ? open : undefined} onClick={() => setOpen((o) => !o)}><G n={s.state === "failed" ? "close" : STEP_ICON[s.what]} s={16} /><span>{s.label}</span>{more && <G n="down" s={14} className="turnable" />}</button>
    {open && <div className="step-more">{s.detail && <Detail text={s.detail} edit={s.what === "edit"} />}{s.output && <pre className="step-out">{s.output}</pre>}</div>}
  </div>;
}
function Detail({ text, edit }: { text: string; edit?: boolean }) {
  if (!edit) return <pre className="detail">{text}</pre>;
  return <pre className="detail">{text.split("\n").slice(0, 400).map((l, i) => <span key={i} data-line={/^\+(?!\+\+)/.test(l) ? "in" : /^-(?!--)/.test(l) ? "out" : undefined}>{l + "\n"}</span>)}</pre>;
}

function Thought({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  return <div className="thought" data-open={open || undefined}><button aria-expanded={open} onClick={() => setOpen((o) => !o)}>{live ? "Thinking it through" : "How it thought about this"}<G n="down" s={14} className="turnable" /></button>{open && <div className="thought-text"><Markdown text={text} /></div>}</div>;
}

// Files an answer talks about, so "open it" is one click instead of another message.
const PATHS = /(?:^|[\s(`"'\[<])((?:~|\/(?:Users|Applications|Volumes|private|tmp))\/[^\n`"'<>|\])]*?\.(?:png|jpe?g|webp|gif|heic|svg|mp4|mov|webm|m4v|pdf|html?|md|txt|docx?|xlsx?|pptx?|csv|key|pages|numbers|figcraft|zip|mp3|wav))(?=$|[\s`"'.,;:!?)\]<>])/gim;
export function filesIn(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.kind === "picture") out.push(b.path);
    else if (b.kind === "step" && b.what === "edit" && b.state === "done") out.push(...(b.files ?? []));
    else if (b.kind === "text") for (const m of b.text.matchAll(PATHS)) out.push(m[1]);
  }
  return [...new Set(out)];
}
interface Info { path: string; exists: boolean; folder: boolean }
const known = new Map<string, Info>();
export function useFiles(paths: string[], base: string, live = false): Info[] {
  const [, bump] = useState(0);
  const key = paths.join("\n");
  useEffect(() => {
    const ask = paths.filter((p) => !known.get(`${base}:${p}`)?.exists);
    if (!ask.length || live) return;
    let on = true;
    invoke<Info[]>("file_info", { paths: ask, base }).then((r) => { (r ?? []).forEach((i, n) => known.set(`${base}:${ask[n]}`, i)); if (on) bump((n) => n + 1); }).catch(() => {});
    return () => { on = false; };
  }, [key, base, live]);
  const got = paths.map((p) => known.get(`${base}:${p}`)).filter((i): i is Info => !!i?.exists && !i.folder);
  return got.filter((i, n) => got.findIndex((x) => x.path === i.path) === n);
}

export function Media({ path, onOpen }: { path: string; onOpen?: () => void }) {
  const [bad, setBad] = useState(false);
  const src = convertFileSrc(path), name = path.split("/").pop() ?? "";
  if (bad) return <span className="media-bad"><G n="file" />{name}</span>;
  return isVideo(path) ? <video src={src} controls preload="metadata" playsInline onError={() => setBad(true)} /> : <button className="media-pic" onClick={onOpen} aria-label={`Look at ${name}`}><img src={src} alt={name} loading="lazy" onError={() => setBad(true)} /></button>;
}

function Made({ files }: { files: Info[] }) {
  const show = files.filter((f) => isPicture(f.path) || isVideo(f.path)), rest = files.filter((f) => !show.includes(f));
  if (!files.length) return null;
  return <div className="made">
    {show.length > 0 && <div className="made-pics" data-n={Math.min(show.length, 4)}>{show.map((f) => <figure key={f.path}><Media path={f.path} onOpen={() => lightbox(f.path)} /><figcaption><span>{f.path.split("/").pop()}</span><button onClick={() => invoke("reveal_path", { path: f.path }).catch((e) => note(String(e)))}>Show in Finder</button></figcaption></figure>)}</div>}
    {rest.length > 0 && <div className="made-files">{rest.slice(0, 12).map((f) => <button key={f.path} className="file-card" title={tilde(f.path)} onClick={() => invoke("open_path", { path: f.path }).catch((e) => note(String(e)))}><G n="file" /><span>{f.path.split("/").pop()}</span><small>Open</small></button>)}</div>}
  </div>;
}
let lightbox: (p: string) => void = () => {};
export const setLightbox = (f: (p: string) => void) => { lightbox = f; };
export const look = (p: string) => lightbox(p);

const Answered = memo(function Answered({ t, folder }: { t: Turn; folder: string }) {
  const live = t.state === "working";
  const groups = useMemo(() => {
    const out: ({ k: "steps"; id: string; steps: StepBlock[] } | { k: "one"; id: string; b: Block })[] = [];
    for (const b of t.blocks) {
      if (b.kind === "step") { const l = out[out.length - 1]; if (l?.k === "steps") l.steps.push(b); else out.push({ k: "steps", id: b.id, steps: [b] }); }
      else if (b.kind !== "picture" && b.text.trim()) out.push({ k: "one", id: b.id, b });
    }
    return out;
  }, [t.blocks]);
  const files = useFiles(useMemo(() => filesIn(t.blocks), [t.blocks]), folder, live);
  return <>
    {groups.map((g, i) => g.k === "steps" ? <Steps key={g.id} steps={g.steps} live={live && i === groups.length - 1} /> : g.b.kind === "thought" ? <Thought key={g.id + i} text={g.b.text} live={live && i === groups.length - 1} /> : g.b.kind === "text" ? <Markdown key={g.id} text={g.b.text} /> : null)}
    {!live && <Made files={files} />}
  </>;
});

function Working({ t, waiting }: { t: Turn; waiting: boolean }) {
  useTick(true);
  return <div className="working" role="status"><span className="tiles" aria-hidden="true"><i /><i /><i /><i /></span>{waiting ? "Waiting for you" : t.blocks.length ? "Working" : "Getting started"}<span className="working-time">{span(Date.now() - t.at)}</span></div>;
}

function AskCard({ chat, ai, ask, access }: { chat: string; ai: ProviderId; ask: Ask; access: string }) {
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [own, setOwn] = useState<Record<string, string>>({});
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, []);
  const say = (a: Answer) => answer(chat, ask, a);
  if (ask.questions) {
    const all = Object.fromEntries(ask.questions.map((q) => [q.id, [...(picked[q.id] ?? []), ...(own[q.id]?.trim() ? [own[q.id].trim()] : [])]]));
    const ok = ask.questions.every((q) => all[q.id].length);
    return <div ref={ref} className="ask">
      <div className="ask-head"><AiMark ai={ai} size={34} /><h3>{ask.title}</h3></div>
      {ask.questions.map((q) => <fieldset key={q.id} className="ask-q"><legend>{q.question}</legend>
        {q.choices.map((c) => { const on = !!picked[q.id]?.includes(c.label); return <button key={c.label} type="button" className="row row-tall" role={q.many ? "checkbox" : "radio"} aria-checked={on} onClick={() => { setPicked((p) => ({ ...p, [q.id]: q.many ? (on ? p[q.id].filter((x) => x !== c.label) : [...(p[q.id] ?? []), c.label]) : [c.label] })); if (!q.many) setOwn((o) => ({ ...o, [q.id]: "" })); }}><span className="tick" data-on={on || undefined} data-round={!q.many || undefined}>{on && <G n="check" s={15} />}</span><span className="row-text"><b>{c.label}</b>{c.description && <small>{c.description}</small>}</span></button>; })}
        <input className="field" placeholder="Or say it in your own words" value={own[q.id] ?? ""} onChange={(e) => { const v = e.target.value; setOwn((o) => ({ ...o, [q.id]: v })); if (!q.many && v) setPicked((p) => ({ ...p, [q.id]: [] })); }} onKeyDown={(e) => { if (e.key === "Enter" && ok) say(all); }} />
      </fieldset>)}
      <div className="ask-do"><button className="btn btn-main" disabled={!ok} onClick={() => say(all)}>Answer</button><button className="btn" onClick={() => say("no")}>Skip</button></div>
    </div>;
  }
  return <div ref={ref} className="ask" role="alertdialog" aria-label={ask.title}>
    <div className="ask-head"><AiMark ai={ai} size={34} /><div><h3>{ask.title}</h3><p>{provider(ai).name} is waiting for your answer.</p></div></div>
    {ask.detail && <Detail text={ask.detail} edit={ask.what === "edit"} />}
    <div className="ask-do"><button className="btn btn-main" onClick={() => say("yes")}>Allow</button><button className="btn" onClick={() => say("no")}>Don't allow</button>{ask.canAlways && <button className="btn btn-quiet" onClick={() => say("always")}>Allow this every time in this chat</button>}{access !== "go" && <button className="btn btn-quiet" onClick={() => { say("yes"); setMeta(chat, { access: "go" }); note("This chat is on Just do it now. It won't stop to ask again."); }}><G n="bolt" s={17} />Allow, and switch this chat to Just do it</button>}</div>
  </div>;
}

function Trouble({ c, t, last }: { c: Live; t: Turn; last: boolean }) {
  const e = plainError(t.ai!, t.error ?? "");
  const list = ready.use();
  const others = PROVIDERS.filter((p) => p.id !== t.ai && isReady(list, p.id));
  return <div className="trouble"><p>{e.text}</p>{last && !c.busy && <div className="trouble-do">
    {(e.fix === "signin" || e.fix === "install") && <button className="btn btn-main" onClick={() => goTo({ at: "settings" })}>{e.fix === "install" ? `Set up ${provider(t.ai!).name}` : "Sign in"}</button>}
    {e.fix !== "install" && <button className="btn" onClick={() => retry(c.meta.id)}><G n="again" s={18} />Try again</button>}
    {others.slice(0, 3).map((p) => <button key={p.id} className="btn" onClick={() => retry(c.meta.id, p.id)}><AiMark ai={p.id} size={22} />Ask {p.name} instead</button>)}
  </div>}</div>;
}

const STAGE = { answer: "", compare: "After reading the others", final: "The answer" };
function AiTurn({ c, t, last }: { c: Live; t: Turn; last: boolean }) {
  const waiting = c.asks.some((a) => a.ai === t.ai);
  const empty = t.state === "done" && !said(t.blocks) && !t.blocks.some((b) => b.kind === "picture");
  return <article className="turn turn-ai" data-state={t.state} data-stage={t.stage} data-ai={t.ai} data-glass={provider(t.ai!).glass}>
    <header className="turn-who"><AiMark ai={t.ai!} size={30} working={t.state === "working"} /><b>{provider(t.ai!).name}</b>{t.stage && STAGE[t.stage] && <span>{STAGE[t.stage]}</span>}{t.state !== "working" && t.ms ? <time title={new Date(t.at).toLocaleString()}>{span(t.ms)}</time> : null}</header>
    <div className="turn-body">
      <Answered t={t} folder={c.meta.folder} />
      {t.state === "working" && <Working t={t} waiting={waiting} />}
      {t.state === "stopped" && <p className="turn-note">{t.error ?? "You stopped this."}</p>}
      {t.state === "failed" && <Trouble c={c} t={t} last={last} />}
      {empty && <p className="turn-note">It stopped there without saying anything more.</p>}
    </div>
  </article>;
}

function YouTurn({ t }: { t: Turn }) {
  const text = said(t.blocks), long = text.length > 900;
  const [all, setAll] = useState(false);
  return <article className="turn turn-you"><div className="bubble">
    {t.files && <div className="bubble-files">{t.files.map((f) => <Thumb key={f} path={f} />)}</div>}
    {text && <div className="bubble-text">{long && !all ? text.slice(0, 700).trimEnd() + "…" : text}</div>}
    {long && <button className="bubble-more" onClick={() => setAll((v) => !v)}>{all ? "Show less" : "Show all of it"}</button>}
  </div></article>;
}

function After({ c, t }: { c: Live; t: Turn }) {
  const list = ready.use();
  const others = PROVIDERS.filter((p) => p.id !== c.meta.ai && isReady(list, p.id));
  const text = said(t.blocks);
  return <div className="after">
    <button className="btn" onClick={() => send(c.meta.id, "Keep going.")}><G n="play" s={18} />Keep going</button>
    {others.length > 0 && <Pop label="Ask another AI" width={330} button={(on, toggle) => <button className="btn" aria-expanded={on} onClick={toggle}><G n="group" s={18} />Second opinion</button>}>
      {(close) => <><div className="pop-title">Who should check this?</div>{others.map((p) => <button key={p.id} className="row row-ai" onClick={() => { close(); const back = c.meta.ai; setMeta(c.meta.id, { ai: p.id, everyone: undefined }); send(c.meta.id, `Please check what ${provider(t.ai ?? back).name} just said. What is right, what is wrong, and what would you do differently?`); }}><AiMark ai={p.id} size={34} /><span className="row-text"><b>{p.name}</b><small>{p.good}</small></span></button>)}</>}
    </Pop>}
    {text && <button className="btn btn-quiet" onClick={() => navigator.clipboard.writeText(text).then(() => note("Copied"))}><G n="copy" s={18} />Copy</button>}
  </div>;
}

// Turns that belong together: several AIs answering the same thing sit side by side.
function group(turns: Turn[]) {
  const out: { id: string; side: boolean; turns: Turn[] }[] = [];
  for (const t of turns) {
    const l = out[out.length - 1], side = t.role === "ai" && (t.stage === "answer" || t.stage === "compare");
    if (side && l?.side && l.turns[0].stage === t.stage) l.turns.push(t); else out.push({ id: t.id, side, turns: [t] });
  }
  return out;
}

// What you asked, with everything that answered it.
function exchanges(turns: Turn[]) {
  const out: { id: string; you?: Turn; rest: Turn[] }[] = [];
  for (const t of turns) { if (t.role === "you") out.push({ id: t.id, you: t, rest: [] }); else if (out.length) out[out.length - 1].rest.push(t); else out.push({ id: t.id, rest: [t] }); }
  return out;
}

export default function ChatView({ id, workspaces, onOpenProject }: { id: string; workspaces: Workspace[]; onOpenProject: (id: string) => void }) {
  const c = useChat(id);
  const [title, setTitle] = useState<string | null>(null);
  const scroll = useRef<HTMLDivElement>(null), stick = useRef(true), top = useRef(0); // only moving up lets go of the end, not content growing
  const [away, setAway] = useState(false);
  const [back, setBack] = useState<{ text: string; files: string[]; n: number }>();
  useEffect(() => { void openChat(id); view(id); const f = () => view(id); window.addEventListener("focus", f); return () => { window.removeEventListener("focus", f); view(null); }; }, [id]);
  useEffect(() => { if (c?.meta.unread && document.hasFocus()) view(id); }, [c?.meta.unread, id]);
  // Follow along while it writes, unless you scrolled up to read.
  useLayoutEffect(() => { const s = scroll.current; if (s && stick.current) s.scrollTop = s.scrollHeight; });
  useEffect(() => { stick.current = true; top.current = 0; }, [id]);
  // Pictures arrive after the words and push the end down.
  useEffect(() => { const s = scroll.current, inner = s?.firstElementChild; if (!s || !inner) return; const ro = new ResizeObserver(() => { if (stick.current) s.scrollTop = s.scrollHeight; }); ro.observe(inner); ro.observe(s); return () => ro.disconnect(); }, [id, !!c]);
  const made = useMemo(() => [...new Set((c?.turns ?? []).filter((t) => t.role === "ai" && t.state !== "working").flatMap((t) => filesIn(t.blocks)))].reverse(), [c?.turns]);
  const files = useFiles(made, c?.meta.folder ?? "");
  if (!c) return <div className="page page-empty"><p>This chat isn't here any more.</p><button className="btn" onClick={() => goTo({ at: "home" })}>Back home</button></div>;
  const m = c.meta, last = c.turns[c.turns.length - 1];
  const group_ = m.everyone && m.everyone.length > 1 ? m.everyone : null;
  const inside = projectOf(workspaces, m.project);
  // A moved chat keeps its folder until you say otherwise, and says so.
  const move = (project?: string) => {
    setMeta(id, { project });
    const w = projectOf(workspaces, project), f = w && projectFolder(w);
    if (f && f !== m.folder) note(`Now in ${w.name}, but still working in ${folderName(m.folder)}`, { label: `Use ${folderName(f)}`, run: () => setMeta(id, { folder: f }) });
  };
  const quick = !group_ && joins(m.ai); // it can take more in without stopping
  return <div className="page chat" data-side={files.length > 0 || undefined}>
    <header className="bar" data-tauri-drag-region>
      <button className="btn-round" onClick={goBack} aria-label="Back"><G n="left" /></button>
      <div className="bar-where"><ProjectPicker workspaces={workspaces} project={m.project} onChange={move} onOpen={onOpenProject} />
      {title === null ? <h1 className="bar-title" title="Click to rename" onClick={() => setTitle(m.title)}>{m.title}</h1>
        : <input className="bar-rename" autoFocus value={title} onFocus={(e) => e.target.select()} onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (title.trim()) setMeta(id, { title: title.trim(), named: true }); setTitle(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setTitle(null); }} />}</div>
      <div className="bar-do">
        <FolderPicker folder={m.folder} onChange={(folder) => setMeta(id, { folder })} />
        <Pop label="Chat options" align="end" width={260} button={(on, toggle) => <button className="btn-round" aria-label="More" aria-expanded={on} onClick={toggle}><G n="more" /></button>}>
          {(close) => <>
            <button className="row" onClick={() => { close(); setTitle(m.title); }}><G n="edit" />Rename</button>
            <button className="row" onClick={() => { close(); setMeta(id, { pinned: !m.pinned }); }}><G n="pin" />{m.pinned ? "Unpin" : "Keep at the top"}</button>
            <button className="row" onClick={() => { close(); invoke("open_path", { path: m.folder }).catch((e) => note(String(e))); }}><G n="folder" />Open the folder</button>
            <button className="row row-danger" onClick={() => { close(); goBack(); void removeChat(id).then((undo) => note("Chat deleted", { label: "Undo", run: () => void undo() })); }}><G n="trash" />Delete</button>
          </>}
        </Pop>
      </div>
    </header>
    <div className="chat-main">
      <div className="chat-scroll" ref={scroll} onScroll={(e) => { const s = e.currentTarget, end = s.scrollHeight - s.scrollTop - s.clientHeight < 80; if (end) stick.current = true; else if (s.scrollTop < top.current - 2) stick.current = false; top.current = s.scrollTop; setAway(!stick.current); }}>
        <div className="chat-turns" aria-live="polite" aria-busy={c.busy}>
          {!c.loaded && <div className="chat-wait"><span className="tiles"><i /><i /><i /><i /></span></div>}
          {exchanges(c.turns).map((x, i, all) => <section key={x.id} className="exchange">
            {x.you && <YouTurn t={x.you} />}
            <div className="exchange-answers">
              {group(x.rest).map((g) => g.side ? <div key={g.id} className="side-by-side" data-n={g.turns.length}>{g.turns.map((t) => <AiTurn key={t.id} c={c} t={t} last={t === last} />)}</div> : <AiTurn key={g.id} c={c} t={g.turns[0]} last={g.turns[0] === last} />)}
              {i === all.length - 1 && <>
                {!c.busy && last?.role === "ai" && (last.state === "done" || last.state === "stopped") && <After c={c} t={last} />}
              </>}
            </div>
          </section>)}
          {!c.busy && !!c.behind?.length && <p className="behind"><span className="tiles" aria-hidden="true"><i /><i /><i /><i /></span><span><b>Still running in the background</b>{c.behind.join(", ")}</span></p>}
          {c.next.map((n) => <div key={n.id} className="queued" data-now={n.now || undefined}><span><b>{n.now ? "Going in" : "Up next"}</b>{n.text || "Attached files"}</span>
            {!n.now && canJoin(m) && <button className="btn btn-quiet" title={quick ? "It reads this at its next step" : `Stops what ${provider(m.ai).name} is doing now and carries on with this`} onClick={() => sendNow(id, n.id)}>Send now</button>}
            {!n.given && <button className="btn-round" aria-label="Remove" onClick={() => unqueue(id, n.id)}><G n="close" s={16} /></button>}</div>)}
        </div>
      </div>
      {away && <button className="btn to-end" onClick={() => { stick.current = true; scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: "smooth" }); }}><G n="down" s={18} />Latest</button>}
      <div className="chat-write">
        {c.asks.length > 0 && <div className="ask-dock">{c.asks.map((a) => <AskCard key={a.ask.id} chat={id} ai={a.ai} ask={a.ask} access={m.access} />)}</div>}
        <Composer keep={id} autoFocus busy={c.busy} seed={back} sendLabel={!c.busy ? "Send" : quick ? "Send now" : "Add"}
          onStop={() => { const b = stop(id); if (b.text || b.files.length) setBack({ ...b, n: Date.now() }); }}
          onSend={({ text, files }) => { stick.current = true; send(id, text, files, quick); }}
          onOther={!canJoin(m) ? undefined : quick ? { name: "When it's done", hint: "Waits until this answer is finished", send: ({ text, files }) => { stick.current = true; send(id, text, files); } } : { name: "Send now", hint: `Stops what ${provider(m.ai).name} is doing now and carries on with this`, send: ({ text, files }) => { stick.current = true; send(id, text, files, true); } }}
          placeholder={c.busy ? (quick ? `Add to this while ${provider(m.ai).name} works` : "Add something for when it's done") : `Reply to ${group_ ? "everyone" : provider(m.ai).name}${inside ? ` in ${inside.name}` : ""}`}>
          <AccessPicker access={m.access} onChange={(access) => { setMeta(id, { access }); if (c.busy && access !== m.access && (m.ai === "gpt" || access === "go" || (access === "ask" && m.access === "look"))) note("This counts from your next message. Press Stop to end this answer now."); habits.set((h) => ({ ...h, access })); }} />
          {!group_ && m.ai === "claude" && <ChromePicker chrome={m.chrome} onChange={(chrome) => { setChrome(id, chrome); habits.set((h) => ({ ...h, chrome })); if (c.busy) note("This counts from your next message. Press Stop to end this answer now."); }}
            onAgain={() => void reconnectChrome(id).then((e) => note(!e ? "Chrome is connected again" : e === "later" ? "Chrome connects with your next message" : `Chrome didn't connect: ${e}`))} />}
          {group_ ? <GroupPicker models={m.models} onModel={(ai, x) => setMeta(id, { models: { ...m.models, [ai]: x } })} everyone={group_} lead={m.ai} discuss={!!m.discuss} onChange={(p) => setMeta(id, { ...(p.everyone ? { everyone: p.everyone } : {}), ...(p.lead ? { ai: p.lead } : {}), ...(p.discuss !== undefined ? { discuss: p.discuss } : {}) })} />
            : <AiPicker ai={m.ai} models={m.models} depth={m.depth} onAi={(ai) => setMeta(id, { ai })} onModel={(ai, x) => setMeta(id, { models: { ...m.models, [ai]: x } })} onDepth={(depth) => setMeta(id, { depth })} />}
        </Composer>
      </div>
    </div>
    {files.length > 0 && <aside className="chat-side"><h2>Made in this chat</h2><div className="side-list">
      {files.slice(0, 40).map((f) => isPicture(f.path) || isVideo(f.path) ? <figure key={f.path}><Media path={f.path} onOpen={() => look(f.path)} /></figure> : <button key={f.path} className="file-card" title={tilde(f.path)} onClick={() => invoke("open_path", { path: f.path }).catch((e) => note(String(e)))}><G n="file" /><span>{f.path.split("/").pop()}</span><small>Open</small></button>)}
    </div></aside>}
  </div>;
}

// A chat as it appears in lists.
export function ChatRow({ c, onOpen, where }: { c: Live; onOpen: () => void; where?: string }) {
  const m = c.meta, ais = m.everyone?.length ? m.everyone : [m.ai], light = chatLight(c);
  return <button className="chat-row" data-busy={(c.busy && !c.asks.length) || undefined} data-needs={light === "needs" || light === "failed" || undefined} data-unread={light === "done" || undefined} onClick={onOpen}>
    <span className="marks">{ais.slice(0, 3).map((a) => <AiMark key={a} ai={a} size={34} working={c.busy && !c.asks.length} />)}</span>
    <span className="row-text"><b>{m.title}</b><small>{where && <span className="row-where">{where}</span>}{c.asks.length ? "Needs your answer" : c.busy ? "Working now" : light === "failed" ? "Hit a problem" : m.preview || "No answer yet"}</small></span>
    <span className="chat-row-when"><time>{m.pinned && <G n="pin" s={14} />}{ago(m.at)}</time>{!where && <small>{folderName(m.folder)}</small>}</span>
  </button>;
}
