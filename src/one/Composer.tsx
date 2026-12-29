// The writing box. The same one everywhere: home, a chat, a project.
import { TightRule, useTight } from "../lib/tight";
import { ClipboardEvent, DragEvent, KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { PROVIDERS, provider } from "../ai/providers.ts";
import { lookForChrome, loadModels, useChrome, useModels, usesChrome } from "../ai/chats.ts";
import { findModel, sayModel } from "../ai/models.ts";
import type { Access, ChatMeta, ProviderId } from "../ai/types.ts";
import { AiMark, folderName, G, note, Pop, Switch, tilde } from "./bits";
import { findAis, freshSeed, goTo, isReady, left, loadLeft, ready, tookSeed } from "./store";

export const isPicture = (p: string) => /\.(png|jpe?g|webp|gif|heic|svg)$/i.test(p);
export const isVideo = (p: string) => /\.(mp4|mov|webm|m4v)$/i.test(p);

// Dropping files anywhere in the window gives them to the writing box in view.
const droppers: ((paths: string[]) => void)[] = [];
let dropping = false;
async function watchDrops() {
  if (dropping || !isTauri()) return;
  dropping = true;
  try {
    await getCurrentWebview().onDragDropEvent((e) => {
      const p = e.payload as { type: string; paths?: string[] };
      document.documentElement.toggleAttribute("data-file-over", (p.type === "enter" || p.type === "over") && droppers.length > 0);
      if (p.type === "drop" && p.paths?.length) droppers[droppers.length - 1]?.(p.paths);
    });
  } catch { /* the preview has no drag and drop */ }
}

export function Thumb({ path, onRemove, size = "m" }: { path: string; onRemove?: () => void; size?: "m" | "s" }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    if (!isPicture(path)) return;
    let on = true;
    invoke<string>("screenshot_thumbnail", { path, size: 320 }).then((s) => { if (on) setSrc(s || convertFileSrc(path)); }).catch(() => {});
    return () => { on = false; };
  }, [path]);
  const name = path.split("/").pop() ?? path;
  return <span className="thumb" data-size={size} data-kind={isPicture(path) ? "picture" : "file"} title={tilde(path)}>
    {isPicture(path) ? (src ? <img src={src} alt={name} draggable={false} /> : <span className="thumb-wait" />) : <><G n={isVideo(path) ? "video" : "file"} s={18} /><span className="thumb-name">{name}</span></>}
    {onRemove && <button type="button" className="thumb-x" onClick={onRemove} aria-label={`Remove ${name}`}><G n="close" s={13} /></button>}
  </span>;
}

export const ACCESS: { id: Access; name: string; icon: string; what: string }[] = [
  { id: "ask", name: "Ask me first", icon: "shield", what: "It can look around, and checks with you before it changes or runs anything." },
  { id: "go", name: "Just do it", icon: "bolt", what: "It gets on with the work and never stops to ask. Use it with folders you trust." },
  { id: "look", name: "Only look", icon: "eye", what: "It can read and answer. It can't change anything." },
];

export function Allowance({ ai }: { ai: ProviderId }) {
  const l = left.use()[ai];
  if (!l) return null;
  if (l.note) return <span className="allow-note">{l.note}</span>;
  const when = l.resets && l.resets > Date.now() ? new Date(l.resets) : null;
  const soon = when && when.getTime() - Date.now() < 864e5;
  return <span className="allow" data-low={l.percent < 15 || undefined} title={when ? `Refills ${when.toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}` : undefined}>
    <span className="allow-bar"><i style={{ width: `${l.percent}%` }} /></span><span>{l.percent < 1 ? (when ? `Back ${soon ? when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : when.toLocaleDateString(undefined, { weekday: "short" })}` : "Used up") : `${l.percent}% left`}</span>
  </span>;
}

