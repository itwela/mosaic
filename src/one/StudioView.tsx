// Pictures and videos: say what you want to see, know the price first, get it here.
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { checkNow, forget, Job, make, MAKERS, money, Options, useJobs } from "../ai/studio.ts";
import { G, note, Pop, span, Switch, tilde, useTick } from "./bits";
import { look, Media } from "./ChatView";
import Composer, { isPicture } from "./Composer";
import { draft, freshSeed, goTo, isReady, ready } from "./store";

const START: Options = { shape: "wide", seconds: 5, quality: "480p", size: "1K" };
const SHAPES = [{ id: "wide", name: "Wide" }, { id: "square", name: "Square" }, { id: "tall", name: "Tall" }] as const;

export default function StudioView({ visible }: { visible: boolean }) {
  const jobs = useJobs(), seed = draft.use(), list = ready.use();
  const [side, setSide] = useState<"make" | "canvas">("make");
  const [kind, setKind] = useState<"picture" | "video">("picture");
  const [maker, setMaker] = useState<Record<"picture" | "video", string>>({ picture: "gpt", video: "wan" });
  const [o, setO] = useState<Options>(START);
  const [fal, setFal] = useState<string | null | undefined>(undefined);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { if (visible) invoke<string | null>("fal_ready").then((r) => setFal(r ?? null)).catch(() => setFal(null)); }, [visible]);
  useEffect(() => { if (freshSeed(seed.n) && (seed.mode === "picture" || seed.mode === "video")) { setKind(seed.mode); setSide("make"); } }, [seed.n]);
  const m = MAKERS.find((x) => x.id === maker[kind])!, price = m.price(o), needsKey = price !== null && fal === null, needsGpt = m.id === "gpt" && !!list && !isReady(list, "gpt");
  const set = (p: Partial<Options>) => setO((x) => ({ ...x, ...p }));
  return <div className="page studio" style={{ display: visible ? undefined : "none" }}>
    <header className="bar" data-tauri-drag-region><h1 className="bar-title">Studio</h1><div className="bar-do"><Switch label="Studio side" value={side} onChange={setSide} options={[{ id: "make", name: "Make" }, { id: "canvas", name: "Zen Studio" }]} /></div></header>
    {side === "canvas" ? <Canvas visible={visible} /> : <div className="page-scroll" ref={scroll}>
      <section className="studio-top">
        <div className="studio-make">
          <h2 className="huge">What should it <br />look like?</h2>
          <Switch label="Picture or video" value={kind} onChange={setKind} options={[{ id: "picture", name: "Picture", icon: "library" }, { id: "video", name: "Video", icon: "video" }]} />
          <Composer keep="studio" seed={seed.mode === "picture" || seed.mode === "video" ? seed : undefined} accept={isPicture} disabled={needsKey || needsGpt}
            placeholder={kind === "picture" ? "A red lighthouse at dusk, painted in gouache" : "Slow push in on the lighthouse as its lamp comes on"}
            sendLabel={price === null ? "Make it" : `Make it for ${money(price)}`}
            onSend={({ text, files }) => { if (!text) { note("Describe what you want to see."); return false; } make(m, text, files, o); scroll.current?.scrollTo({ top: 0, behavior: "smooth" }); }}>
            <Pop label="How it is made" align="end" width={360} button={(on, toggle) => <button type="button" className="btn btn-quiet" aria-expanded={on} onClick={toggle}><G n="gear" s={18} /><span>{m.name}, {SHAPES.find((s) => s.id === o.shape)!.name.toLowerCase()}{kind === "video" ? `, ${o.seconds}s` : ""}</span></button>}>
              {() => <>
                <div className="pop-title">Made with</div>
                {MAKERS.filter((x) => x.kind === kind).map((x) => { const p = x.price(o); return <button key={x.id} className="row" role="radio" aria-checked={x.id === m.id} onClick={() => setMaker((v) => ({ ...v, [kind]: x.id }))}><span className="row-text"><b>{x.name}</b><small>{x.note}</small></span><span className="row-price">{p === null ? "Included" : money(p)}</span>{x.id === m.id && <G n="check" s={18} />}</button>; })}
                <div className="pop-foot">
                  <div className="pop-line"><span>Shape</span><Switch label="Shape" value={o.shape} onChange={(shape) => set({ shape })} options={[...SHAPES]} /></div>
                  {kind === "video" && <><div className="pop-line"><span>Quality</span><Switch label="Quality" value={o.quality} onChange={(quality) => set({ quality })} options={[{ id: "480p", name: "Draft" }, { id: "720p", name: "Good" }, { id: "1080p", name: "Best" }]} /></div>
                    <label className="pop-line"><span>Length</span><span className="range"><input type="range" min={3} max={20} value={o.seconds} onChange={(e) => set({ seconds: +e.target.value })} aria-label="Length in seconds" /><b>{o.seconds}s</b></span></label></>}
                  {m.id === "banana" && <div className="pop-line"><span>Size</span><Switch label="Size" value={o.size} onChange={(size) => set({ size })} options={[{ id: "1K", name: "Screen" }, { id: "2K", name: "Large" }, { id: "4K", name: "Print" }]} /></div>}
                </div>
              </>}
            </Pop>
          </Composer>
          <p className="studio-price" data-warn={needsKey || needsGpt || undefined}>{needsKey ? <>This one is paid through fal. <button className="md-link" onClick={() => goTo({ at: "settings" })}>Add your fal key</button> to use it.</> : needsGpt ? <>This uses your ChatGPT plan. <button className="md-link" onClick={() => goTo({ at: "settings" })}>Sign in to GPT</button> first.</> : price === null ? "No extra cost. It uses your ChatGPT plan." : `${money(price)} from your fal credit.`}</p>
        </div>
      </section>
      {jobs.length > 0 ? <section className="shots">{jobs.map((j) => <JobCard key={j.id} j={j} onVideo={(p) => { setKind("video"); draft.set((d) => ({ n: d.n + 1, text: "", files: [p], mode: "video" })); scroll.current?.scrollTo({ top: 0, behavior: "smooth" }); }} />)}</section> : null}
    </div>}
  </div>;
}

