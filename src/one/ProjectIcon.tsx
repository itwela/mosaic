// What stands for a project: a logo from your Mac, an emoji, a plain symbol or a photo.
// Kept with the project's other choices as "g:<symbol>", "e:<emoji>", "p:<photo>" or a small PNG.
import { ReactNode, useRef, useState } from "react";
import { G, note, Pop } from "./bits";
import { hueOf } from "./colours";
import { LIGHTS, type LightId } from "./lights";
import { projectArt, useLooks } from "./photos";
import { projects, setProject } from "./store";

const SYMBOLS: [string, string][] = [["home", "House"], ["bag", "Shopping bag"], ["case", "Briefcase"], ["book", "Book"], ["music", "Music"], ["camera", "Camera"], ["video", "Video"], ["mic", "Microphone"], ["heart", "Heart"], ["star", "Star"], ["card", "Card"], ["globe", "Globe"], ["term", "Code"], ["studio", "Paint"], ["bolt", "Lightning"], ["blossom", "Flower"]];
const EMOJI = ["🎓", "📚", "💼", "💳", "🛍️", "🎵", "🎤", "🎧", "🎬", "📸", "🎨", "✏️", "🤖", "💻", "🧭", "🚀", "🏠", "🏨", "👑", "💎", "❤️", "🌱", "🎟️", "💰"];

export const projectIcon = (id: string) => projects.get()[id]?.icon;

export function ProjectIcon({ id, i, className = "" }: { id: string; i: number; className?: string }) {
  projects.use();
  const icon = projectIcon(id);
  return icon ? <Face icon={icon} i={i} className={className} /> : null;
}
// What stands for a project in a list: its icon, or its photo when it has none.
export function ProjectFace({ id, i }: { id: string; i: number }) {
  projects.use(); useLooks();
  return projectIcon(id) ? <ProjectIcon id={id} i={i} /> : <span className="rail-photo" style={projectArt(id, i)} />;
}
function Face({ icon, i, className = "" }: { icon: string; i: number; className?: string }) {
  const kind = icon.startsWith("g:") ? "symbol" : icon.startsWith("e:") ? "emoji" : icon.startsWith("p:") ? "photo" : "logo";
  return <span className={`proj-icon ${className}`} data-kind={kind} data-glass={hueOf(i)} aria-hidden="true">{kind === "symbol" ? <G n={icon.slice(2)} /> : kind === "emoji" ? icon.slice(2) : <img src={kind === "photo" ? `/wall/${icon.slice(2)}-thumb.webp` : icon} alt="" draggable={false} />}</span>;
}

// A square copy, small enough to keep. A see-through logo stays see-through, trimmed
// so it fills its place, and a very dark one gets a thin pale edge so it shows at
// night. Anything solid is cropped to a square.
async function square(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const S = 160, big = 640, k = big / Math.max(img.naturalWidth || S, img.naturalHeight || S);
    const w = Math.max(1, Math.round((img.naturalWidth || S) * k)), h = Math.max(1, Math.round((img.naturalHeight || S) * k));
    const a = document.createElement("canvas"); a.width = w; a.height = h;
    const ag = a.getContext("2d", { willReadFrequently: true })!; ag.imageSmoothingQuality = "high"; ag.drawImage(img, 0, 0, w, h);
    const px = ag.getImageData(0, 0, w, h).data;
    let l = w, t = h, r = -1, b = -1, clear = 0, light = 0, seen = 0;
    for (let y = 0, n = 3; y < h; y++) for (let x = 0; x < w; x++, n += 4) { if (px[n] < 128) clear++; else { seen++; light += 0.2126 * px[n - 3] + 0.7152 * px[n - 2] + 0.0722 * px[n - 1]; } if (px[n] > 24) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); } }
    if (r < 0) throw new Error("empty picture");
    const c = document.createElement("canvas"); c.width = c.height = S;
    const g = c.getContext("2d")!; g.imageSmoothingQuality = "high";
    if (clear / (w * h) < 0.02) { const z = Math.max(S / w, S / h); g.drawImage(a, (S - w * z) / 2, (S - h * z) / 2, w * z, h * z); }
    else { const iw = r - l + 1, ih = b - t + 1, z = (S * 0.94) / Math.max(iw, ih);
      const draw = (dx = 0, dy = 0) => g.drawImage(a, l, t, iw, ih, (S - iw * z) / 2 + dx, (S - ih * z) / 2 + dy, iw * z, ih * z);
      if (seen && light / seen < 60) { for (let q = 0; q < 24; q++) draw(Math.cos((q * Math.PI) / 12) * 2.2, Math.sin((q * Math.PI) / 12) * 2.2); g.globalCompositeOperation = "source-in"; g.fillStyle = "#e9d9c2"; g.fillRect(0, 0, S, S); g.globalCompositeOperation = "source-over"; }
      draw(); }
    return c.toDataURL("image/png");
  } finally { URL.revokeObjectURL(url); }
}