// The exact models one AI offers, as its own tool lists them.
function Versions({ ai, chosen, onPick, onBack }: { ai: ProviderId; chosen?: string; onPick: (m: string | undefined, more?: boolean) => void; onBack: () => void }) {
  const p = provider(ai), { models: all, auto, looking } = useModels(ai), [find, setFind] = useState("");
  useEffect(() => { void loadModels(ai, 10 * 60e3); }, [ai]);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean), list = all.filter((m) => words.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)));
  const now = findModel(all, chosen), heads = [...new Set(list.map((m) => m.group))];
  return <>
    <button type="button" className="row row-back" onClick={onBack}><G n="left" s={18} /><AiMark ai={ai} size={26} /><span className="row-text"><b>{p.name} models</b></span></button>
    {all.length > 14 && <label className="ver-find"><G n="search" s={18} /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a model" aria-label="Find a model" /></label>}
    <div className="pop-scroll ver-list">
      {!find && <button type="button" className="row" aria-pressed={!chosen} onClick={() => onPick(undefined)}><span className="row-text"><b>Automatic</b><small>{auto ? `Right now that's ${sayModel(all, auto)}` : `${p.name} picks one for you`}</small></span>{!chosen && <G n="check" s={18} />}</button>}
      {chosen && !now && all.length > 0 && !find && <button type="button" className="row" aria-pressed="true" onClick={() => onPick(chosen)}><span className="row-text"><b>{sayModel(all, chosen)}</b><small>Not on {p.name}'s list any more</small></span><G n="check" s={18} /></button>}
      {heads.map((h) => <div key={h ?? ""}>
        {h && <div className="ver-head">{h}</div>}
        {list.filter((m) => m.group === h).map((m) => { const on = m === now; return <div key={m.id} className="ver" data-on={on || undefined}>
          <button type="button" className="row" aria-pressed={on} onClick={() => onPick(on ? chosen : m.id, !!m.levels && m.levels.length > 1)}><span className="row-text"><b>{m.name}</b>{m.note && <small>{m.note}</small>}</span>{on && <G n="check" s={18} />}</button>
          {on && m.levels && m.levels.length > 1 && <div className="ver-levels"><span>Thinking</span><Switch label="How long to think" value={m.levels.find((l) => l.id === chosen)?.id ?? m.id} onChange={(v) => onPick(v, true)} options={m.levels} /></div>}
        </div>; })}
      </div>)}
      {!all.length && <div className="ver-none">{looking ? `Asking ${p.name} which models you have` : <>{`${p.name} didn't send its list.`}<button type="button" className="btn" onClick={() => void loadModels(ai, 0)}>Try again</button></>}</div>}
      {find && !list.length && <div className="ver-none">No model by that name.</div>}
    </div>
  </>;
}
// What it will answer with, in words: "Opus 5.6", or what Automatic comes down to.
function useModelName(ai: ProviderId, id?: string) { const { models, auto } = useModels(ai); const short = (s?: string) => s?.replace(new RegExp(`^${provider(ai).name} (?=[A-Za-z])`), ""); return { exact: short(sayModel(models, id)), auto: short(sayModel(models, auto)) }; }
function ModelLine({ ai, id }: { ai: ProviderId; id?: string }) { const n = useModelName(ai, id); return <small>{n.exact ?? n.auto ?? "Automatic"}</small>; }

export function AiPicker({ ai, models = {}, depth = "normal", onAi, onModel, onDepth, small, label = "Choose who answers" }: {
  ai: ProviderId; models?: ChatMeta["models"]; depth?: ChatMeta["depth"]; onAi: (ai: ProviderId) => void; onModel?: (ai: ProviderId, m?: string) => void; onDepth?: (d: NonNullable<ChatMeta["depth"]>) => void; small?: boolean; label?: string;
}) {
  const list = ready.use(), p = provider(ai), name = useModelName(ai, models[ai]);
  const [more, setMore] = useState<ProviderId | null>(null);
  return <Pop label={label} width={400} className="picker" button={(on, toggle) => <button type="button" className="btn btn-pick" data-small={small || undefined} aria-expanded={on} onClick={() => { void findAis(); void loadLeft(); setMore(null); toggle(); }}><AiMark ai={ai} size={26} /><span className="pick-name">{p.name}{onModel && (name.exact ?? name.auto) && <small>{name.exact ?? name.auto}</small>}</span><G n="down" s={16} /></button>}>
    {(close) => more ? <Versions ai={more} chosen={models[more]} onBack={() => setMore(null)} onPick={(m, stay) => { onModel?.(more, m); if (more !== ai) onAi(more); if (!stay) close(); }} /> : <>
      <div className="pop-title">Who should answer?</div>
      {PROVIDERS.map((x) => { const on = isReady(list, x.id); return <div key={x.id} className="ai-line" data-on={x.id === ai || undefined}>
        <button type="button" className="row row-ai" data-off={!on || undefined} aria-pressed={x.id === ai} title={x.good} onClick={() => { if (!on) { close(); goTo({ at: "settings" }); return; } onAi(x.id); close(); }}>
          <AiMark ai={x.id} size={36} lit={x.id === ai} /><span className="row-text"><b>{x.name}</b>{on && onModel ? <ModelLine ai={x.id} id={models[x.id]} /> : <small>{x.good}</small>}</span>{on ? <Allowance ai={x.id} /> : <span className="row-do">Set up</span>}
        </button>
        {on && onModel && <button type="button" className="ai-more" aria-label={`Choose the ${x.name} model`} title={`Choose the ${x.name} model`} onClick={() => setMore(x.id)}><G n="right" s={18} /></button>}
      </div>; })}
      {onDepth && (ai === "claude" || ai === "gpt") && <div className="pop-foot"><div className="pop-line"><span>Thinking</span><Switch label="How long to think" value={depth} onChange={onDepth} options={[{ id: "quick", name: "Quick" }, { id: "normal", name: "Normal" }, { id: "deep", name: "Deep" }]} /></div></div>}
    </>}
  </Pop>;
}

export function GroupPicker({ everyone, lead, discuss, models = {}, onModel, onChange }: { everyone: ProviderId[]; lead: ProviderId; discuss: boolean; models?: ChatMeta["models"]; onModel: (ai: ProviderId, m?: string) => void; onChange: (p: { everyone?: ProviderId[]; lead?: ProviderId; discuss?: boolean }) => void }) {
  const list = ready.use(), [more, setMore] = useState<ProviderId | null>(null);
  return <Pop label="Choose who to ask" width={400} className="picker" button={(on, toggle) => <button type="button" className="btn btn-pick" aria-expanded={on} onClick={() => { setMore(null); toggle(); }}><span className="marks">{everyone.map((a) => <AiMark key={a} ai={a} size={26} />)}</span><span className="pick-name">{everyone.length} AIs</span><G n="down" s={16} /></button>}>
    {() => more ? <Versions ai={more} chosen={models[more]} onBack={() => setMore(null)} onPick={(m, stay) => { onModel(more, m); if (!stay) setMore(null); }} /> : <>
      <div className="pop-title">Who should answer?</div>
      {PROVIDERS.map((x) => { const on = isReady(list, x.id), yes = everyone.includes(x.id); return <div key={x.id} className="ai-line" data-on={yes || undefined}><button type="button" title={x.good} className="row row-ai" role="checkbox" aria-checked={yes} data-off={!on || undefined} disabled={on && yes && everyone.length <= 2} onClick={() => {
        if (!on) { goTo({ at: "settings" }); return; }
        const next = yes ? everyone.filter((a) => a !== x.id) : [...everyone, x.id];
        onChange({ everyone: next, lead: next.includes(lead) ? lead : next[0] });
      }}><AiMark ai={x.id} size={36} lit={yes} /><span className="row-text"><b>{x.name}</b>{on ? <ModelLine ai={x.id} id={models[x.id]} /> : <small>{x.good}</small>}</span>{on ? <span className="tick" data-on={yes || undefined}>{yes && <G n="check" s={15} />}</span> : <span className="row-do">Set up</span>}</button>
        {on && <button type="button" className="ai-more" aria-label={`Choose the ${x.name} model`} title={`Choose the ${x.name} model`} onClick={() => setMore(x.id)}><G n="right" s={18} /></button>}</div>; })}
      <div className="pop-foot">
        <div className="pop-line"><span>Final answer by</span><Switch label="Who writes the final answer" value={lead} onChange={(v) => onChange({ lead: v })} options={everyone.map((a) => ({ id: a, name: provider(a).name }))} /></div>
        <label className="row row-check"><span className="row-text"><b>Let them discuss it first</b><small>Each reads the others and says what it would change. Slower, and uses more of each plan.</small></span><input type="checkbox" className="toggle-in" checked={discuss} onChange={(e) => onChange({ discuss: e.target.checked })} /></label>
      </div>
    </>}
  </Pop>;
}

export function FolderPicker({ folder, onChange, choices = [] }: { folder: string; onChange: (f: string) => void; choices?: string[] }) {
  const pick = async (close: () => void) => { close(); const f = await open({ directory: true, multiple: false, title: "Choose the folder to work in" }).catch(() => null); if (typeof f === "string") onChange(f); };
  return <Pop label="Choose a folder" width={340} button={(on, toggle) => <button type="button" className="btn btn-quiet btn-folder" aria-expanded={on} onClick={toggle} title={`Works in ${tilde(folder)}`} aria-label={`Works in ${folderName(folder)}`}><G n="folder" s={18} /><span>{folderName(folder)}</span></button>}>
    {(close) => <>
      <div className="pop-title">Where should it work?</div>
      <div className="pop-scroll">{[...new Set([folder, ...choices])].slice(0, 8).map((f) => <button key={f} className="row" aria-pressed={f === folder} onClick={() => { onChange(f); close(); }}><G n="folder" /><span className="row-text"><b>{folderName(f)}</b><small>{tilde(f)}</small></span>{f === folder && <G n="check" s={18} />}</button>)}</div>
      <div className="pop-foot"><button className="row" onClick={() => void pick(close)}><G n="plus" /><span className="row-text"><b>Another folder</b></span></button></div>
    </>}
  </Pop>;
}

export function AccessPicker({ access, onChange }: { access: Access; onChange: (a: Access) => void }) {
  const a = ACCESS.find((x) => x.id === access)!;
  return <Pop label="How much it may do" width={360} button={(on, toggle) => <button type="button" className="btn btn-quiet" data-access={access} aria-expanded={on} onClick={toggle} title={a.name} aria-label={a.name}><G n={a.icon} s={18} /><span>{a.name}</span></button>}>
    {(close) => <><div className="pop-title">How much may it do?</div>{ACCESS.map((x) => <button key={x.id} className="row row-tall" aria-pressed={x.id === access} onClick={() => { onChange(x.id); close(); }}><G n={x.icon} /><span className="row-text"><b>{x.name}</b><small>{x.what}</small></span>{x.id === access && <G n="check" s={18} />}</button>)}</>}
  </Pop>;
}

// Claude working in the person's own Chrome, through its extension.
export function ChromePicker({ chrome, onChange, onAgain }: { chrome?: boolean; onChange: (on: boolean) => void; onAgain?: () => void }) {
  const { installed } = useChrome(), on = usesChrome({ chrome });
  const name = on ? "Chrome is connected" : "Chrome is off";
  const row = (v: boolean, title: string, what: string) => (close: () => void) => <button className="row row-tall" aria-pressed={v === on} onClick={() => { close(); if (v !== on) onChange(v); }}><G n={v ? "globe" : "close"} /><span className="row-text"><b>{title}</b><small>{what}</small></span>{v === on && <G n="check" s={18} />}</button>;
  return <Pop label="Chrome" width={340} button={(open, toggle) => <button type="button" className="btn btn-quiet btn-chrome" data-on={on || undefined} aria-expanded={open} onClick={() => { void lookForChrome(); toggle(); }} title={name} aria-label={name}><G n="globe" s={18} /><span>Chrome</span></button>}>
    {(close) => installed ? <><div className="pop-title">Can Claude use your Chrome?</div>
      {row(true, "Connected", "It can open pages, read them and click for you.")(close)}
      {row(false, "Disconnected", "It leaves your browser alone.")(close)}
      {on && onAgain && <button className="row" onClick={() => { close(); onAgain(); }}><G n="again" />Reconnect</button>}</>
    : <><div className="pop-title">Let Claude use your Chrome</div><p className="pop-say">Add Claude's extension to Chrome and sign in there with the same Claude account. Then come back here.</p>
      <button className="row" onClick={() => { close(); openUrl("https://claude.ai/chrome").catch((e) => note(String(e))); }}><G n="globe" />Get the extension</button></>}
  </Pop>;
}

const FIT: TightRule[] = [{ box: ".composer-set .btn-quiet", text: "span" }];
export interface Sent { text: string; files: string[] }
export default function Composer({ onSend, placeholder, autoFocus, children, above, sendLabel = "Send", busy, onStop, onOther, keep, seed, accept, disabled }: { above?: React.ReactNode;
  onSend: (s: Sent) => void | boolean; placeholder: string; autoFocus?: boolean; children?: React.ReactNode; sendLabel?: string;
  busy?: boolean; onStop?: () => void; onOther?: { name: string; hint: string; send: (s: Sent) => void }; keep?: string; seed?: { text?: string; files?: string[]; n: number }; accept?: (p: string) => boolean; disabled?: boolean;
}) {
  // Half-written messages survive leaving the screen.
  const [text, setText] = useState(() => (keep && sessionStorage.getItem(`draft-${keep}`)) || "");
  const [files, setFiles] = useState<string[]>([]);
  const [shots, setShots] = useState<string[] | null>(null);
  const box = useRef<HTMLTextAreaElement>(null), root = useRef<HTMLFormElement>(null);
  useTight(root, FIT);
  const add = (paths: string[]) => { const ok = accept ? paths.filter(accept) : paths; if (ok.length < paths.length) note("Only pictures can be used here."); if (ok.length) setFiles((f) => [...new Set([...f, ...ok])].slice(0, 20)); };
  const addRef = useRef(add); addRef.current = add;

  useEffect(() => { if (keep) sessionStorage.setItem(`draft-${keep}`, text); }, [keep, text]);
  useEffect(() => { if (!seed || !freshSeed(seed.n)) return; tookSeed(seed.n); if (seed.text !== undefined) setText(seed.text); if (seed.files) addRef.current(seed.files); box.current?.focus(); }, [seed?.n]);
  const fit = () => { const b = box.current; if (!b) return; b.style.height = "0"; b.style.height = `${Math.min(b.scrollHeight, innerHeight * 0.42)}px`; };
  useLayoutEffect(fit, [text]);
  useEffect(() => { let w = 0; const ro = new ResizeObserver(([e]) => { if (e.contentRect.width !== w) { w = e.contentRect.width; fit(); } }); if (root.current) ro.observe(root.current); return () => ro.disconnect(); }, []);
  useEffect(() => {
    void watchDrops();
    const f = (p: string[]) => addRef.current(p);
    droppers.push(f);
    return () => { droppers.splice(droppers.indexOf(f), 1); document.documentElement.removeAttribute("data-file-over"); };
  }, []);
  // Your newest screenshots, always at hand: attaching one is the thing people do most.
  useEffect(() => {
    const look = () => { const folder = localStorage.getItem("mosaic-screenshot-folder"); if (!document.hidden) invoke<{ files: { path: string; modified: number }[] }>("list_screenshots", { folder: folder || null }).then((r) => setShots((r?.files ?? []).slice(0, 24).map((f) => f.path))).catch(() => setShots([])); };
    look();
    window.addEventListener("focus", look); window.addEventListener("mosaic-screenshot-folder", look);
    const t = setInterval(() => { if (document.hasFocus()) look(); }, 8000); // a folder can hold thousands of files: only while Mosaic is in front
    return () => { window.removeEventListener("focus", look); window.removeEventListener("mosaic-screenshot-folder", look); clearInterval(t); };
  }, []);

  const can = (!!text.trim() || files.length > 0) && !disabled;
  function submit(other = false) { if (!can) return; const key = keep && `draft-${keep}`, was = text; if (key) sessionStorage.removeItem(key); if ((other && onOther ? onOther.send({ text: text.trim(), files }) : onSend({ text: text.trim(), files })) === false) { if (key) sessionStorage.setItem(key, was); return; } setText(""); setFiles([]); }
  function keys(e: KeyboardEvent<HTMLTextAreaElement>) { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(!!busy && (e.metaKey || e.ctrlKey)); } }
  async function paste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pics = [...e.clipboardData.files];
    if (!pics.length) return;
    e.preventDefault();
    for (const f of pics) {
      const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = no; r.readAsDataURL(f); });
      await invoke<string>("attach_data", { name: f.name || "pasted.png", data }).then((p) => add([p])).catch((err) => note(String(err)));
    }
  }
  async function browse() { const p = await open({ multiple: true, title: "Attach files" }).catch(() => null); if (p) add(Array.isArray(p) ? p : [p]); }
  // The glow follows the pointer along the edge of the pane.
  const glow = (e: React.PointerEvent) => { const r = root.current!.getBoundingClientRect(); root.current!.style.setProperty("--gx", `${e.clientX - r.left}px`); root.current!.style.setProperty("--gy", `${e.clientY - r.top}px`); };

  return <form ref={root} className="composer" data-busy={busy || undefined} onPointerMove={glow} onSubmit={(e) => { e.preventDefault(); submit(); }} onDragOver={(e: DragEvent) => e.preventDefault()} onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); box.current?.focus(); } }}>
    {files.length > 0 && <div className="composer-files">{files.map((f) => <Thumb key={f} path={f} onRemove={() => setFiles((x) => x.filter((y) => y !== f))} />)}</div>}
    {above && <div className="composer-above">{above}</div>}
    <textarea ref={box} value={text} autoFocus={autoFocus} rows={1} placeholder={placeholder} aria-label={placeholder} onChange={(e) => setText(e.target.value)} onKeyDown={keys} onPaste={(e) => void paste(e)} spellCheck />
    <div className="composer-row">
      <button type="button" className="btn btn-quiet btn-icon" onClick={() => void browse()} aria-label="Attach files" title="Attach files"><G n="plus" /></button>
      {shots !== null && <Shots shots={shots} files={files} onToggle={(p) => (files.includes(p) ? setFiles((x) => x.filter((y) => y !== p)) : add([p]))} />}
      <div className="composer-set">{children}</div>
      {busy && can && onOther && <button type="button" className="btn btn-quiet btn-other" title={`${onOther.hint} (⌘ Return)`} onClick={() => submit(true)}>{onOther.name}</button>}
      {busy && !can ? <button type="button" className="btn btn-send" data-stop onClick={onStop}><G n="stop" /><span>Stop</span></button>
        : <button type="submit" className="btn btn-send" disabled={!can} aria-label={sendLabel}><span>{sendLabel}</span><G n="up" /></button>}
    </div>
  </form>;
}

