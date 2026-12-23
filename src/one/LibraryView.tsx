// Everything your AIs have made, in one place.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { useJobs } from "../ai/studio.ts";
import { ago, G, note, Switch } from "./bits";
import { isPicture, isVideo } from "./Composer";
import { draft, goTo } from "./store";

interface Made { path: string; name: string; at: number; size: number; from: "mosaic" | "gpt"; ratio?: number | null }

export default function LibraryView() {
  const [list, setList] = useState<Made[] | null>(null);
  const [kind, setKind] = useState<"all" | "pictures" | "videos">("all");
  const [q, setQ] = useState("");
  const jobs = useJobs();
  const load = () => invoke<Made[]>("library_list").then((l) => setList(l ?? [])).catch((e) => { setList([]); note(String(e)); });
  useEffect(() => { void load(); window.addEventListener("focus", load); return () => window.removeEventListener("focus", load); }, []);
  const words = useMemo(() => new Map(jobs.filter((j) => j.path).map((j) => [j.path!, j.prompt])), [jobs]);
  const shown = useMemo(() => (list ?? []).filter((m) => (kind === "all" || (kind === "videos") === isVideo(m.path)) && (!q || `${m.name} ${words.get(m.path) ?? ""}`.toLowerCase().includes(q.toLowerCase()))), [list, kind, q, words]);
  const days = useMemo(() => { const out: { day: string; items: Made[] }[] = []; for (const m of shown) { const d = new Date(m.at), day = d.toDateString() === new Date().toDateString() ? "Today" : Date.now() - m.at < 6 * 864e5 ? d.toLocaleDateString(undefined, { weekday: "long" }) : d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }); const l = out[out.length - 1]; if (l?.day === day) l.items.push(m); else out.push({ day, items: [m] }); } return out; }, [shown]);
  return <div className="page library">
    <header className="bar" data-tauri-drag-region><h1 className="bar-title">Library</h1><div className="bar-do"><label className="find"><G n="search" s={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a picture" aria-label="Find a picture" /></label><Switch label="Show" value={kind} onChange={setKind} options={[{ id: "all", name: "All" }, { id: "pictures", name: "Pictures" }, { id: "videos", name: "Videos" }]} /></div></header>
    <div className="page-scroll">
      {list === null ? <div className="chat-wait"><span className="tiles"><i /><i /><i /><i /></span></div>
        : !shown.length ? <div className="nothing"><h2>{q ? "Nothing matches that" : kind === "videos" ? "No videos yet" : "Nothing made yet"}</h2><p>{q ? "Try another word." : "Pictures and videos your AIs make will show up here."}</p>{!q && <button className="btn btn-main" onClick={() => { draft.set((d) => ({ n: d.n + 1, mode: kind === "videos" ? "video" : "picture" })); goTo({ at: "studio" }); }}>Make one</button>}</div>
        : days.map((d) => <section key={d.day} className="block"><h2>{d.day}</h2><Pics items={d.items} list={shown} /></section>)}
    </div>
  </div>;
}

let openAll: (path: string, list: string[]) => void = () => {};
// Cards are placed by hand, never with CSS columns: WebKit loses repaints inside columns, so cards
// went black while others loaded or were hovered. Each one has its final shape from the start.
const shape = (m: Made) => (isPicture(m.path) ? m.ratio || 1 : isVideo(m.path) ? 16 / 9 : 3);
function Pics({ items, list }: { items: Made[]; list: Made[] }) {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(0);
  useLayoutEffect(() => { const el = ref.current!, see = () => setW(el.clientWidth); see(); const ro = new ResizeObserver(see); ro.observe(el); return () => ro.disconnect(); }, []);
  const { spots, tall } = useMemo(() => {
    if (!w) return { spots: [], tall: 0 };
    const css = getComputedStyle(ref.current!), rem = parseFloat(getComputedStyle(document.documentElement).fontSize), least = parseFloat(css.getPropertyValue("--pic")) * rem, gap = parseFloat(css.columnGap) || 0;
    const n = Math.max(1, Math.floor((w + gap) / (least + gap))), wide = (w - gap * (n - 1)) / n, ends: number[] = Array(n).fill(0);
    const spots = items.map((m): CSSProperties => { const c = ends.indexOf(Math.min(...ends)), top = ends[c], height = Math.max(5 * rem, wide / shape(m)); ends[c] += height + gap; return { left: c * (wide + gap), top, width: wide, height }; });
    return { spots, tall: Math.max(0, ...ends) };
  }, [items, w]);
  return <div className="pics" ref={ref} style={{ height: tall }}>{spots.length === items.length && items.map((m, i) => <Tile key={m.path} m={m} list={list} at={spots[i]} />)}</div>;
}

