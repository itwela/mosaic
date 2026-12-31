// Small shared pieces of the window: icons, AI marks, popovers, switches.
import { lightWords, type Lights } from "../ai/light.ts";
import { CSSProperties, ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BRAND, provider } from "../ai/providers.ts";
import type { ProviderId } from "../ai/types.ts";

const I: Record<string, ReactNode> = {
  home: <path d="M3.500 9.300 10 3.700l6.500 5.600M5.300 8.200v7.600h9.400V8.200M8.300 15.800v-4.300h3.400v4.300" />,
  studio: <><path d="M10 3.200a6.800 6.800 0 1 0 0 13.600c1.200 0 1.700-.8 1.700-1.500 0-1-.9-1.200-.9-2.100 0-.8.600-1.300 1.500-1.300h1.700c1.800 0 2.800-1.200 2.800-2.700 0-3.400-3-6-6.800-6z" /><circle cx="6.900" cy="9.200" r=".7" /><circle cx="9.300" cy="6.400" r=".7" /><circle cx="12.700" cy="7" r=".7" /></>,
  team: <><circle cx="7.500" cy="7.200" r="2.600" /><path d="M2.800 15.800c.3-2.800 2.200-4.300 4.700-4.300s4.400 1.500 4.700 4.300M12.600 4.800a2.500 2.500 0 0 1 0 4.700M14 11.700c1.800.4 2.900 1.800 3.200 4.100" /></>,
  library: <><rect x="3.200" y="4.200" width="13.600" height="11.600" rx="1.600" /><path d="m3.600 13.600 3.700-3.700 3 3 2.200-2.200 3.900 3.900" /><circle cx="12.700" cy="7.600" r="1.100" /></>,
  mic: <><rect x="7.600" y="2.800" width="4.800" height="8.600" rx="2.400" /><path d="M4.800 9.600a5.200 5.200 0 0 0 10.400 0M10 14.800v2.400" /></>,
  chart: <path d="M3.500 16.500h13M5.500 13.500V10M10 13.500V4M14.500 13.500V7.500" />,
  panes: <path d="M3.500 3.500h5.600v7.200H3.500zM11.900 3.500h4.600v4h-4.600zM11.900 10.300h4.600v6.200h-4.600zM3.500 13.500h5.600v3H3.500z" />,
  more: <g fill="currentColor" stroke="none"><circle cx="4.500" cy="10" r="1.500" /><circle cx="10" cy="10" r="1.500" /><circle cx="15.500" cy="10" r="1.500" /></g>,
  search: <><circle cx="8.800" cy="8.800" r="5.300" /><path d="m12.800 12.800 3.900 3.900" /></>,
  plus: <path d="M10 4v12M4 10h12" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  down: <path d="m5.500 8 4.500 4.500L14.500 8" />,
  right: <path d="m8 5.500 4.500 4.500L8 14.500" />,
  left: <path d="M12 5.500 7.500 10l4.500 4.500" />,
  up: <path d="M10 16V4.500M5 9.300l5-5 5 5" />,
  stop: <rect x="5.500" y="5.500" width="9" height="9" rx="1.500" fill="currentColor" stroke="none" />,
  check: <path d="m4.500 10.500 3.700 3.700 7.300-8" />,
  folder: <path d="M3 5.200h4.600l1.700 2H17v8.600H3z" />,
  file: <path d="M5 3h6.500L15 6.500V17H5zM11.500 3v3.500H15" />,
  clip: <path d="m15.500 9.300-5.600 5.600a3.400 3.400 0 0 1-4.800-4.800l6-6a2.200 2.200 0 0 1 3.200 3.200l-5.800 5.700a1.100 1.100 0 0 1-1.600-1.600l5-5" />,
  shot: <><path d="M3.500 7V4.500H6M14 4.500h2.500V7M16.500 13v2.500H14M6 15.500H3.500V13" /><circle cx="10" cy="10" r="2.600" /></>,
  play: <path d="M6.500 4.500v11l9-5.500z" />,
  video: <><rect x="2.800" y="5.500" width="10" height="9" rx="1.600" /><path d="m12.800 9 4.400-2.500v7L12.800 11" /></>,
  ask: <path d="M3.500 4.500h13v9H9l-3.500 3v-3h-2z" />,
  group: <><path d="M3 4.500h8.500v6H7.200L4.800 12.500v-2H3zM13.500 8H17v6h-1.600v2L13 14H9v-1.500" /></>,
  gear: <><circle cx="10" cy="10" r="2.500" /><path d="M10 2.800v2.300M10 14.900v2.300M2.800 10h2.300M14.900 10h2.300M4.900 4.900l1.600 1.600M13.500 13.500l1.600 1.600M4.900 15.100l1.600-1.600M13.500 6.500l1.600-1.600" /></>,
  help: <><circle cx="10" cy="10" r="7" /><path d="M7.900 8a2.200 2.200 0 1 1 3.100 2.100c-.7.400-1 .8-1 1.500M10 14v.1" /></>,
  list: <path d="M7 5.500h10M7 10h10M7 14.500h10M3.500 5.500h.1M3.500 10h.1M3.500 14.500h.1" />,
  term: <path d="M3 4h14v12H3zM6 8l2.300 2L6 12M10.500 12.500H14" />,
  copy: <path d="M7 7h9v9H7zM4 13V4h9" />,
  again: <path d="M15.800 8.500A6 6 0 1 0 16 11M16 4.800v4h-4" />,
  hand: <path d="M3 10h11M10 5.500 14.500 10 10 14.500M17 4.500v11" />,
  edit: <path d="m4 16 .8-3.500 8.400-8.400 2.700 2.700-8.400 8.400zM11.700 5.600l2.700 2.700" />,
  trash: <path d="M4 6h12M8 6V4h4v2M5.500 6l.7 10.500h7.600L14.500 6M8.500 9v4.500M11.500 9v4.500" />,
  pin: <path d="M7 3h6l-.6 5.200 2.400 2.600H5.200l2.400-2.600zM10 10.800V17" />,
  eye: <><path d="M2.500 10S5.300 5 10 5s7.500 5 7.500 5-2.800 5-7.500 5-7.500-5-7.500-5z" /><circle cx="10" cy="10" r="2.200" /></>,
  bolt: <path d="M11 2.800 4.800 11.300h4.400L8.500 17.200l6.700-8.800h-4.500z" />,
  shield: <path d="M10 2.800 4 5v4.700c0 3.700 2.500 6.300 6 7.500 3.500-1.200 6-3.800 6-7.500V5zM7.300 9.900l2 2 3.500-3.700" />,
  globe: <><circle cx="10" cy="10" r="7" /><path d="M3 10h14M10 3c2.200 2 3.200 4.400 3.200 7S12.200 15 10 17c-2.200-2-3.200-4.400-3.200-7S7.800 5 10 3z" /></>,
  out: <path d="M8 5h7v7M15 5l-9.500 9.500" />,
  imp: <path d="M10 3v9M6 8.500l4 4 4-4M3.500 16.500h13" />,
  tuck: <path d="M5 14 15 4M15 11V4H8M4 17h12" />,
  grid: <path d="M3.500 3.500h5.500v5.500H3.500zM11 3.500h5.500v5.500H11zM3.500 11h5.500v5.500H3.500zM11 11h5.500v5.500H11z" />,
  sun: <><circle cx="10" cy="10" r="3.4" /><path d="M10 2.6v1.8M10 15.600v1.800M2.600 10h1.800M15.600 10h1.800M4.800 4.800 6 6M14 14l1.200 1.200M4.800 15.200 6 14M14 6l1.200-1.200" /></>,
  moon: <path d="M16.200 11.800A6.700 6.700 0 0 1 8.200 3.800a6.700 6.700 0 1 0 8 8z" />,
  text: <path d="M4 5.500V4h12v1.500M10 4v12M7.500 16h5" />,
  bag: <path d="M4.500 7h11l.8 9.800H3.700zM7.200 9V6a2.800 2.800 0 0 1 5.600 0v3" />,
  case: <path d="M3 6.800h14v9.400H3zM7.300 6.800V4.200h5.400v2.600M3 11h14M10 10.200v1.600" />,
  book: <path d="M10 5.600C8.300 4.400 5.900 4 3 4.200v11c2.900-.2 5.300.200 7 1.400 1.700-1.200 4.100-1.600 7-1.400v-11c-2.900-.2-5.300.200-7 1.400zM10 5.600v11" />,
  music: <><circle cx="6" cy="14.600" r="2.200" /><circle cx="14" cy="13" r="2.200" /><path d="M8.200 14.600V5.200l8-1.700V13" /></>,
  camera: <><path d="M3 6.500h3.200l1.400-2.200h4.800l1.400 2.200H17v9.200H3z" /><circle cx="10" cy="10.900" r="2.700" /></>,
  heart: <path d="M10 16.500C5.500 13.200 3 10.700 3 7.800a3.600 3.600 0 0 1 7-1.300 3.600 3.600 0 0 1 7 1.300c0 2.900-2.500 5.400-7 8.700z" />,
  star: <path d="m10 3 2.200 4.600 5 .7-3.600 3.500.9 5L10 14.400l-4.500 2.400.9-5L2.800 8.300l5-.7z" />,
  card: <path d="M2.800 5h14.400v10.500H2.800zM2.800 8.400h14.400M5.600 12.600h3" />,
  blossom: <>{[0, 72, 144, 216, 288].map((a) => <path key={a} transform={`rotate(${a} 10 10)`} d="M10 8.300C8.400 7.100 8 5 9.100 3.300L10 4.300l.9-1C12 5 11.600 7.100 10 8.300z" />)}<circle cx="10" cy="10" r="1.100" /></>,
};