// A place in the tray. Its picture is only fetched while it is near the part you can see, so a
// folder of thousands scrolls as easily as a folder of ten.
function Shot({ path, on, newest, onToggle }: { path: string; on: boolean; newest: boolean; onToggle: (p: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null), [near, setNear] = useState(false);
  useEffect(() => { const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: ref.current?.closest(".shot-grid"), rootMargin: "500px 0px" }); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return <button ref={ref} type="button" className="shot-pick" aria-pressed={on} aria-label={path.split("/").pop()} onClick={() => onToggle(path)} title={path.split("/").pop()}>{near && <Thumb path={path} size="s" />}{newest && <i className="shot-new">Newest</i>}<span className="tick" data-round data-on={on || undefined}>{on && <G n="check" s={14} />}</span></button>;
}
const PAGE = 60;
function ShotGrid({ shots, files, onToggle }: { shots: string[]; files: string[]; onToggle: (p: string) => void }) {
  const [all, setAll] = useState(shots), [shown, setShown] = useState(PAGE);
  useEffect(() => { let on = true; invoke<{ files: { path: string }[] }>("list_screenshots", { folder: localStorage.getItem("mosaic-screenshot-folder") || null, most: 100000 }).then((r) => { if (on && r?.files.length) setAll(r.files.map((f) => f.path)); }).catch(() => {}); return () => { on = false; }; }, [shots[0]]);
  return <div className="shot-grid" onScroll={(e) => { const b = e.currentTarget; if (b.scrollHeight - b.scrollTop - b.clientHeight < 900 && shown < all.length) setShown((n) => n + PAGE); }}>{all.slice(0, shown).map((p, i) => <Shot key={p} path={p} on={files.includes(p)} newest={i === 0} onToggle={onToggle} />)}</div>;
}

// The screenshot tray: the newest three fanned like prints, opening onto the whole folder, newest first.
// Each one you press goes into the message; press it again to take it out.
function Shots({ shots, files, onToggle }: { shots: string[]; files: string[]; onToggle: (p: string) => void }) {
  const fresh = shots.filter((p) => !files.includes(p)), dir = shots[0]?.slice(0, shots[0].lastIndexOf("/") + 1), n = dir ? files.filter((p) => p.slice(0, p.lastIndexOf("/") + 1) === dir).length : 0;
  const pick = async () => { const f = await open({ directory: true, multiple: false, title: "Where do your screenshots go?" }).catch(() => null); if (typeof f === "string") { localStorage.setItem("mosaic-screenshot-folder", f); window.dispatchEvent(new Event("mosaic-screenshot-folder")); } };
  return <Pop label="Your screenshots" width={460} className="shot-tray" button={(on, toggle) => <button type="button" className="btn btn-quiet btn-shots" aria-expanded={on} onClick={toggle} title="Add a screenshot">
    <span className="shot-fan" data-n={Math.min(3, shots.length)}>{shots.slice(0, 3).map((p) => <Thumb key={p} path={p} size="s" />)}{!shots.length && <G n="library" s={18} />}</span>
    <span className="shots-word">{n ? `${n} added` : "Screenshots"}</span></button>}>
    {(close) => <>
      <div className="pop-title">Your screenshots<small>{shots.length ? "Press one to add it. Press again to take it out." : "None yet"}</small></div>
      {shots.length > 0 && <ShotGrid shots={shots} files={files} onToggle={onToggle} />}
      <div className="pop-foot">{fresh.length > 0 && <button type="button" className="row" onClick={() => { onToggle(fresh[0]); close(); }}><G n="plus" /><span className="row-text"><b>Add the newest one</b><small>{fresh[0].split("/").pop()}</small></span></button>}<button type="button" className="row" onClick={() => void pick()}><G n="folder" /><span className="row-text"><b>Change where screenshots come from</b><small>{tilde(localStorage.getItem("mosaic-screenshot-folder") || "~/Desktop")}</small></span></button></div>
    </>}
  </Pop>;
}