export function IconPicker({ id, i, button }: { id: string; i: number; button: (open: boolean, toggle: () => void, icon?: string) => ReactNode }) {
  projects.use();
  const icon = projectIcon(id);
  return <Pop label="Project icon" width={400} align="end" className="icon-pop" button={(on, t) => button(on, t, icon)}>{(close) => <IconChoices id={id} i={i} close={close} />}</Pop>;
}

export function IconChoices({ id, i, close }: { id: string; i: number; close: () => void }) {
  projects.use();
  const icon = projectIcon(id), photo = projects.get()[id]?.photo, file = useRef<HTMLInputElement>(null), [typed, setTyped] = useState("");
  const set = (v: string | undefined, close: () => void) => { setProject(id, { icon: v, autoIcon: undefined }); setTyped(""); close(); };
  const type = (v: string, close: () => void) => { const one = [...new Intl.Segmenter().segment(v.trim())][0]?.segment; if (one) set(`e:${one}`, close); };
  return <>
      <div className="pop-title">Project icon<small>Shows next to its name</small></div>
      <button className="row" onClick={() => file.current?.click()}><G n="imp" /><span className="row-text"><b>Use your own logo or picture</b><small>PNG, JPEG, SVG or HEIC</small></span></button>
      <input ref={file} type="file" hidden accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) square(f).then((v) => set(v, close), () => note("Mosaic couldn't open that picture.")); }} />
      <div className="icon-grid">{SYMBOLS.map(([n, name]) => <button key={n} className="icon-pick" aria-label={name} title={name} aria-pressed={icon === `g:${n}`} onClick={() => set(`g:${n}`, close)}><Face icon={`g:${n}`} i={i} /></button>)}</div>
      <div className="icon-grid">{EMOJI.map((x) => <button key={x} className="icon-pick" aria-label={x} aria-pressed={icon === `e:${x}`} onClick={() => set(`e:${x}`, close)}><Face icon={`e:${x}`} i={i} /></button>)}</div>
      <form className="icon-type" onSubmit={(e) => { e.preventDefault(); type(typed, close); }}><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Or type any emoji" aria-label="Any emoji" /><button className="btn" disabled={!typed.trim()}>Use it</button></form>
      <div className="icon-grid icon-photos">{(Object.keys(LIGHTS) as LightId[]).map((l) => <button key={l} className="icon-pick" aria-label={LIGHTS[l].name} title={LIGHTS[l].name} aria-pressed={icon === `p:${l}` || (!icon && photo === l)} onClick={() => { setProject(id, { icon: `p:${l}`, photo: l, autoIcon: undefined }); close(); }}><Face icon={`p:${l}`} i={i} /></button>)}</div>
      {(icon || photo) && <div className="pop-foot"><button className="row" onClick={() => { setProject(id, { icon: undefined, photo: undefined, autoIcon: undefined }); close(); }}><G n="again" /><span className="row-text"><b>Remove the icon</b><small>Goes back to the photo it started with</small></span></button></div>}
  </>;
}