export function G({ n, s = 20, className }: { n: string; s?: number; className?: string }) {
  return <svg className={`g${className ? ` ${className}` : ""}`} style={{ "--g": s } as CSSProperties} width={s} height={s} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{I[n]}</svg>;
}

// Who is talking: their mark, on their own colour.
export function AiMark({ ai, size = 32, lit = true, working = false }: { ai: ProviderId; size?: number; lit?: boolean; working?: boolean }) {
  const p = provider(ai), b = BRAND[ai];
  return <span className="ai-mark" data-ai={ai} data-glass={p.glass} data-lit={lit || undefined} data-working={working || undefined} style={{ "--s": `${size / 16}rem`, "--tile": b.tile } as CSSProperties}><img src={b.tile === "#000000" ? b.dark : b.light} alt="" draggable={false} /></span>;
}

// A number that rolls into place, one digit at a time.
export function Roll({ n }: { n: number }) {
  const text = String(n);
  return <span className="roll" aria-label={text}>{[...text].map((d, i) => <span key={text.length - i} className="roll-digit" aria-hidden="true"><span style={{ transform: `translateY(-${+d * 10}%)` }}>{"0123456789".split("").map((x) => <b key={x}>{x}</b>)}</span></span>)}</span>;
}

// Mosaic's own mark: four tiles, one of them lit in the colour of the wall.
// Lets "Bakery/Website" turn at the slash instead of in the middle of a word.
export const turn = (name: string) => name.replace(/([/_-])/g, "$1\u200b");