function Tile({ m, list, at }: { m: Made; list: Made[]; at: CSSProperties }) {
  const [src, setSrc] = useState(""), ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isPicture(m.path)) return;
    const io = new IntersectionObserver((e) => { if (!e[0].isIntersecting) return; io.disconnect(); invoke<string>("screenshot_thumbnail", { path: m.path, size: 560 }).catch(() => "").then(async (s) => { const url = s || convertFileSrc(m.path), pic = new Image(); pic.src = url; await pic.decode().catch(() => {}); setSrc(url); }); }, { rootMargin: "400px" });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [m.path]);
  return <button ref={ref} className="wall-tile" style={at} onClick={() => (isPicture(m.path) || isVideo(m.path) ? openAll(m.path, list.filter((x) => isPicture(x.path) || isVideo(x.path)).map((x) => x.path)) : invoke("open_path", { path: m.path }))} aria-label={`Look at ${m.name}`}>{isVideo(m.path) ? <><video src={`${convertFileSrc(m.path)}#t=0.1`} preload="metadata" muted playsInline /><G n="play" /></> : isPicture(m.path) ? (src ? <img src={src} alt="" decoding="sync" /> : null) : <span className="wall-file"><G n="file" />{m.name}</span>}</button>;
}

// One picture, full size, with the things people do next.
export function Lightbox() {
  const [at, setAt] = useState<{ path: string; list: string[] } | null>(null);
  const jobs = useJobs();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { openAll = (path, list) => setAt({ path, list }); return () => { openAll = () => {}; }; }, []);
  const step = (d: number) => setAt((a) => { if (!a || a.list.length < 2) return a; const i = a.list.indexOf(a.path); return { ...a, path: a.list[(i + d + a.list.length) % a.list.length] }; });
  useEffect(() => {
    if (!at) return;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setAt(null); } if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [!!at]);
  if (!at) return null;
  const job = jobs.find((j) => j.path === at.path), use = (mode: "ask" | "video", place: "home" | "studio") => { draft.set((d) => ({ n: d.n + 1, text: "", files: [at.path], mode })); setAt(null); goTo({ at: place }); };
  return <div className="one lightbox" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Picture" onClick={(e) => { if (e.target === e.currentTarget) setAt(null); }}>
    <div className="lightbox-view" onClick={(e) => { if (e.target === e.currentTarget) setAt(null); }}>{isVideo(at.path) ? <video key={at.path} src={convertFileSrc(at.path)} controls autoPlay playsInline /> : <img key={at.path} src={convertFileSrc(at.path)} alt={at.path.split("/").pop()} />}</div>
    {at.list.length > 1 && <><button className="btn-round lb-prev" aria-label="Previous" onClick={() => step(-1)}><G n="left" /></button><button className="btn-round lb-next" aria-label="Next" onClick={() => step(1)}><G n="right" /></button></>}
    <button className="btn-round lb-close" aria-label="Close" onClick={() => setAt(null)}><G n="close" /></button>
    <footer><p>{job?.prompt ?? at.path.split("/").pop()}<small>{job ? ago(job.at) : ""}</small></p><div>
      <button className="btn" onClick={() => use("ask", "home")}><G n="ask" s={18} />Ask about it</button>
      {isPicture(at.path) && <button className="btn" onClick={() => use("video", "studio")}><G n="video" s={18} />Make it move</button>}
      <button className="btn" onClick={() => invoke("reveal_path", { path: at.path }).catch((e) => note(String(e)))}><G n="folder" s={18} />Show in Finder</button>
    </div></footer>
  </div>;
}
export const openLightbox = (path: string, list: string[] = [path]) => openAll(path, list);