function JobCard({ j, onVideo }: { j: Job; onVideo: (p: string) => void }) {
  useTick(j.state === "working");
  const [there, setThere] = useState(false);
  useEffect(() => { if (j.path) invoke<{ exists: boolean }[]>("file_info", { paths: [j.path] }).then((r) => setThere(!!r?.[0]?.exists)).catch(() => {}); }, [j.path]);
  const name = MAKERS.find((m) => m.id === j.maker)?.name ?? "";
  return <article className="shot" data-state={j.state} data-shape={j.options.shape}>
    <div className="shot-view">{j.state === "working" ? <div className="shot-wait"><span className="tiles" data-big><i /><i /><i /><i /><i /><i /><i /><i /><i /></span><p>{j.kind === "video" ? "Filming" : "Painting"} <span className="working-time">{span(Date.now() - j.at)}</span></p>{j.waiting && <><p>{j.waiting}</p><button className="btn" onClick={() => checkNow(j.id)}><G n="again" s={17} />Check again</button></>}</div> : j.state === "failed" ? <div className="shot-wait"><p>{j.error}</p></div> : there ? <Media path={j.path!} onOpen={() => look(j.path!)} /> : <div className="shot-wait"><p>This file has been moved or deleted.</p></div>}</div>
    <p className="shot-prompt" title={j.prompt}>{j.prompt}</p>
    <div className="shot-do"><small>{name}{j.paid && j.state !== "failed" ? `, ${money(j.paid)}` : ""}</small>
      {j.state === "done" && there && j.kind === "picture" && <button className="btn btn-quiet" onClick={() => onVideo(j.path!)}><G n="video" s={17} />Make it move</button>}
      {j.state === "failed" && <button className="btn btn-quiet" onClick={() => draft.set((d) => ({ n: d.n + 1, text: j.prompt, files: j.from, mode: j.kind }))}>Edit and try again</button>}
      <Pop label="More" align="end" width={240} button={(on, toggle) => <button className="btn-round" aria-label="More" aria-expanded={on} onClick={toggle}><G n="more" s={18} /></button>}>{(close) => <>
        {there && <button className="row" onClick={() => { close(); invoke("reveal_path", { path: j.path }).catch((e) => note(String(e))); }}><G n="folder" />Show in Finder</button>}
        <button className="row" onClick={() => { close(); draft.set((d) => ({ n: d.n + 1, text: j.prompt, files: j.from, mode: j.kind })); }}><G n="again" />Use these words again</button>
        {there && <button className="row" onClick={() => { close(); draft.set((d) => ({ n: d.n + 1, text: "", files: [j.path!], mode: "ask" })); goTo({ at: "home" }); }}><G n="ask" />Ask about it</button>}
        {!(j.state === "working" && j.response_url) && <button className="row" onClick={() => { close(); forget(j.id); if (j.path) note(`Taken off this list. The file is still in ${tilde(j.path).replace(/\/[^/]+$/, "")}`); }}><G n="close" />Take off this list</button>}
      </>}</Pop></div>
  </article>;
}

// The full node canvas, when Zen Studio is on this computer.
function Canvas({ visible }: { visible: boolean }) {
  const [s, setS] = useState<{ up: boolean; installed: boolean } | null>(null);
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    if (!visible || s?.up) return;
    const f = () => invoke<{ up: boolean; installed: boolean }>("zen_status").then(setS).catch(() => {});
    void f(); const t = setInterval(f, 1500); return () => clearInterval(t);
  }, [visible, s?.up]);
  if (s?.up) return <iframe className="canvas" src="http://localhost:3003/" title="Zen Studio" />;
  return <div className="page-empty">{starting ? <><span className="tiles" data-big><i /><i /><i /><i /><i /><i /><i /><i /><i /></span><h2 className="big">Opening Zen Studio</h2><p>The first time takes a little longer.</p></> : s && !s.installed ? <><h2 className="big">Zen Studio isn't on this computer</h2><p>It's a canvas for joining pictures, videos and sound together. You can make pictures and videos without it.</p></> : <><h2 className="big">Zen Studio</h2><p>Your canvas for joining pictures, videos and sound together.</p><button className="btn btn-main" disabled={!s} onClick={() => { setStarting(true); invoke("zen_start").catch((e) => { setStarting(false); note(String(e)); }); }}>Open Zen Studio</button></>}</div>;
}