export const Mark = ({ s = 28 }: { s?: number }) => <svg className="mosaic-mark" width={s} height={s} viewBox="0 0 28 28" aria-hidden="true"><rect x="2" y="2" width="11" height="11" rx="2.6" /><rect x="15" y="2" width="11" height="11" rx="2.6" /><rect x="2" y="15" width="11" height="11" rx="2.6" /><rect className="lit" x="15" y="15" width="11" height="11" rx="2.6" /></svg>;

// A sheet that opens from a button, stays on screen, and closes on Escape or a click outside.
export function Pop({ button, children, className = "", align = "start", label, width }: {
  button: (open: boolean, toggle: () => void) => ReactNode; children: (close: () => void) => ReactNode;
  className?: string; align?: "start" | "end"; label: string; width?: number;
}) {
  const [open, setOpen] = useState(false), id = useId();
  const anchor = useRef<HTMLSpanElement>(null), sheet = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<CSSProperties>({ visibility: "hidden" });
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.firstElementChild?.getBoundingClientRect(), s = sheet.current;
      if (!a || !s) return;
      const w = s.offsetWidth, h = s.scrollHeight, vw = innerWidth, vh = innerHeight, gap = 8;
      const left = Math.max(10, Math.min(align === "end" ? a.right - w : a.left, vw - w - 10));
      const below = vh - a.bottom - gap - 10, above = a.top - gap - 10;
      const down = below >= h || below >= above;
      const max = Math.max(160, down ? below : above);
      setAt({ left, maxHeight: max, ...(down ? { top: a.bottom + gap } : { top: Math.max(10, a.top - gap - Math.min(h, max)) }) });
    };
    place();
    const ro = new ResizeObserver(place);
    if (sheet.current) ro.observe(sheet.current);
    window.addEventListener("resize", place);
    return () => { ro.disconnect(); window.removeEventListener("resize", place); };
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { const t = e.target as Element, inner = t.closest(".pop"); if (!sheet.current?.contains(t) && !anchor.current?.contains(t) && !(inner && sheet.current?.querySelector(`[data-pop="${inner.getAttribute("data-pop")}"]`))) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { if (sheet.current?.querySelector("[data-pop][data-open]")) return; e.stopPropagation(); setOpen(false); (anchor.current?.querySelector("button") as HTMLElement | null)?.focus(); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(sheet.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input") ?? [])];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
    };
    window.addEventListener("pointerdown", away); window.addEventListener("keydown", key, true);
    return () => { window.removeEventListener("pointerdown", away); window.removeEventListener("keydown", key, true); };
  }, [open]);
  return <>
    <span ref={anchor} className="pop-anchor" data-pop={id} data-open={open || undefined}>{button(open, () => setOpen((v) => !v))}</span>
    {open && createPortal(<div ref={sheet} role="dialog" aria-label={label} data-pop={id} className={`one pop ${className}`} style={{ ...at, width: width ? `min(${width / 16}rem, calc(100vw - 20px))` : undefined }}>{children(() => setOpen(false))}</div>, document.body)}
  </>;
}

// A row of choices where the lit piece of glass slides to the one you pick.
export function Switch<T extends string>({ value, options, onChange, label, className = "" }: { value: T; options: { id: T; name: string; icon?: string }[]; onChange: (v: T) => void; label: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<CSSProperties>({ opacity: 0 });
  const was = useRef(value), [slide, setSlide] = useState(false); // it glides when you choose, never when the page is settling
  useLayoutEffect(() => {
    const el = box.current!;
    const place = () => { const b = el.querySelector<HTMLElement>("[aria-checked=true]"); if (b) setPill({ transform: `translate(${b.offsetLeft}px, ${b.offsetTop}px)`, width: b.offsetWidth, height: b.offsetHeight }); };
    if (was.current !== value) { was.current = value; setSlide(true); }
    place();
    const ro = new ResizeObserver(place); ro.observe(el);
    for (const c of el.children) ro.observe(c);
    return () => ro.disconnect();
  }, [value, options.length]);
  return <div ref={box} className={`switch ${className}`} role="radiogroup" aria-label={label} onKeyDown={(e) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = options.findIndex((o) => o.id === value), next = options[(i + d + options.length) % options.length];
    onChange(next.id);
    (box.current?.querySelector(`[data-id="${next.id}"]`) as HTMLElement)?.focus();
  }}>
    <span className="switch-pill" data-slide={slide || undefined} onTransitionEnd={() => setSlide(false)} style={pill} aria-hidden="true" />
    {options.map((o) => <button key={o.id} type="button" role="radio" data-id={o.id} aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} onClick={() => onChange(o.id)}>{o.icon && <G n={o.icon} s={18} />}<span>{o.name}</span></button>)}
  </div>;
}

export function Sheet({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); closeRef.current(); } };
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("keydown", key); before?.focus?.(); };
  }, []);
  return createPortal(<div className="one sheet-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="sheet" data-wide={wide || undefined}>
      <header className="sheet-head"><h2>{title}</h2><button className="btn-round" onClick={onClose} aria-label="Close"><G n="close" /></button></header>
      <div className="sheet-body">{children}</div>
    </div>
  </div>, document.body);
}

export function ago(at: number | string): string {
  const t = typeof at === "string" ? Date.parse(at) : at, s = (Date.now() - t) / 1000;
  if (!Number.isFinite(s)) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  const d = new Date(t), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  if (days <= 0) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}
export const span = (ms: number) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; };
// One light per state, reddest first. Hover says how many of each.
export function LightRow({ n }: { n: Lights }) {
  const words = lightWords(n).join(", ");
  return words ? <span className="lights-row" role="img" aria-label={words} title={words}>{n.needs + n.failed > 0 && <i className="led" data-s="needs" />}{n.done > 0 && <i className="led" data-s="done" />}{n.busy > 0 && <i className="led" data-s="busy" />}</span> : null;
}
export function useTick(on: boolean, every = 1000) { const [, set] = useState(0); useEffect(() => { if (!on) return; const t = setInterval(() => set((n) => n + 1), every); return () => clearInterval(t); }, [on, every]); }

export const folderName = (path: string) => { const p = path.replace(/\/+$/, ""); return /^\/Users\/[^/]+$/.test(p) || p === "~" ? "Home folder" : p.split("/").pop() || path; };
export const tilde = (path: string) => path.replace(/^\/Users\/[^/]+/, "~");

// A short message at the bottom of the window.
let say: ((m: { text: string; action?: { label: string; run: () => void } } | null) => void) | null = null;
export const note = (text: string, action?: { label: string; run: () => void }) => say?.({ text, action });
export function Notes() {
  const [m, set] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  useEffect(() => { say = set; return () => { say = null; }; }, []);
  useEffect(() => { if (!m) return; const t = setTimeout(() => set(null), m.action ? 7000 : 3200); return () => clearTimeout(t); }, [m]);
  return m ? <div className="one note" role="status" key={m.text}><span>{m.text}</span>{m.action && <button className="btn btn-quiet" onClick={() => { m.action!.run(); set(null); }}>{m.action.label}</button>}</div> : null;
}
